mod comicinfo;
mod models;
mod packer;
mod scanner;
mod thumbnails;

use models::{ComicTask, PackOptions, PackResult, PageImage};
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// 拖拽路径分类结果：区分目录与可识别的图片文件。
#[derive(Debug, Serialize)]
struct DropPaths {
    dirs: Vec<String>,
    images: Vec<String>,
}

/// 拖拽路径分类：供前端决定走「扫描文件夹」还是「创建任务」。
/// 仅读取元数据做分类，不做扫描；实际扫描/收集时再由对应命令授权 asset 访问。
#[tauri::command]
fn classify_drop_paths(paths: Vec<String>) -> DropPaths {
    let mut dirs = Vec::new();
    let mut images = Vec::new();
    for p in paths {
        let path = PathBuf::from(&p);
        if path.is_dir() {
            dirs.push(p);
        } else if path.is_file() && scanner::is_image_file(&path) {
            images.push(p);
        }
    }
    DropPaths { dirs, images }
}

/// 目录扫描入口：每个第一层子目录 = 一本；根目录散图另作一本。
/// 成功后只放行用户所选目录的 asset 读取权限（用于缩略图 / 大图查看器）。
#[tauri::command]
fn scan_directory(app: AppHandle, path: String) -> Result<Vec<ComicTask>, String> {
    let root = PathBuf::from(&path);
    let tasks = scanner::scan_root(&root)?;
    if !tasks.is_empty() {
        app.asset_protocol_scope()
            .allow_directory(&root, true)
            .map_err(|e| format!("授权读取所选目录失败：{e}"))?;
    }
    Ok(tasks)
}

/// 收集选中的图片 / 文件夹（递归）为页列表；仅放行用户实际选择的路径。
#[tauri::command]
fn collect_pages(app: AppHandle, paths: Vec<String>) -> Result<Vec<PageImage>, String> {
    let bufs: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    let pages = scanner::collect_pages(&bufs)?;
    let scope = app.asset_protocol_scope();
    for p in &bufs {
        let res = if p.is_dir() {
            scope.allow_directory(p, true)
        } else if p.is_file() {
            scope.allow_file(p)
        } else {
            continue;
        };
        res.map_err(|e| format!("授权读取所选图片失败：{e}"))?;
    }
    Ok(pages)
}

/// 创建任务：使用预先扫描好的页面与用户确认的任务名。
#[tauri::command]
fn create_task(
    title: String,
    pages: Vec<PageImage>,
    source_dir: Option<String>,
) -> Result<ComicTask, String> {
    scanner::create_task(&title, pages, source_dir)
}

/// 重命名单页图片文件（仅文件名主体，保留扩展名），返回更新后的页面信息。
#[tauri::command]
fn rename_page(app: AppHandle, path: String, new_stem: String) -> Result<PageImage, String> {
    let renamed = scanner::rename_page(&PathBuf::from(&path), &new_stem)?;
    app.asset_protocol_scope()
        .allow_file(&renamed.path)
        .map_err(|e| format!("授权读取重命名后的图片失败：{e}"))?;
    Ok(renamed)
}

/// 按指定字段排序页面（filename / modified / created / size），仅重排列表不改文件。
#[tauri::command]
fn sort_pages(
    pages: Vec<PageImage>,
    key: String,
    descending: bool,
) -> Result<Vec<PageImage>, String> {
    scanner::sort_pages(pages, &key, descending)
}

/// 打包单本为 CBZ。
#[tauri::command]
fn pack_cbz(
    task: ComicTask,
    options: PackOptions,
    output_path: String,
) -> Result<PackResult, String> {
    packer::pack_task(&task, options, &PathBuf::from(output_path))
}

/// 批量打包：每本输出为 `输出目录/书名.cbz`。
#[tauri::command]
fn pack_batch(
    tasks: Vec<ComicTask>,
    options: PackOptions,
    output_dir: String,
) -> Result<Vec<PackResult>, String> {
    packer::pack_batch(&tasks, options, &PathBuf::from(output_dir))
}

/// 获取（必要时生成）列表 / 网格缩略图，返回缓存文件路径。
/// 解码与缩放放在阻塞线程池执行，避免大图解码阻塞主线程与界面。
#[tauri::command]
async fn get_thumbnail(app: AppHandle, path: String) -> Result<String, String> {
    let dir = thumbnails::cache_dir(&app)?;
    let src = PathBuf::from(path);
    let out = tauri::async_runtime::spawn_blocking(move || {
        let (out, generated) = thumbnails::ensure_thumbnail_in(&dir, &src)?;
        if generated {
            thumbnails::maybe_evict(&dir);
        }
        Ok::<PathBuf, String>(out)
    })
    .await
    .map_err(|e| format!("缩略图任务执行失败：{e}"))??;
    Ok(out.to_string_lossy().to_string())
}

/// 缩略图缓存统计：占用字节数、文件数、目录与上限（设置页展示）。
#[tauri::command]
async fn thumb_cache_stats(app: AppHandle) -> Result<thumbnails::ThumbCacheStats, String> {
    let dir = thumbnails::cache_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (bytes, files) = thumbnails::cache_stats_in(&dir);
        thumbnails::ThumbCacheStats {
            bytes,
            files,
            dir: dir.to_string_lossy().to_string(),
            limit_bytes: thumbnails::CACHE_LIMIT_BYTES,
        }
    })
    .await
    .map_err(|e| format!("读取缓存统计失败：{e}"))
}

/// 清空缩略图缓存，返回释放的字节数（不影响原图与打包结果）。
#[tauri::command]
async fn clear_thumb_cache(app: AppHandle) -> Result<u64, String> {
    let dir = thumbnails::cache_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || thumbnails::clear_cache_in(&dir))
        .await
        .map_err(|e| format!("清理缓存任务执行失败：{e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // 启动时准备缩略图缓存目录并放行 asset 读取（仅应用自己的缓存目录），
            // 同时后台跑一次容量淘汰，防止历史缓存超过上限。
            let handle = app.handle().clone();
            if let Ok(dir) = thumbnails::cache_dir(&handle) {
                let _ = std::fs::create_dir_all(&dir);
                if let Err(e) = app.asset_protocol_scope().allow_directory(&dir, true) {
                    eprintln!("授权缩略图缓存目录失败：{e}");
                }
                std::thread::spawn(move || {
                    thumbnails::evict_cache_in(&dir, thumbnails::CACHE_LIMIT_BYTES);
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            scan_directory,
            collect_pages,
            classify_drop_paths,
            create_task,
            rename_page,
            sort_pages,
            pack_cbz,
            pack_batch,
            get_thumbnail,
            thumb_cache_stats,
            clear_thumb_cache
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// 拖拽分类：目录归入 dirs，仅图片文件归入 images；普通文件与不存在的路径都忽略。
    #[test]
    fn classify_drop_paths_separates_dirs_and_images() {
        let dir = std::env::temp_dir().join(format!("koma-classify-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let img = dir.join("001.jpg");
        fs::write(&img, b"x").unwrap();
        let txt = dir.join("note.txt");
        fs::write(&txt, b"x").unwrap();
        let missing = dir.join("missing.png");

        let r = classify_drop_paths(vec![
            dir.to_string_lossy().to_string(),
            img.to_string_lossy().to_string(),
            txt.to_string_lossy().to_string(),
            missing.to_string_lossy().to_string(),
        ]);

        assert_eq!(r.dirs, vec![dir.to_string_lossy().to_string()]);
        assert_eq!(r.images, vec![img.to_string_lossy().to_string()]);

        let _ = fs::remove_dir_all(&dir);
    }
}
