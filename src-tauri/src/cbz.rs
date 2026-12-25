//! CBZ 漫画包导入：检查包内图片条目与 ComicInfo 元数据、安全解压到应用缓存目录。
//!
//! 设计要点：
//! - 只读取图片条目（与目录扫描相同的 6 种扩展名），忽略目录条目、隐藏文件 / 隐藏目录、
//!   `__MACOSX` 资源分支与非图片文件；按包内相对路径自然排序（同一子目录连续，2 排在 10 前）。
//! - 解压时只取条目末段文件名并清洗为跨平台合法文件名（重名自动追加 `_2`、`_3`…），
//!   写入导入根目录下的独立子目录，不还原包内目录结构，因此不存在路径穿越（Zip Slip）的可能。
//! - 每个 CBZ 对应一个任务 id 与独立解压目录；读取前校验条目数量与解压后体积上限，防止 Zip 炸弹。
//! - 解压副本属于持久化导入库：存放在应用数据目录，随工作区快照跨启动保留；
//!   应用只清理不再被任何任务引用的孤立目录，原 CBZ 始终保持只读。

use crate::models::{ComicTask, PageImage, ReadingDirection};
use crate::packer::sanitize_filename;
use crate::scanner;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use zip::ZipArchive;

/// 解压副本根目录名（位于应用缓存目录下）。
pub const IMPORTS_SUBDIR: &str = "cbz-imports";
/// 单个 CBZ 允许的图片条目数上限。
const MAX_ENTRIES: usize = 20_000;
/// 单张图片解压后体积上限（512 MB）。
const MAX_ENTRY_BYTES: u64 = 512 * 1024 * 1024;
/// 单个 CBZ 解压后总体积上限（8 GB）。
const MAX_TOTAL_BYTES: u64 = 8 * 1024 * 1024 * 1024;
/// ComicInfo.xml 读取上限（1 MB）。
const MAX_COMICINFO_BYTES: u64 = 1024 * 1024;
/// 解压到磁盘时文件名主干的最大字符数，避免超出部分文件系统的单段文件名长度限制。
const MAX_STEM_CHARS: usize = 80;
/// 字节换算为 MB 的除数（仅用于体积上限提示文案）。
const MB: u64 = 1024 * 1024;

/// 包内第一层子目录分组（预览用）：名称 + 图片张数。
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CbzGroupCount {
    pub name: String,
    pub count: usize,
}

/// CBZ 预览信息（选择文件后、确认导入前展示；单本失败时 ok=false 并给出 error）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CbzPreview {
    /// 原 CBZ 文件路径
    pub path: String,
    /// CBZ 文件名（去扩展名）
    pub name: String,
    pub ok: bool,
    pub error: Option<String>,
    pub page_count: usize,
    /// 包根目录散图数（未归入任何第一层子目录）
    pub loose_count: usize,
    pub groups: Vec<CbzGroupCount>,
    /// 回填后的默认书名（ComicInfo 的 Title，空则取文件名）
    pub title: String,
    /// 是否读取到 ComicInfo.xml
    pub has_comicinfo: bool,
}

/// 导入后每组（第一层子目录）对应的解压图片路径，用于「每个子文件夹建一话」。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CbzChapterGroup {
    pub name: String,
    pub paths: Vec<String>,
}

/// 单本 CBZ 的导入结果：成功时带已建好的任务与分组，失败时带原因（不影响同批其他本）。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CbzImportResult {
    pub path: String,
    pub ok: bool,
    pub error: Option<String>,
    pub task: Option<ComicTask>,
    pub groups: Vec<CbzChapterGroup>,
}

/// ComicInfo.xml 中与本应用字段对应的元数据。
#[derive(Debug, Clone, Default, PartialEq)]
pub struct CbzMeta {
    pub title: String,
    pub author: String,
    pub series: String,
    pub volume: String,
    pub reading_direction: Option<ReadingDirection>,
}

/// 包内一个图片条目（按相对路径自然排序后的顺序保存）。
#[derive(Debug, Clone)]
struct Entry {
    /// ZIP 内条目索引（读取内容时使用）
    index: usize,
    /// 归一化后的相对路径（正斜杠分隔）
    rel: String,
    /// 末段文件名（展示 / 错误提示用）
    filename: String,
}

/// 单个 CBZ 的目录（只读元信息，不读取图片内容）。
struct Index {
    entries: Vec<Entry>,
    groups: Vec<CbzGroupCount>,
    loose_count: usize,
    meta: CbzMeta,
    has_comicinfo: bool,
}

/// 应用数据目录下的持久化 CBZ 解压根目录（不自动创建）。
pub fn imports_root(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("获取应用数据目录失败：{e}"))?;
    Ok(base.join(IMPORTS_SUBDIR))
}

/// 启动准备：确保导入根目录存在（持久化目录，已有解压副本保留，由孤立清理按快照回收）。
pub fn prepare_imports_root(root: &Path) -> Result<(), String> {
    fs::create_dir_all(root).map_err(|e| format!("创建导入目录失败：{e}"))?;
    Ok(())
}

/// 清理导入根目录下未被任何保留路径引用的子目录（只处理根目录下一级条目）。
/// `keep_paths` 为仍需保留的页面路径（含回收站中可还原的页面）；
/// `removable_paths` 为 Some 时只允许删除这些路径所在的目录（用于彻底删除回收站条目，
/// 避免误删并发导入刚刚创建的新目录）；为 None 时清理全部孤立条目（启动 / 放弃恢复）。
/// 返回删除的条目数。
pub fn prune_imports_orphans(
    root: &Path,
    keep_paths: &[String],
    removable_paths: Option<&[String]>,
) -> Result<usize, String> {
    if !root.exists() {
        return Ok(0);
    }
    let root_canon = fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let top_dir_of = |raw: &str| -> Option<String> {
        let path = Path::new(raw);
        let rel = path.strip_prefix(root).ok().map(|r| r.to_path_buf()).or_else(|| {
            let parent = path.parent()?;
            let parent_canon = fs::canonicalize(parent).ok()?;
            let canon_path = parent_canon.join(path.file_name()?);
            canon_path.strip_prefix(&root_canon).ok().map(|r| r.to_path_buf())
        })?;
        let first = rel.components().next()?;
        Some(first.as_os_str().to_string_lossy().to_string())
    };
    let keep: HashSet<String> = keep_paths.iter().filter_map(|p| top_dir_of(p)).collect();
    let removable: Option<HashSet<String>> =
        removable_paths.map(|paths| paths.iter().filter_map(|p| top_dir_of(p)).collect());
    let entries = fs::read_dir(root).map_err(|e| format!("清理导入缓存失败：{e}"))?;
    let mut removed = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if keep.contains(&name) {
            continue;
        }
        if let Some(allowed) = &removable {
            if !allowed.contains(&name) {
                continue;
            }
        }
        let path = entry.path();
        let res = if path.is_dir() {
            fs::remove_dir_all(&path)
        } else {
            fs::remove_file(&path)
        };
        if res.is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

/// 统一条目路径：反斜杠转正斜杠，去掉空段与 `.` 段。
fn normalized_rel(raw: &str) -> String {
    raw.replace('\\', "/")
        .split('/')
        .filter(|seg| !seg.is_empty() && *seg != ".")
        .collect::<Vec<_>>()
        .join("/")
}

/// 需要跳过的路径段：隐藏文件 / 隐藏目录（`.` 开头）与 macOS 的 `__MACOSX` 资源目录。
fn is_skipped_segment(seg: &str) -> bool {
    seg.starts_with('.') || seg.eq_ignore_ascii_case("__MACOSX")
}

/// 读取 ZIP 目录：筛选图片条目、自然排序并统计第一层子目录分组。
fn read_index(archive: &mut ZipArchive<File>) -> Result<Index, String> {
    let total = archive.len();
    let mut entries: Vec<Entry> = Vec::new();
    for i in 0..total {
        let (raw_name, is_dir, encrypted) = {
            let file = archive
                .by_index_raw(i)
                .map_err(|e| format!("无法读取 CBZ 压缩包：{e}"))?;
            let name = match file.name() {
                Ok(n) => n.into_owned(),
                Err(_) => String::from_utf8_lossy(file.name_raw()).into_owned(),
            };
            (name, file.is_dir(), file.encrypted())
        };
        if is_dir {
            continue;
        }
        let rel = normalized_rel(&raw_name);
        if rel.is_empty() {
            continue;
        }
        let segments: Vec<&str> = rel.split('/').collect();
        if segments.iter().any(|seg| is_skipped_segment(seg)) {
            continue;
        }
        let filename = segments.last().copied().unwrap_or("").to_string();
        // 末段必须是受支持的图片文件名（同时排除 `..`、Thumbs.db 与无扩展名文件）。
        if filename.is_empty()
            || filename == ".."
            || !scanner::is_image_file(Path::new(&filename))
        {
            continue;
        }
        if encrypted {
            return Err("CBZ 已加密，无法导入".to_string());
        }
        entries.push(Entry {
            index: i,
            rel,
            filename,
        });
    }

    entries.sort_by(|a, b| {
        scanner::compare_relative_paths(Path::new(&a.rel), Path::new(&b.rel))
            .then(a.index.cmp(&b.index))
    });

    if entries.is_empty() {
        return Err("CBZ 内没有可导入的图片".to_string());
    }
    if entries.len() > MAX_ENTRIES {
        return Err(format!("CBZ 内图片数量过多（超过 {MAX_ENTRIES} 张）"));
    }

    let (groups, loose_count) = group_summary(&entries);
    let (meta, has_comicinfo) = match read_comicinfo(archive) {
        Some(m) => (m, true),
        None => (CbzMeta::default(), false),
    };
    Ok(Index {
        entries,
        groups,
        loose_count,
        meta,
        has_comicinfo,
    })
}

/// 统计第一层子目录分组（按首次出现顺序，即自然排序顺序）与根目录散图数。
fn group_summary(entries: &[Entry]) -> (Vec<CbzGroupCount>, usize) {
    let mut groups: Vec<CbzGroupCount> = Vec::new();
    let mut index: HashMap<&str, usize> = HashMap::new();
    let mut loose = 0usize;
    for e in entries {
        match e.rel.split_once('/') {
            Some((first, _)) => {
                if let Some(&gi) = index.get(first) {
                    groups[gi].count += 1;
                } else {
                    index.insert(first, groups.len());
                    groups.push(CbzGroupCount {
                        name: first.to_string(),
                        count: 1,
                    });
                }
            }
            None => loose += 1,
        }
    }
    (groups, loose)
}

/// 打开 CBZ 并读取目录；同时返回文件名主干（去扩展名）。
fn open_index(path: &Path) -> Result<(String, Index), String> {
    let name = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let file = File::open(path).map_err(|e| format!("无法读取 CBZ 压缩包：{e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("无法读取 CBZ 压缩包：{e}"))?;
    let index = read_index(&mut archive)?;
    Ok((name, index))
}

/// 检查单个 CBZ：返回页数、分组与回填后的默认书名；任何失败都折叠为 ok=false 的预览。
pub fn inspect_archive(path: &Path) -> CbzPreview {
    let path_str = path.to_string_lossy().to_string();
    let fallback_name = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    match open_index(path) {
        Ok((name, index)) => {
            let meta_title = index.meta.title.trim();
            let title = if meta_title.is_empty() {
                name.clone()
            } else {
                meta_title.to_string()
            };
            CbzPreview {
                path: path_str,
                name,
                ok: true,
                error: None,
                page_count: index.entries.len(),
                loose_count: index.loose_count,
                groups: index.groups.clone(),
                title,
                has_comicinfo: index.has_comicinfo,
            }
        }
        Err(error) => CbzPreview {
            path: path_str,
            name: fallback_name,
            ok: false,
            error: Some(error),
            page_count: 0,
            loose_count: 0,
            groups: Vec::new(),
            title: String::new(),
            has_comicinfo: false,
        },
    }
}

/// 导入单个 CBZ：解压图片到导入根目录下的独立子目录并构建任务。
/// 任一步骤失败都会删除本次已创建的目录，不在缓存里留下半成品。
pub fn import_archive(
    path: &Path,
    imports_root: &Path,
) -> Result<(ComicTask, Vec<CbzChapterGroup>), String> {
    let (name, index) = open_index(path)?;
    let id = scanner::new_id();
    let dir = imports_root.join(&id);
    fs::create_dir_all(&dir).map_err(|e| format!("创建导入目录失败：{e}"))?;
    match extract_into(path, &index, &dir, &id, &name) {
        Ok(ok) => Ok(ok),
        Err(e) => {
            let _ = fs::remove_dir_all(&dir);
            Err(e)
        }
    }
}

/// 单本 CBZ 导入（不向外抛错）：失败信息记录在结果对象里，便于同批继续导入其余文件。
pub fn import_one(path: &Path, imports_root: &Path) -> CbzImportResult {
    let path_str = path.to_string_lossy().to_string();
    match import_archive(path, imports_root) {
        Ok((task, groups)) => CbzImportResult {
            path: path_str,
            ok: true,
            error: None,
            task: Some(task),
            groups,
        },
        Err(error) => CbzImportResult {
            path: path_str,
            ok: false,
            error: Some(error),
            task: None,
            groups: Vec::new(),
        },
    }
}

/// 解压图片并构建任务：仅使用条目末段文件名，重名按忽略大小写去重追加 `_2`、`_3`…。
fn extract_into(
    source: &Path,
    index: &Index,
    dir: &Path,
    id: &str,
    source_name: &str,
) -> Result<(ComicTask, Vec<CbzChapterGroup>), String> {
    let file = File::open(source).map_err(|e| format!("无法读取 CBZ 压缩包：{e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("无法读取 CBZ 压缩包：{e}"))?;

    let mut used: HashSet<String> = HashSet::new();
    let mut pages: Vec<PageImage> = Vec::with_capacity(index.entries.len());
    let mut groups: Vec<CbzChapterGroup> = Vec::new();
    let mut group_index: HashMap<String, usize> = HashMap::new();
    let mut total_written: u64 = 0;

    for entry in &index.entries {
        let mut src = archive
            .by_index(entry.index)
            .map_err(|e| format!("解压「{}」失败：{e}", entry.filename))?;
        if src.encrypted() {
            return Err("CBZ 已加密，无法导入".to_string());
        }
        let name = unique_name(&safe_disk_name(&entry.filename), &mut used);
        let out_path = dir.join(&name);
        let mut out = BufWriter::new(
            File::create(&out_path).map_err(|e| format!("解压「{}」失败：{e}", entry.filename))?,
        );

        let remaining = MAX_TOTAL_BYTES.saturating_sub(total_written);
        let cap = MAX_ENTRY_BYTES.min(remaining);
        let written = match copy_limited(&mut src, &mut out, cap) {
            Ok(n) => n,
            Err(CopyFailure::TooLarge) => {
                let mb = if remaining < MAX_ENTRY_BYTES {
                    MAX_TOTAL_BYTES / MB
                } else {
                    MAX_ENTRY_BYTES / MB
                };
                return Err(format!("CBZ 内图片解压后体积过大（超过 {mb} MB）"));
            }
            Err(CopyFailure::Io(e)) => {
                return Err(format!("解压「{}」失败：{e}", entry.filename));
            }
        };
        out.flush()
            .map_err(|e| format!("解压「{}」失败：{e}", entry.filename))?;
        drop(out);
        total_written += written;

        let page = PageImage {
            path: out_path.to_string_lossy().to_string(),
            filename: name,
            crop: None,
        };
        if let Some((first, _)) = entry.rel.split_once('/') {
            match group_index.get(first) {
                Some(&gi) => groups[gi].paths.push(page.path.clone()),
                None => {
                    group_index.insert(first.to_string(), groups.len());
                    groups.push(CbzChapterGroup {
                        name: first.to_string(),
                        paths: vec![page.path.clone()],
                    });
                }
            }
        }
        pages.push(page);
    }

    let meta_title = index.meta.title.trim();
    let raw_title = if meta_title.is_empty() {
        source_name.trim()
    } else {
        meta_title
    };
    let title = if raw_title.is_empty() {
        "未命名".to_string()
    } else {
        raw_title.to_string()
    };
    let task = ComicTask {
        id: id.to_string(),
        title,
        author: index.meta.author.trim().to_string(),
        series: index.meta.series.trim().to_string(),
        volume: index.meta.volume.trim().to_string(),
        reading_direction: index
            .meta
            .reading_direction
            .unwrap_or(ReadingDirection::LeftToRight),
        pages,
        source_dir: Some(dir.to_string_lossy().to_string()),
    };
    Ok((task, groups))
}

/// 读取包内 ComicInfo.xml（取层级最浅的一处），解析失败时视为没有元数据。
fn read_comicinfo(archive: &mut ZipArchive<File>) -> Option<CbzMeta> {
    let total = archive.len();
    let mut best: Option<(usize, usize)> = None; // (深度, 条目索引)
    for i in 0..total {
        let found = {
            let Ok(file) = archive.by_index_raw(i) else {
                continue;
            };
            if file.is_dir() {
                None
            } else {
                let raw = match file.name() {
                    Ok(n) => n.into_owned(),
                    Err(_) => String::from_utf8_lossy(file.name_raw()).into_owned(),
                };
                let rel = normalized_rel(&raw);
                let base = rel.rsplit('/').next().unwrap_or("").to_string();
                if base.eq_ignore_ascii_case("comicinfo.xml") {
                    Some(rel.matches('/').count())
                } else {
                    None
                }
            }
        };
        if let Some(depth) = found {
            if best.map(|(d, _)| depth < d).unwrap_or(true) {
                best = Some((depth, i));
            }
        }
    }
    let (_, idx) = best?;
    let mut file = archive.by_index(idx).ok()?;
    let mut buf = Vec::new();
    file.by_ref()
        .take(MAX_COMICINFO_BYTES)
        .read_to_end(&mut buf)
        .ok()?;
    let text = String::from_utf8_lossy(&buf);
    Some(parse_comicinfo(text.trim_start_matches('\u{feff}')))
}

/// 解析 ComicInfo.xml 中本应用关心的字段（Title / Series / Writer / Volume / Manga）。
fn parse_comicinfo(xml: &str) -> CbzMeta {
    let manga = tag_text(xml, "Manga").unwrap_or_default();
    let m = manga.trim().to_ascii_lowercase();
    let reading_direction = if m.is_empty() {
        None
    } else if m.contains("righttoleft") {
        Some(ReadingDirection::RightToLeft)
    } else {
        Some(ReadingDirection::LeftToRight)
    };
    CbzMeta {
        title: tag_text(xml, "Title").unwrap_or_default(),
        author: tag_text(xml, "Writer").unwrap_or_default(),
        series: tag_text(xml, "Series").unwrap_or_default(),
        volume: tag_text(xml, "Volume").unwrap_or_default(),
        reading_direction,
    }
}

/// 提取第一个 `<tag ...>文本</tag>` 的文本（去首尾空白并还原 XML 实体）；自闭合或缺失返回 None。
fn tag_text(xml: &str, tag: &str) -> Option<String> {
    let lower = xml.to_ascii_lowercase();
    let open = format!("<{}", tag.to_ascii_lowercase());
    let close = format!("</{}>", tag.to_ascii_lowercase());
    let mut from = 0usize;
    while let Some(rel) = lower[from..].find(&open) {
        let start = from + rel;
        let after_open = start + open.len();
        // 标签名后必须紧跟空白或 '>'，避免把 <TitleAlternate> 当作 <Title>。
        match lower[after_open..].chars().next() {
            Some(c) if c.is_ascii_whitespace() || c == '>' => {}
            _ => {
                from = after_open;
                continue;
            }
        }
        let gt_rel = lower[start..].find('>')?;
        let gt = start + gt_rel;
        if xml[start..=gt].trim_end().ends_with("/>") {
            return None;
        }
        let content_start = gt + 1;
        let close_rel = lower[content_start..].find(&close)?;
        let content_end = content_start + close_rel;
        return Some(xml_unescape(xml[content_start..content_end].trim()));
    }
    None
}

/// 还原 XML 实体（命名实体与十进制 / 十六进制数字引用）；无法识别的实体原样保留。
fn xml_unescape(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let tail = &rest[i..];
        if let Some(semi) = tail.find(';') {
            let ent = &tail[1..semi];
            let decoded = match ent {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                _ if ent.starts_with("#x") || ent.starts_with("#X") => {
                    u32::from_str_radix(&ent[2..], 16).ok().and_then(char::from_u32)
                }
                _ if ent.starts_with('#') => ent[1..]
                    .parse::<u32>()
                    .ok()
                    .and_then(char::from_u32),
                _ => None,
            };
            if let Some(c) = decoded {
                out.push(c);
                rest = &tail[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = &tail[1..];
    }
    out.push_str(rest);
    out
}

/// 把包内文件名清洗成可落盘的跨平台文件名（保留扩展名；过长主干截断）。
fn safe_disk_name(original: &str) -> String {
    let sanitized = sanitize_filename(original);
    let p = Path::new(&sanitized);
    let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or(&sanitized);
    let ext = p.extension().and_then(|s| s.to_str()).unwrap_or("");
    let chars: Vec<char> = stem.chars().collect();
    if chars.len() <= MAX_STEM_CHARS {
        return sanitized;
    }
    let cut: String = chars[..MAX_STEM_CHARS].iter().collect();
    let cut = cut.trim_end_matches([' ', '.']);
    let cut = if cut.is_empty() { "page" } else { cut };
    if ext.is_empty() {
        cut.to_string()
    } else {
        format!("{cut}.{ext}")
    }
}

/// 解压目标文件名去重（忽略大小写）：重名时依次尝试 `主干_2.扩展名`、`主干_3.扩展名`…
fn unique_name(base: &str, used: &mut HashSet<String>) -> String {
    if used.insert(base.to_ascii_lowercase()) {
        return base.to_string();
    }
    let p = Path::new(base);
    let stem = p
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| base.to_string());
    let ext = p.extension().map(|s| s.to_string_lossy().to_string());
    let mut n = 2usize;
    loop {
        let candidate = match &ext {
            Some(e) => format!("{stem}_{n}.{e}"),
            None => format!("{stem}_{n}"),
        };
        if used.insert(candidate.to_ascii_lowercase()) {
            return candidate;
        }
        n += 1;
    }
}

/// 有上限的流式复制失败原因：超出体积上限或读写错误。
enum CopyFailure {
    TooLarge,
    Io(std::io::Error),
}

/// 流式复制并限制写出字节数：超过 `limit` 立即停止并返回 TooLarge（不信任条目声明大小）。
fn copy_limited<R: Read, W: Write>(
    reader: &mut R,
    writer: &mut W,
    limit: u64,
) -> Result<u64, CopyFailure> {
    let mut buf = [0u8; 64 * 1024];
    let mut written: u64 = 0;
    loop {
        let n = reader.read(&mut buf).map_err(CopyFailure::Io)?;
        if n == 0 {
            break;
        }
        written += n as u64;
        if written > limit {
            return Err(CopyFailure::TooLarge);
        }
        writer.write_all(&buf[..n]).map_err(CopyFailure::Io)?;
    }
    Ok(written)
}

/// 重命名原 CBZ 的单本请求（书名由导入预览弹窗最终确定，后端负责清洗为合法文件名）。
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameCbzItem {
    pub path: String,
    pub title: String,
}

/// 重命名原 CBZ 时目标文件名已存在的处理策略（由用户在导入预览弹窗中选择）。
#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum RenameConflictPolicy {
    /// 自动追加 ` (2)`、` (3)` 等后缀，绝不覆盖已有文件
    Suffix,
    /// 跳过该本（不重命名，也不改已有文件）
    Skip,
    /// 替换同名文件（先备份目标再替换，失败时恢复）
    Overwrite,
}

/// 单本原 CBZ 的重命名结果：成功时 `new_path` 为新路径；无需改名时 `renamed=false` 且无错误；
/// 因重名跳过时 `skipped=true`；失败时 `error` 为原因。
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RenameCbzResult {
    pub path: String,
    pub new_path: Option<String>,
    pub renamed: bool,
    pub skipped: bool,
    pub error: Option<String>,
}

/// 以同目录临时备份替换已存在的目标文件：先把目标移走再重命名源文件，失败则恢复目标。
/// 这样即使跨平台 `rename` 不允许覆盖已存在文件，也不会在失败时丢失目标文件。
fn replace_via_backup(src: &Path, target: &Path) -> std::io::Result<()> {
    let parent = target.parent().unwrap_or_else(|| Path::new(""));
    let name = target
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "target.cbz".to_string());
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let backup = parent.join(format!(".{name}.bak-{}-{nanos}", std::process::id()));
    fs::rename(target, &backup)?;
    match fs::rename(src, target) {
        Ok(()) => {
            let _ = fs::remove_file(&backup);
            Ok(())
        }
        Err(e) => {
            let _ = fs::rename(&backup, target);
            Err(e)
        }
    }
}

/// 按书名重命名原 CBZ 文件（只改文件名，不改内容，始终保留原目录与 `.cbz` 扩展名）。
/// - 清洗后的文件名与当前文件名（含扩展名）完全一致：不做任何操作，`renamed=false`；
/// - 大小写不敏感文件系统上仅大小写不同（目标与源为同一文件）：直接改名；
/// - 目标已存在且为其他文件：按策略自动加 ` (2)` 后缀 / 跳过 / 备份后替换。
pub fn rename_source_archive(
    path: &str,
    title: &str,
    policy: RenameConflictPolicy,
) -> RenameCbzResult {
    let base = |error: Option<String>| RenameCbzResult {
        path: path.to_string(),
        new_path: None,
        renamed: false,
        skipped: false,
        error,
    };
    let src = Path::new(path);
    if !src.is_file() {
        return base(Some(format!("原 CBZ 文件不存在：{}", src.display())));
    }
    let parent = src.parent().unwrap_or_else(|| Path::new(""));
    let current_name = src
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let stem = sanitize_filename(title);
    let target_name = format!("{stem}.cbz");
    if current_name == target_name {
        return base(None);
    }
    let mut target = parent.join(&target_name);
    if target.exists() {
        let same_file = match (fs::canonicalize(src), fs::canonicalize(&target)) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        };
        if !same_file {
            match policy {
                RenameConflictPolicy::Skip => {
                    return RenameCbzResult {
                        path: path.to_string(),
                        new_path: None,
                        renamed: false,
                        skipped: true,
                        error: None,
                    };
                }
                RenameConflictPolicy::Suffix => {
                    let mut found = None;
                    for n in 2..=9999usize {
                        let candidate = parent.join(format!("{stem} ({n}).cbz"));
                        if !candidate.exists() {
                            found = Some(candidate);
                            break;
                        }
                    }
                    match found {
                        Some(p) => target = p,
                        None => {
                            return base(Some(
                                "无法重命名原 CBZ 文件：同名文件过多".to_string(),
                            ));
                        }
                    }
                }
                RenameConflictPolicy::Overwrite => {}
            }
        }
    }
    let existed = target.exists()
        && match (fs::canonicalize(src), fs::canonicalize(&target)) {
            (Ok(a), Ok(b)) => a != b,
            _ => true,
        };
    let result = if existed {
        replace_via_backup(src, &target)
    } else {
        fs::rename(src, &target)
    };
    match result {
        Ok(()) => RenameCbzResult {
            path: path.to_string(),
            new_path: Some(target.to_string_lossy().to_string()),
            renamed: true,
            skipped: false,
            error: None,
        },
        Err(e) => base(Some(format!("无法重命名原 CBZ 文件：{e}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    fn tmpdir(tag: &str) -> PathBuf {
        let mut d = std::env::temp_dir();
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        d.push(format!(
            "komabind-cbz-{tag}-{}-{nanos}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    /// 构造测试用 CBZ：每项为（条目名, 内容, 压缩方式）。
    fn write_zip(path: &Path, entries: &[(&str, &[u8], CompressionMethod)]) {
        let file = File::create(path).unwrap();
        let mut zip = ZipWriter::new(file);
        for (name, data, method) in entries {
            let opts = SimpleFileOptions::default().compression_method(*method);
            if name.ends_with('/') {
                zip.add_directory(name.trim_end_matches('/'), opts).unwrap();
            } else {
                zip.start_file(*name, opts).unwrap();
                zip.write_all(data).unwrap();
            }
        }
        zip.finish().unwrap();
    }

    #[test]
    fn inspect_filters_junk_sorts_naturally_and_groups_by_top_folder() {
        let dir = tmpdir("inspect");
        let cbz = dir.join("vol1.cbz");
        write_zip(
            &cbz,
            &[
                ("ch2/10.jpg", b"a", CompressionMethod::Stored),
                ("ch2/2.jpg", b"b", CompressionMethod::Deflated),
                ("ch1/001.png", b"c", CompressionMethod::Stored),
                ("cover.webp", b"d", CompressionMethod::Stored),
                ("notes.txt", b"x", CompressionMethod::Stored),
                ("__MACOSX/ch1/001.png", b"x", CompressionMethod::Stored),
                ("ch1/.hidden.jpg", b"x", CompressionMethod::Stored),
                ("ch1/._002.jpg", b"x", CompressionMethod::Stored),
                ("Thumbs.db", b"x", CompressionMethod::Stored),
                ("ch1/", b"", CompressionMethod::Stored),
            ],
        );
        let p = inspect_archive(&cbz);
        assert!(p.ok, "{:?}", p.error);
        assert_eq!(p.name, "vol1");
        assert_eq!(p.page_count, 4);
        assert_eq!(p.loose_count, 1);
        assert_eq!(
            p.groups,
            vec![
                CbzGroupCount {
                    name: "ch1".into(),
                    count: 1
                },
                CbzGroupCount {
                    name: "ch2".into(),
                    count: 2
                },
            ]
        );
        assert_eq!(p.title, "vol1");
        assert!(!p.has_comicinfo);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn inspect_reads_comicinfo_and_unescapes_entities() {
        let dir = tmpdir("meta");
        let cbz = dir.join("book.cbz");
        let xml = r#"<?xml version="1.0" encoding="utf-8"?>
<ComicInfo>
  <Title>Tom &amp; Jerry &#x2014; Vol 1</Title>
  <Series>S&amp;S</Series>
  <Writer>A &quot;B&quot; C</Writer>
  <Volume>3</Volume>
  <Manga>YesAndRightToLeft</Manga>
</ComicInfo>"#;
        write_zip(
            &cbz,
            &[
                ("001.jpg", b"a", CompressionMethod::Stored),
                ("ComicInfo.xml", xml.as_bytes(), CompressionMethod::Deflated),
            ],
        );
        let p = inspect_archive(&cbz);
        assert!(p.ok);
        assert!(p.has_comicinfo);
        assert_eq!(p.title, "Tom & Jerry — Vol 1");

        let (name, index) = open_index(&cbz).unwrap();
        assert_eq!(name, "book");
        assert_eq!(index.meta.title, "Tom & Jerry — Vol 1");
        assert_eq!(index.meta.series, "S&S");
        assert_eq!(index.meta.author, "A \"B\" C");
        assert_eq!(index.meta.volume, "3");
        assert_eq!(index.meta.reading_direction, Some(ReadingDirection::RightToLeft));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parse_comicinfo_defaults_and_manga_mapping() {
        let m = parse_comicinfo("<ComicInfo><Title></Title><Manga>No</Manga></ComicInfo>");
        assert_eq!(m.title, "");
        assert_eq!(m.reading_direction, Some(ReadingDirection::LeftToRight));
        let m = parse_comicinfo("<ComicInfo><Manga>NoAndRightToLeft</Manga></ComicInfo>");
        assert_eq!(m.reading_direction, Some(ReadingDirection::RightToLeft));
        let m = parse_comicinfo("<ComicInfo><TitleAlt>x</TitleAlt><Title>ok</Title></ComicInfo>");
        assert_eq!(m.title, "ok");
        assert_eq!(m.reading_direction, None);
        // 自闭合与缺失字段
        assert_eq!(parse_comicinfo("<ComicInfo><Title/></ComicInfo>").title, "");
        assert_eq!(parse_comicinfo("not xml").title, "");
    }

    #[test]
    fn inspect_reports_clear_errors() {
        let dir = tmpdir("errors");
        let bad = dir.join("bad.cbz");
        fs::write(&bad, b"this is not a zip").unwrap();
        let p = inspect_archive(&bad);
        assert!(!p.ok);
        assert!(p.error.unwrap().contains("无法读取 CBZ 压缩包"));

        let empty = dir.join("empty.cbz");
        write_zip(
            &empty,
            &[
                ("readme.txt", b"x", CompressionMethod::Stored),
                ("ComicInfo.xml", b"<ComicInfo/>", CompressionMethod::Stored),
            ],
        );
        let p = inspect_archive(&empty);
        assert!(!p.ok);
        assert_eq!(p.error.as_deref(), Some("CBZ 内没有可导入的图片"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn import_extracts_unique_pages_sorted_with_metadata() {
        let dir = tmpdir("import");
        let root = dir.join("imports");
        fs::create_dir_all(&root).unwrap();
        let cbz = dir.join("My Book.cbz");
        let xml = "<ComicInfo><Title>卷 &amp; 一</Title><Writer>作者</Writer><Series>系列</Series><Volume>2</Volume><Manga>Yes</Manga></ComicInfo>";
        write_zip(
            &cbz,
            &[
                ("b/001.jpg", b"B1", CompressionMethod::Stored),
                ("a/001.jpg", b"A1", CompressionMethod::Stored),
                ("001.jpg", b"ROOT", CompressionMethod::Deflated),
                ("ComicInfo.xml", xml.as_bytes(), CompressionMethod::Stored),
            ],
        );
        let (task, groups) = import_archive(&cbz, &root).unwrap();
        assert_eq!(task.title, "卷 & 一");
        assert_eq!(task.author, "作者");
        assert_eq!(task.series, "系列");
        assert_eq!(task.volume, "2");
        assert_eq!(task.reading_direction, ReadingDirection::LeftToRight);
        assert!(task.id.starts_with("task-"));
        assert_eq!(task.source_dir.as_deref(), Some(root.join(&task.id).to_string_lossy().as_ref()));
        assert_eq!(task.pages.len(), 3);

        // 排序：a/001.jpg、b/001.jpg、001.jpg（natord: "001.jpg" vs "a" → '0' < 'a'）
        let names: Vec<&str> = task.pages.iter().map(|p| p.filename.as_str()).collect();
        assert_eq!(names, vec!["001.jpg", "001_2.jpg", "001_3.jpg"]);
        // 路径均在本次导入目录下且文件真实存在，内容对应
        let import_dir = root.join(&task.id);
        for p in &task.pages {
            assert!(Path::new(&p.path).is_file());
            assert_eq!(Path::new(&p.path).parent(), Some(import_dir.as_path()));
        }
        let by_name = |n: &str| -> String {
            let p = task.pages.iter().find(|p| p.filename == n).unwrap();
            fs::read_to_string(&p.path).unwrap()
        };
        assert_eq!(by_name("001.jpg"), "ROOT");
        // a 与 b 两组（自然顺序：001.jpg 根散图 < a < b）
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0].name, "a");
        assert_eq!(groups[1].name, "b");
        assert_eq!(groups[0].paths.len(), 1);
        assert_eq!(groups[1].paths.len(), 1);
        assert_ne!(groups[0].paths[0], groups[1].paths[0]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn import_uses_file_stem_when_comicinfo_title_empty() {
        let dir = tmpdir("stem");
        let root = dir.join("imports");
        let cbz = dir.join("chapter-01.cbz");
        write_zip(
            &cbz,
            &[
                ("p1.png", b"a", CompressionMethod::Stored),
                ("ComicInfo.xml", b"<ComicInfo><Title>  </Title></ComicInfo>", CompressionMethod::Stored),
            ],
        );
        let (task, _) = import_archive(&cbz, &root).unwrap();
        assert_eq!(task.title, "chapter-01");
        assert_eq!(task.pages.len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn import_failure_removes_partial_directory() {
        let dir = tmpdir("cleanup");
        let root = dir.join("imports");
        fs::create_dir_all(&root).unwrap();
        let cbz = dir.join("broken.cbz");
        write_zip(
            &cbz,
            &[
                ("a.jpg", b"GOOD-DATA-A", CompressionMethod::Stored),
                ("b.jpg", b"GOOD-DATA-B", CompressionMethod::Stored),
            ],
        );
        // 破坏第二个条目的内容字节（长度不变）使其 CRC 校验失败
        let mut bytes = fs::read(&cbz).unwrap();
        let needle = b"GOOD-DATA-B";
        let pos = bytes
            .windows(needle.len())
            .position(|w| w == needle)
            .unwrap();
        bytes[pos] = b'X';
        fs::write(&cbz, &bytes).unwrap();

        let res = import_one(&cbz, &root);
        assert!(!res.ok);
        assert!(res.error.is_some());
        assert!(res.task.is_none());
        // 失败后不应在缓存目录留下半成品目录
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn prepare_root_keeps_existing_persistent_copies() {
        let dir = tmpdir("prepare");
        let root = dir.join("imports");
        fs::create_dir_all(root.join("task-keep")).unwrap();
        fs::write(root.join("task-keep").join("001.jpg"), b"old").unwrap();
        prepare_imports_root(&root).unwrap();
        assert!(root.is_dir());
        assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
        assert!(root.join("task-keep").join("001.jpg").is_file());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn prune_imports_orphans_keeps_referenced_dirs_and_removes_rest() {
        let dir = tmpdir("prune");
        let root = dir.join("imports");
        fs::create_dir_all(root.join("keep-a").join("nested")).unwrap();
        fs::create_dir_all(root.join("keep-b")).unwrap();
        fs::create_dir_all(root.join("orphan")).unwrap();
        fs::write(root.join("stray.txt"), b"x").unwrap();
        let keep = vec![
            root.join("keep-a").join("nested").join("001.jpg").to_string_lossy().to_string(),
            // 上级目录不是根目录的路径不应误保留任何条目
            dir.join("other").join("keep-c").join("002.jpg").to_string_lossy().to_string(),
        ];
        let removed = prune_imports_orphans(&root, &keep, None).unwrap();
        assert_eq!(removed, 3); // keep-b + orphan + stray.txt
        assert!(root.join("keep-a").join("nested").is_dir());
        assert!(!root.join("keep-b").exists());
        assert!(!root.join("orphan").exists());
        assert!(!root.join("stray.txt").exists());
        // 指定 removable_paths 时只删除列出的目录（不碰并发导入新建的目录）
        fs::create_dir_all(root.join("keep-b")).unwrap();
        fs::create_dir_all(root.join("new-import")).unwrap();
        let removable = vec![root.join("keep-b").join("001.jpg").to_string_lossy().to_string()];
        let removed = prune_imports_orphans(&root, &keep, Some(&removable)).unwrap();
        assert_eq!(removed, 1);
        assert!(!root.join("keep-b").exists());
        assert!(root.join("new-import").is_dir());
        // 缺失目录时安全返回 0
        assert_eq!(
            prune_imports_orphans(&dir.join("missing"), &keep, None).unwrap(),
            0
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn safe_names_and_unique_dedupe() {
        assert_eq!(safe_disk_name("001.jpg"), "001.jpg");
        assert_eq!(safe_disk_name("a?b.png"), "a_b.png");
        let long = format!("{}.jpg", "x".repeat(200));
        let cut = safe_disk_name(&long);
        assert!(cut.ends_with(".jpg"));
        assert_eq!(cut.trim_end_matches(".jpg").chars().count(), MAX_STEM_CHARS);

        let mut used = HashSet::new();
        assert_eq!(unique_name("001.jpg", &mut used), "001.jpg");
        assert_eq!(unique_name("001.JPG", &mut used), "001_2.JPG");
        assert_eq!(unique_name("001.jpg", &mut used), "001_3.jpg");
    }

    #[test]
    fn copy_limited_stops_when_over_cap() {
        let mut src = Cursor::new(vec![b'a'; 100]);
        let mut out = Vec::new();
        assert!(matches!(
            copy_limited(&mut src, &mut out, 99),
            Err(CopyFailure::TooLarge)
        ));
        let mut src = Cursor::new(vec![b'a'; 100]);
        let mut out = Vec::new();
        assert_eq!(copy_limited(&mut src, &mut out, 100).ok(), Some(100));
        assert_eq!(out.len(), 100);
    }

    #[test]
    fn rename_source_archive_moves_file_and_skips_unchanged() {
        let dir = tmpdir("rename");
        let src = dir.join("vol1.cbz");
        fs::write(&src, b"cbz-data").unwrap();
        let path = src.to_string_lossy().to_string();

        // 清洗后文件名相同：不重命名、不报错
        let same = rename_source_archive(&path, "vol1", RenameConflictPolicy::Suffix);
        assert!(!same.renamed && !same.skipped && same.error.is_none());
        assert!(src.is_file());

        // 书名含非法字符：清洗后重命名，内容不变
        let r = rename_source_archive(&path, "01. 第一卷:上", RenameConflictPolicy::Suffix);
        assert!(r.renamed && r.error.is_none(), "{:?}", r.error);
        assert!(!src.exists());
        let new_path = PathBuf::from(r.new_path.unwrap());
        assert_eq!(new_path.file_name().unwrap().to_string_lossy(), "01. 第一卷_上.cbz");
        assert_eq!(fs::read(&new_path).unwrap(), b"cbz-data");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_source_archive_conflict_policies() {
        let dir = tmpdir("conflict");
        let src = dir.join("old.cbz");
        let existing = dir.join("Book (2).cbz");
        fs::write(&src, b"new").unwrap();
        fs::write(dir.join("Book.cbz"), b"keep").unwrap();
        fs::write(&existing, b"existing").unwrap();
        let path = src.to_string_lossy().to_string();

        // skip：保留源与已有文件，标记 skipped
        let s = rename_source_archive(&path, "Book", RenameConflictPolicy::Skip);
        assert!(s.skipped && !s.renamed && s.error.is_none());
        assert_eq!(fs::read(&src).unwrap(), b"new");
        assert_eq!(fs::read(dir.join("Book.cbz")).unwrap(), b"keep");

        // suffix：跳过已占用的 Book.cbz，落到 Book (3).cbz
        let f = rename_source_archive(&path, "Book", RenameConflictPolicy::Suffix);
        assert!(f.renamed);
        assert_eq!(
            Path::new(f.new_path.as_ref().unwrap()).file_name().unwrap().to_string_lossy(),
            "Book (3).cbz"
        );
        assert_eq!(fs::read(dir.join("Book.cbz")).unwrap(), b"keep");
        assert_eq!(fs::read(&existing).unwrap(), b"existing");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_source_archive_overwrite_replaces_target_without_backup_left() {
        let dir = tmpdir("overwrite");
        let src = dir.join("old.cbz");
        let target = dir.join("Book.cbz");
        fs::write(&src, b"new").unwrap();
        fs::write(&target, b"old").unwrap();
        let r = rename_source_archive(
            &src.to_string_lossy(),
            "Book",
            RenameConflictPolicy::Overwrite,
        );
        assert!(r.renamed && r.error.is_none(), "{:?}", r.error);
        assert!(!src.exists());
        assert_eq!(fs::read(&target).unwrap(), b"new");
        let names: Vec<String> = fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names, vec!["Book.cbz".to_string()]);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_source_archive_reports_missing_file() {
        let dir = tmpdir("missing");
        let r = rename_source_archive(
            &dir.join("gone.cbz").to_string_lossy(),
            "Book",
            RenameConflictPolicy::Suffix,
        );
        assert!(!r.renamed && !r.skipped);
        assert!(r.error.unwrap().contains("原 CBZ 文件不存在"));
        let _ = fs::remove_dir_all(&dir);
    }
}
