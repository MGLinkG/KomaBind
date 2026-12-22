mod comicinfo;
mod models;
mod packer;
mod scanner;

use models::{ComicTask, PackOptions, PackResult, PageImage};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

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
fn pack_cbz(task: ComicTask, options: PackOptions, output_path: String) -> Result<PackResult, String> {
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            scan_directory,
            collect_pages,
            create_task,
            rename_page,
            sort_pages,
            pack_cbz,
            pack_batch
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
