//! 列表 / 网格缩略图生成与磁盘缓存。
//!
//! 漫画扫描原图常见 2000×3000px，直接在列表里加载原图会让 WebView 反复解码
//! 数十 MB 位图导致滚动卡顿。这里在后台线程把原图缩到长边 512px 的 JPEG，
//! 写入应用自己的缓存目录（不污染漫画文件夹），前端再通过 asset 协议读取。

use crate::crop;
use crate::models::CropRect;
use serde::Serialize;
use std::fs;
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

/// 缩略图长边最大像素（与前端约定：0.5K 档，常规屏与 200% 网格缩放均清晰）。
pub const THUMB_MAX_EDGE: u32 = 512;
/// JPEG 编码质量。
pub const THUMB_JPEG_QUALITY: u8 = 80;
/// 缓存目录上限：300 MB，超出后按最久未使用淘汰。
pub const CACHE_LIMIT_BYTES: u64 = 300 * 1024 * 1024;
/// 缓存子目录名（位于系统应用缓存目录下）。
const CACHE_SUBDIR: &str = "thumbs";
/// 规格标记：调整尺寸或质量时改这里，旧缓存自动失效。
const SPEC_TAG: &str = "v2:512:q80:oriented";
/// 每生成多少张触发一次淘汰检查（避免每张都扫描目录）。
const EVICT_EVERY: u64 = 48;

static GENERATED: AtomicU64 = AtomicU64::new(0);
static TMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// 缓存统计信息（返回给设置页展示）。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThumbCacheStats {
    pub bytes: u64,
    pub files: u64,
    pub dir: String,
    pub limit_bytes: u64,
}

/// 应用缓存目录下的缩略图目录。
pub fn cache_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("获取应用缓存目录失败：{e}"))?;
    Ok(base.join(CACHE_SUBDIR))
}

/// FNV-1a 64 位哈希：跨平台、跨进程稳定，适合做缓存文件名。
fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

/// 缓存键：路径 + 文件大小 + 修改时间 + 缩略图规格 + 非破坏性裁剪区域。
/// 源文件改名 / 内容变化 / 规格调整 / 裁剪调整都会得到新键，旧缓存靠淘汰清理。
pub fn cache_key(path: &Path, len: u64, mtime_nanos: u128, crop: Option<&CropRect>) -> String {
    let mut buf = Vec::with_capacity(96 + path.as_os_str().len());
    buf.extend_from_slice(SPEC_TAG.as_bytes());
    buf.push(0);
    buf.extend_from_slice(path.to_string_lossy().as_bytes());
    buf.push(0);
    buf.extend_from_slice(&len.to_le_bytes());
    buf.extend_from_slice(&mtime_nanos.to_le_bytes());
    if let Some(c) = crop {
        buf.push(1);
        for v in [c.x, c.y, c.width, c.height] {
            // 归一化到微米级取整后参与哈希，避免浮点尾数差异造成缓存键漂移
            let q = (v.clamp(0.0, 1.0) * 1_000_000.0).round() as u64;
            buf.extend_from_slice(&q.to_le_bytes());
        }
    } else {
        buf.push(0);
    }
    format!("{:016x}", fnv1a64(&buf))
}

fn mtime_nanos(meta: &fs::Metadata) -> u128 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

fn thumbnail_file_for(
    cache_dir: &Path,
    source: &Path,
    crop: Option<&CropRect>,
) -> Result<PathBuf, String> {
    let meta = fs::metadata(source).map_err(|e| format!("读取图片信息失败：{e}"))?;
    let key = cache_key(source, meta.len(), mtime_nanos(&meta), crop);
    Ok(cache_dir.join(format!("{key}.jpg")))
}

/// 命中缓存时刷新修改时间，近似 LRU（淘汰时按最旧优先删除）。
fn touch(path: &Path) {
    if let Ok(file) = fs::OpenOptions::new().write(true).open(path) {
        let _ = file.set_modified(SystemTime::now());
    }
}

/// 把原图（按 EXIF 摆正、可选裁剪）缩到长边 512px 并以 JPEG（质量 80）写入 `out`；
/// 临时文件 + 原子改名，避免读到半截文件。
fn generate_thumbnail(source: &Path, out: &Path, crop: Option<&CropRect>) -> Result<(), String> {
    let shrink = crop::oriented_cropped_for_thumb(source, crop, THUMB_MAX_EDGE)?;
    let rgb = shrink.to_rgb8();

    if let Some(parent) = out.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建缓存目录失败：{e}"))?;
    }

    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp = out.with_extension(format!("tmp-{}-{nanos}-{seq}", std::process::id()));

    let write_result = (|| -> Result<(), String> {
        let file = fs::File::create(&tmp).map_err(|e| format!("创建临时缩略图失败：{e}"))?;
        let mut writer = BufWriter::new(file);
        let mut encoder =
            image::codecs::jpeg::JpegEncoder::new_with_quality(&mut writer, THUMB_JPEG_QUALITY);
        encoder
            .encode_image(&rgb)
            .map_err(|e| format!("编码缩略图失败：{e}"))?;
        writer.flush().map_err(|e| format!("写入缩略图失败：{e}"))?;
        Ok(())
    })();

    if let Err(e) = write_result {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }

    match fs::rename(&tmp, out) {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            // 并发情况下另一请求已写好同一缓存文件，视为成功
            if out.exists() {
                Ok(())
            } else {
                Err(format!("保存缩略图失败：{e}"))
            }
        }
    }
}

/// 确保缩略图存在：命中缓存直接返回（并刷新 LRU 时间），否则生成。
/// 返回 `(缩略图路径, 是否本次新生成)`。
pub fn ensure_thumbnail_in(
    cache_dir: &Path,
    source: &Path,
    crop: Option<&CropRect>,
) -> Result<(PathBuf, bool), String> {
    let out = thumbnail_file_for(cache_dir, source, crop)?;
    if out.is_file() {
        touch(&out);
        return Ok((out, false));
    }
    generate_thumbnail(source, &out, crop)?;
    Ok((out, true))
}

/// 新生成缩略图后按批触发淘汰检查，超过 300MB 时删除最久未使用的文件。
pub fn maybe_evict(cache_dir: &Path) {
    let n = GENERATED.fetch_add(1, Ordering::Relaxed);
    if n.is_multiple_of(EVICT_EVERY) {
        let _ = evict_cache_in(cache_dir, CACHE_LIMIT_BYTES);
    }
}

/// 统计目录内文件数与总字节数。
pub fn cache_stats_in(dir: &Path) -> (u64, u64) {
    let Ok(read) = fs::read_dir(dir) else {
        return (0, 0);
    };
    let mut bytes = 0u64;
    let mut files = 0u64;
    for entry in read.filter_map(Result::ok) {
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                bytes += meta.len();
                files += 1;
            }
        }
    }
    (bytes, files)
}

/// 清空缓存目录内所有文件，返回释放的字节数。
pub fn clear_cache_in(dir: &Path) -> Result<u64, String> {
    let read = match fs::read_dir(dir) {
        Ok(r) => r,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(format!("读取缓存目录失败：{e}")),
    };
    let mut freed = 0u64;
    let mut first_err: Option<String> = None;
    for entry in read.filter_map(Result::ok) {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        match fs::remove_file(&path) {
            Ok(()) => freed += meta.len(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => {
                if first_err.is_none() {
                    first_err = Some(format!("删除缓存文件失败：{e}"));
                }
            }
        }
    }
    match first_err {
        Some(e) => Err(e),
        None => Ok(freed),
    }
}

/// 超出上限时按修改时间从旧到新删除，清到上限的 90% 为止（留余量避免频繁清理）。
/// 返回删除的字节数。
pub fn evict_cache_in(dir: &Path, limit: u64) -> u64 {
    let Ok(read) = fs::read_dir(dir) else {
        return 0;
    };
    let mut entries: Vec<(SystemTime, PathBuf, u64)> = Vec::new();
    let mut total = 0u64;
    for entry in read.filter_map(Result::ok) {
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        let modified = meta.modified().unwrap_or(UNIX_EPOCH);
        total += meta.len();
        entries.push((modified, entry.path(), meta.len()));
    }
    if total <= limit {
        return 0;
    }
    let target = limit / 10 * 9;
    entries.sort_by_key(|(modified, _, _)| *modified);
    let mut freed = 0u64;
    for (_, path, len) in entries {
        if total - freed <= target {
            break;
        }
        if fs::remove_file(&path).is_ok() {
            freed += len;
        }
    }
    freed
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir =
            std::env::temp_dir().join(format!("koma-thumb-{tag}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn cache_key_changes_with_path_len_mtime_and_spec() {
        let p = Path::new("/a/001.jpg");
        let base = cache_key(p, 100, 123, None);
        assert_eq!(base, cache_key(p, 100, 123, None));
        assert_ne!(base, cache_key(Path::new("/a/002.jpg"), 100, 123, None));
        assert_ne!(base, cache_key(p, 101, 123, None));
        assert_ne!(base, cache_key(p, 100, 124, None));
        // 裁剪区域变化得到不同缓存键
        let c1 = CropRect {
            x: 0.1,
            y: 0.1,
            width: 0.8,
            height: 0.8,
        };
        let c2 = CropRect {
            x: 0.2,
            y: 0.1,
            width: 0.8,
            height: 0.8,
        };
        assert_ne!(base, cache_key(p, 100, 123, Some(&c1)));
        assert_ne!(
            cache_key(p, 100, 123, Some(&c1)),
            cache_key(p, 100, 123, Some(&c2))
        );
    }

    #[test]
    fn generates_512px_jpeg_and_hits_cache() {
        let dir = temp_dir("gen");
        let src = dir.join("page.png");
        let img = image::RgbImage::from_pixel(1024, 512, image::Rgb([120, 80, 200]));
        img.save(&src).unwrap();

        let cache = dir.join("cache");
        let (out, generated) = ensure_thumbnail_in(&cache, &src, None).unwrap();
        assert!(generated);
        assert!(out.is_file());
        let thumb = image::open(&out).unwrap();
        assert_eq!((thumb.width(), thumb.height()), (512, 256));

        // 再次请求命中缓存，不重新生成
        let (out2, generated2) = ensure_thumbnail_in(&cache, &src, None).unwrap();
        assert!(!generated2);
        assert_eq!(out, out2);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn small_image_is_not_upscaled() {
        let dir = temp_dir("small");
        let src = dir.join("tiny.png");
        image::RgbImage::from_pixel(100, 60, image::Rgb([10, 20, 30]))
            .save(&src)
            .unwrap();
        let cache = dir.join("cache");
        let (out, _) = ensure_thumbnail_in(&cache, &src, None).unwrap();
        let thumb = image::open(&out).unwrap();
        assert_eq!((thumb.width(), thumb.height()), (100, 60));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn cropped_thumbnail_uses_crop_size() {
        let dir = temp_dir("crop");
        let src = dir.join("page.png");
        image::RgbImage::from_pixel(200, 100, image::Rgb([120, 80, 200]))
            .save(&src)
            .unwrap();
        let cache = dir.join("cache");
        let rect = CropRect {
            x: 0.25,
            y: 0.25,
            width: 0.5,
            height: 0.5,
        };
        let (out, _) = ensure_thumbnail_in(&cache, &src, Some(&rect)).unwrap();
        let thumb = image::open(&out).unwrap();
        assert_eq!((thumb.width(), thumb.height()), (100, 50));
        // 裁剪与未裁剪各自独立缓存
        let (plain, _) = ensure_thumbnail_in(&cache, &src, None).unwrap();
        assert_ne!(out, plain);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_source_returns_error() {
        let dir = temp_dir("missing");
        let err = ensure_thumbnail_in(&dir.join("cache"), &dir.join("nope.jpg"), None);
        assert!(err.is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn stats_clear_and_eviction() {
        let dir = temp_dir("evict");
        for i in 0..5u8 {
            let p = dir.join(format!("{i}.bin"));
            fs::write(&p, vec![i; 100]).unwrap();
            let t = UNIX_EPOCH + std::time::Duration::from_secs(1_700_000_000 + i as u64);
            fs::OpenOptions::new()
                .write(true)
                .open(&p)
                .unwrap()
                .set_modified(t)
                .unwrap();
        }
        assert_eq!(cache_stats_in(&dir), (500, 5));

        // 上限 350 → 清到 315，按最旧优先删掉 0、1 两个文件
        let freed = evict_cache_in(&dir, 350);
        assert_eq!(freed, 200);
        assert!(!dir.join("0.bin").exists());
        assert!(!dir.join("1.bin").exists());
        assert!(dir.join("4.bin").exists());
        assert_eq!(cache_stats_in(&dir), (300, 3));

        let freed_all = clear_cache_in(&dir).unwrap();
        assert_eq!(freed_all, 300);
        assert_eq!(cache_stats_in(&dir), (0, 0));
        let _ = fs::remove_dir_all(&dir);
    }
}
