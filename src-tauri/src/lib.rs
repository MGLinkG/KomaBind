mod access;
mod cbz;
mod comicinfo;
mod crop;
mod install_guard;
mod models;
mod packer;
mod scanner;
mod thumbnails;
mod workspace;

use models::{ComicTask, CropRect, PackOptions, PackResult, PageImage};
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, WindowEvent};
use tauri_plugin_dialog::DialogExt;

// 命令返回给前端的原生文件对话框结果。
// 文件选择全部在 Rust 侧弹出：只有用户在系统对话框里真实选中的路径才会被登记到
// 会话白名单并返回给 webview，前端无法自行伪造授权。

/// 打开目录选择框；选中目录登记为可读根目录。输出目录类选择同样登记（用户已主动选中，风险可接受）。
#[tauri::command]
async fn pick_directory(app: AppHandle, title: Option<String>) -> Result<Option<String>, String> {
    let mut builder = app.dialog().file();
    if let Some(t) = title {
        builder = builder.set_title(t);
    }
    let picked = builder.blocking_pick_folder();
    match picked {
        None => Ok(None),
        Some(file_path) => {
            let path = file_path
                .into_path()
                .map_err(|e| format!("无法解析所选目录：{e}"))?;
            access::allow_root(&path)?;
            Ok(Some(path.to_string_lossy().to_string()))
        }
    }
}

/// 打开多文件夹选择框（用于「从文件夹批量添加图片」）；选中的目录登记为可读根目录。
#[tauri::command]
async fn pick_folders(app: AppHandle, title: Option<String>) -> Result<Vec<String>, String> {
    let mut builder = app.dialog().file();
    if let Some(t) = title {
        builder = builder.set_title(t);
    }
    let picked = builder.blocking_pick_folders().unwrap_or_default();
    let mut out = Vec::with_capacity(picked.len());
    for file_path in picked {
        let path = file_path
            .into_path()
            .map_err(|e| format!("无法解析所选目录：{e}"))?;
        access::allow_root(&path)?;
        out.push(path.to_string_lossy().to_string());
    }
    Ok(out)
}

/// 打开图片多选框（仅图片扩展名）；选中的文件登记为可读文件。
/// 标题与过滤器名称由前端按界面语言传入，未传时回退中文默认值。
#[tauri::command]
async fn pick_import_paths(
    app: AppHandle,
    title: Option<String>,
    filter_label: Option<String>,
) -> Result<Vec<String>, String> {
    let filter_label = filter_label.unwrap_or_else(|| "漫画图片".to_string());
    let mut builder = app
        .dialog()
        .file()
        .add_filter(filter_label, &["jpg", "jpeg", "png", "webp", "gif", "bmp"]);
    if let Some(t) = title {
        builder = builder.set_title(t);
    }
    let picked = builder.blocking_pick_files().unwrap_or_default();
    let mut out = Vec::with_capacity(picked.len());
    for file_path in picked {
        let path = file_path
            .into_path()
            .map_err(|e| format!("无法解析所选图片：{e}"))?;
        if path.is_dir() {
            access::allow_root(&path)?;
        } else {
            access::allow_file(&path)?;
        }
        out.push(path.to_string_lossy().to_string());
    }
    Ok(out)
}

/// 打开保存对话框（仅 .cbz）；只返回路径，不登记为可读路径（后端另有输出扩展名校验）。
/// 标题与过滤器名称由前端按界面语言传入，未传时回退中文默认值。
#[tauri::command]
async fn pick_save_path(
    app: AppHandle,
    default_name: String,
    title: Option<String>,
    filter_label: Option<String>,
) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title(title.unwrap_or_else(|| "保存 CBZ".to_string()))
        .set_file_name(default_name)
        .add_filter(
            filter_label.unwrap_or_else(|| "CBZ 漫画包".to_string()),
            &["cbz"],
        )
        .blocking_save_file();
    match picked {
        None => Ok(None),
        Some(file_path) => {
            let path = file_path
                .into_path()
                .map_err(|e| format!("无法解析保存路径：{e}"))?;
            Ok(Some(path.to_string_lossy().to_string()))
        }
    }
}

/// 拖拽路径分类结果：区分目录、可识别的图片文件与 CBZ 漫画包。
/// 前端据此决定走「扫描文件夹」「创建任务」还是「导入 CBZ」。
#[derive(Debug, Serialize)]
struct DropPaths {
    dirs: Vec<String>,
    images: Vec<String>,
    cbz: Vec<String>,
}

/// 拖拽路径分类：供前端决定走「扫描文件夹」「创建任务」还是「导入 CBZ」。
/// 仅接受已由系统拖拽事件登记到会话白名单的路径，不会为未登记路径做磁盘探测。
#[tauri::command]
fn classify_drop_paths(paths: Vec<String>) -> DropPaths {
    let mut dirs = Vec::new();
    let mut images = Vec::new();
    let mut cbz = Vec::new();
    for p in paths {
        let path = PathBuf::from(&p);
        if access::ensure_authorized(&path).is_err() {
            continue;
        }
        if path.is_dir() {
            dirs.push(p);
        } else if path.is_file() && scanner::is_image_file(&path) {
            images.push(p);
        } else if path.is_file() && scanner::is_cbz_file(&path) {
            cbz.push(p);
        }
    }
    DropPaths { dirs, images, cbz }
}

/// 打开 CBZ 漫画包多选框（仅 .cbz）；选中的文件登记为可读文件。
/// 标题与过滤器名称由前端按界面语言传入，未传时回退中文默认值。
#[tauri::command]
async fn pick_cbz_paths(
    app: AppHandle,
    title: Option<String>,
    filter_label: Option<String>,
) -> Result<Vec<String>, String> {
    let filter_label = filter_label.unwrap_or_else(|| "CBZ 漫画包".to_string());
    let mut builder = app.dialog().file().add_filter(filter_label, &["cbz"]);
    if let Some(t) = title {
        builder = builder.set_title(t);
    }
    let picked = builder.blocking_pick_files().unwrap_or_default();
    let mut out = Vec::with_capacity(picked.len());
    for file_path in picked {
        let path = file_path
            .into_path()
            .map_err(|e| format!("无法解析所选 CBZ：{e}"))?;
        access::allow_file(&path)?;
        out.push(path.to_string_lossy().to_string());
    }
    Ok(out)
}

/// 检查所选 CBZ（只读目录与 ComicInfo）：返回每本的页数、子目录分组与回填书名。
/// 只接受已登记的路径；解码与读取放在阻塞线程池执行，避免大包阻塞界面。
#[tauri::command]
async fn inspect_cbz(paths: Vec<String>) -> Result<Vec<cbz::CbzPreview>, String> {
    for p in &paths {
        access::ensure_authorized(Path::new(p))?;
    }
    tauri::async_runtime::spawn_blocking(move || {
        Ok(paths
            .iter()
            .map(|p| cbz::inspect_archive(Path::new(p)))
            .collect())
    })
    .await
    .map_err(|e| format!("CBZ 处理任务执行失败：{e}"))?
}

/// 导入所选 CBZ：逐个解压到应用缓存目录并生成任务；单本失败记录在结果中，不影响其他本。
/// 只接受已登记的路径；解压放阻塞线程池，界面保持忙碌态可响应。
#[tauri::command]
async fn import_cbz(
    app: AppHandle,
    paths: Vec<String>,
) -> Result<Vec<cbz::CbzImportResult>, String> {
    for p in &paths {
        access::ensure_authorized(Path::new(p))?;
    }
    let root = cbz::imports_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        Ok(paths
            .iter()
            .map(|p| cbz::import_one(Path::new(p), &root))
            .collect())
    })
    .await
    .map_err(|e| format!("CBZ 处理任务执行失败：{e}"))?
}

/// 按书名重命名导入时的原 CBZ 文件（只改文件名，不改内容）；重名策略由前端传入。
/// 只接受已登记的原 CBZ 路径；成功后把会话白名单同步到新路径，供后续「覆盖原 CBZ」使用。
#[tauri::command]
async fn rename_cbz_files(
    items: Vec<cbz::RenameCbzItem>,
    on_conflict: Option<cbz::RenameConflictPolicy>,
) -> Result<Vec<cbz::RenameCbzResult>, String> {
    let policy = on_conflict.unwrap_or(cbz::RenameConflictPolicy::Suffix);
    let mut canons = Vec::with_capacity(items.len());
    for item in &items {
        canons.push(access::ensure_authorized(Path::new(&item.path))?);
    }
    let results = tauri::async_runtime::spawn_blocking(move || {
        items
            .iter()
            .map(|item| cbz::rename_source_archive(&item.path, &item.title, policy))
            .collect::<Vec<_>>()
    })
    .await
    .map_err(|e| format!("CBZ 处理任务执行失败：{e}"))?;
    for (canon, r) in canons.iter().zip(results.iter()) {
        if r.renamed {
            if let Some(new_path) = r.new_path.as_deref() {
                access::replace_file(canon, Path::new(new_path))?;
            }
        }
    }
    Ok(results)
}

/// 目录扫描入口：每个第一层子目录 = 一本；根目录散图另作一本。
/// 只接受已由原生对话框或拖拽事件登记的目录；成功后放行该目录的 asset 读取权限。
#[tauri::command]
fn scan_directory(app: AppHandle, path: String) -> Result<Vec<ComicTask>, String> {
    let root = PathBuf::from(&path);
    access::ensure_authorized(&root)?;
    let tasks = scanner::scan_root(&root)?;
    if !tasks.is_empty() {
        app.asset_protocol_scope()
            .allow_directory(&root, true)
            .map_err(|e| format!("授权读取所选目录失败：{e}"))?;
    }
    Ok(tasks)
}

/// 收集选中的图片 / 文件夹（递归）为页列表；只接受已登记路径，并放行它们的 asset 读取权限。
#[tauri::command]
fn collect_pages(app: AppHandle, paths: Vec<String>) -> Result<Vec<PageImage>, String> {
    let bufs: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    for p in &bufs {
        access::ensure_authorized(p)?;
    }
    let pages = scanner::collect_pages(&bufs)?;
    let scope = app.asset_protocol_scope();
    for p in &bufs {
        if p.is_dir() {
            scope
                .allow_directory(p, true)
                .map_err(|e| format!("授权读取所选目录失败：{e}"))?;
        } else {
            scope
                .allow_file(p)
                .map_err(|e| format!("授权读取所选图片失败：{e}"))?;
        }
    }
    Ok(pages)
}

/// 收集所选文件夹（可多选、递归）的图片：各自按相对路径自然排序并给出第一层子目录分组。
/// 只接受已登记路径；成功后放行所选目录的 asset 读取权限。
#[tauri::command]
fn collect_folder_imports(
    app: AppHandle,
    paths: Vec<String>,
) -> Result<Vec<scanner::FolderImport>, String> {
    let roots: Vec<PathBuf> = paths.into_iter().map(PathBuf::from).collect();
    for p in &roots {
        access::ensure_authorized(p)?;
    }
    let imports = scanner::collect_folder_imports(&roots)?;
    let scope = app.asset_protocol_scope();
    for p in &roots {
        if p.is_dir() {
            scope
                .allow_directory(p, true)
                .map_err(|e| format!("授权读取所选目录失败：{e}"))?;
        }
    }
    Ok(imports)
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
/// 仅允许重命名会话白名单内的文件，改名后同步白名单。
#[tauri::command]
fn rename_page(app: AppHandle, path: String, new_stem: String) -> Result<PageImage, String> {
    let src = PathBuf::from(&path);
    let old_canon = access::ensure_authorized(&src)?;
    let renamed = scanner::rename_page(&src, &new_stem)?;
    access::replace_file(&old_canon, Path::new(&renamed.path))?;
    app.asset_protocol_scope()
        .allow_file(&renamed.path)
        .map_err(|e| format!("授权读取重命名后的图片失败：{e}"))?;
    Ok(renamed)
}

/// 按指定字段排序页面（filename / modified / created / size），仅重排列表不改文件。
/// 排序需要读取文件元数据，因此先校验所有页面都在会话白名单内。
#[tauri::command]
fn sort_pages(
    pages: Vec<PageImage>,
    key: String,
    descending: bool,
) -> Result<Vec<PageImage>, String> {
    access::ensure_pages_authorized(&pages)?;
    scanner::sort_pages(pages, &key, descending)
}

/// 校验打包输出路径：必须是 `.cbz` 文件，避免借保存对话框写入任意类型文件。
fn ensure_cbz_output(path: &Path) -> Result<(), String> {
    let ok = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("cbz"))
        .unwrap_or(false);
    if ok {
        Ok(())
    } else {
        Err(format!(
            "输出文件必须以 .cbz 结尾：{}",
            path.to_string_lossy()
        ))
    }
}

/// 打包单本为 CBZ。仅允许打包会话白名单内的页面。
#[tauri::command]
fn pack_cbz(
    task: ComicTask,
    options: PackOptions,
    output_path: String,
) -> Result<PackResult, String> {
    access::ensure_pages_authorized(&task.pages)?;
    let out = PathBuf::from(&output_path);
    ensure_cbz_output(&out)?;
    packer::pack_task(&task, options, &out)
}

/// 批量打包：每本输出为 `输出目录/书名.cbz`；`avoid_existing` 为 true 时避开目录已有同名文件。
/// 仅允许打包会话白名单内的页面。
#[tauri::command]
fn pack_batch(
    tasks: Vec<ComicTask>,
    options: PackOptions,
    output_dir: String,
    avoid_existing: Option<bool>,
) -> Result<Vec<PackResult>, String> {
    for task in &tasks {
        access::ensure_pages_authorized(&task.pages)?;
    }
    packer::pack_batch(
        &tasks,
        options,
        &PathBuf::from(output_dir),
        avoid_existing.unwrap_or(false),
    )
}

/// 获取（必要时生成）列表 / 网格缩略图，返回缓存文件路径。
/// `crop` 为非破坏性裁剪区域（相对比例），传入时返回裁剪后的缩略图；不同区域分别缓存。
/// 解码与缩放放在阻塞线程池执行，避免大图解码阻塞主线程与界面；
/// 仅允许对会话白名单内的图片生成缩略图，防止被当作任意图片读取通道。
#[tauri::command]
async fn get_thumbnail(
    app: AppHandle,
    path: String,
    crop: Option<CropRect>,
) -> Result<String, String> {
    access::ensure_authorized(Path::new(&path))?;
    let dir = thumbnails::cache_dir(&app)?;
    let src = PathBuf::from(path);
    let out = tauri::async_runtime::spawn_blocking(move || {
        let (out, generated) = thumbnails::ensure_thumbnail_in(&dir, &src, crop.as_ref())?;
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

/// 恢复、显示并聚焦主窗口（重复启动或 macOS 点击 Dock 图标时调用）。
fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// 隐藏主窗口到系统托盘（保留内存中的任务）；单击托盘图标或菜单「显示主窗口」可恢复。
#[tauri::command]
fn hide_to_tray(app: AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "主窗口不存在".to_string())?;
    window.hide().map_err(|e| format!("隐藏主窗口失败：{e}"))
}

/// 真正退出应用（跳过关闭询问；由前端在用户确认「退出应用」或托盘菜单退出时调用）。
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// 更新托盘右键菜单文案：前端切换界面语言时调用，让托盘菜单与界面语言保持一致。
#[tauri::command]
fn set_tray_menu(app: AppHandle, show_label: String, quit_label: String) -> Result<(), String> {
    let show = MenuItem::with_id(&app, "tray-show", &show_label, true, None::<&str>)
        .map_err(|e| format!("创建托盘菜单项失败：{e}"))?;
    let quit = MenuItem::with_id(&app, "tray-quit", &quit_label, true, None::<&str>)
        .map_err(|e| format!("创建托盘菜单项失败：{e}"))?;
    let menu = Menu::with_items(&app, &[&show, &quit])
        .map_err(|e| format!("创建托盘菜单失败：{e}"))?;
    let tray = app
        .tray_by_id("main-tray")
        .ok_or_else(|| "托盘图标不存在".to_string())?;
    tray.set_menu(Some(menu))
        .map_err(|e| format!("更新托盘菜单失败：{e}"))
}

/// 托盘菜单「退出」事件：通知前端先保存工作区再真正退出。
const TRAY_QUIT_EVENT: &str = "tray-quit";

/// 创建系统托盘图标：左键单击恢复主窗口，右键菜单提供「显示主窗口 / 退出 KomaBind」。
/// Windows 位于通知区域，macOS 位于菜单栏；主窗口隐藏到托盘后任务仍保留在内存中。
fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "tray-show", "显示主窗口", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "tray-quit", "退出 KomaBind", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .tooltip("KomaBind")
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray-show" => focus_main_window(app),
            "tray-quit" => {
                // 先通知前端落盘工作区快照并退出；前端无响应时稍后兜底退出，避免卡在托盘。
                let _ = app.emit(TRAY_QUIT_EVENT, ());
                let handle = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(800));
                    handle.exit(0);
                });
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                focus_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// 启动安装文件守护线程：运行期间周期检查可执行文件是否仍在磁盘上。
/// 若被强制删除或移走，先通知前端弹出不可关闭的说明弹窗并倒计时退出；
/// 宽限期结束后后端仍兜底调用 `app.exit(0)`，确保进程不会继续“正常运行”。
/// 开发模式下同样启用（连续缺失两次才判定，不会因编译替换文件误退出）。
fn spawn_install_guard(app: AppHandle) {
    let exe = match std::env::current_exe() {
        Ok(p) => p,
        Err(e) => {
            eprintln!("install guard: cannot resolve current executable, watcher disabled: {e}");
            return;
        }
    };
    std::thread::spawn(move || {
        let mut missing_ticks = 0u32;
        loop {
            std::thread::sleep(install_guard::POLL_INTERVAL);
            let present = install_guard::executable_present(&exe);
            if !install_guard::confirm_removed(present, &mut missing_ticks) {
                continue;
            }
            eprintln!(
                "install guard: executable removed or moved ({}), exiting shortly",
                exe.display()
            );
            let _ = app.emit(install_guard::REMOVED_EVENT, ());
            // 给前端留出展示说明并提前退出的时间；无论前端是否响应，宽限期后强制退出。
            std::thread::sleep(install_guard::EXIT_GRACE);
            app.exit(0);
            return;
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // 单实例必须最先注册：正式版再次启动时不再新开进程，而是聚焦已有窗口。
    // 开发模式不启用，避免 `tauri dev` 与已安装的正式版互相拦截。
    let builder = if cfg!(debug_assertions) {
        builder
    } else {
        builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_main_window(app);
        }))
    };

    let app = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            // 拖入窗口的系统路径在 Rust 侧登记进白名单（进入与放下时都登记，
            // 以便拖拽悬停预览也能被 classify_drop_paths 识别）；webview 只能消费该授权。
            if let Some(window) = app.get_webview_window("main") {
                window.on_window_event(|event| {
                    if let WindowEvent::DragDrop(DragDropEvent::Enter { paths, .. })
                    | WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event
                    {
                        for p in paths {
                            let registered = if p.is_dir() {
                                access::allow_root(p)
                            } else {
                                access::allow_file(p)
                            };
                            if let Err(e) = registered {
                                eprintln!("登记拖入路径失败：{e}");
                            }
                        }
                    }
                });
            }

            // 系统托盘：常驻通知区域 / 菜单栏，主窗口隐藏到托盘后可单击恢复、右键退出。
            if let Err(e) = setup_tray(app.handle()) {
                eprintln!("创建系统托盘失败：{e}");
            }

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

            // CBZ 导入解压目录（应用数据目录，持久保留）：确保存在并放行读取，
            // 供缩略图 / 预览 / 打包直接读取解压图片；同时按工作区快照清理不再被引用的孤立目录。
            if let Ok(dir) = cbz::imports_root(&handle) {
                match cbz::prepare_imports_root(&dir) {
                    Ok(()) => {
                        if let Err(e) = access::allow_root(&dir) {
                            eprintln!("failed to authorize cbz imports dir: {e}");
                        }
                        if let Err(e) = app.asset_protocol_scope().allow_directory(&dir, true) {
                            eprintln!("failed to allow asset access for cbz imports dir: {e}");
                        }
                        match workspace::cleanup_startup(&handle) {
                            Ok(0) => {}
                            Ok(n) => eprintln!("cleaned {n} orphan cbz import entries"),
                            Err(e) => eprintln!("failed to clean orphan cbz imports: {e}"),
                        }
                    }
                    Err(e) => eprintln!("failed to prepare cbz imports dir: {e}"),
                }
            }
            // 旧版本把 CBZ 解压副本放在缓存目录且启动即清空，升级后顺手清理遗留占用。
            if let Ok(cache) = handle.path().app_cache_dir() {
                let old = cache.join(cbz::IMPORTS_SUBDIR);
                if old.exists() {
                    let _ = std::fs::remove_dir_all(old);
                }
            }

            // 安装文件守护：程序文件在运行期间被强制删除 / 移走时自动退出。
            spawn_install_guard(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_directory,
            pick_folders,
            pick_import_paths,
            pick_save_path,
            scan_directory,
            collect_pages,
            collect_folder_imports,
            classify_drop_paths,
            pick_cbz_paths,
            inspect_cbz,
            import_cbz,
            rename_cbz_files,
            create_task,
            rename_page,
            sort_pages,
            pack_cbz,
            pack_batch,
            get_thumbnail,
            thumb_cache_stats,
            clear_thumb_cache,
            workspace::load_workspace,
            workspace::save_workspace,
            workspace::clear_workspace,
            workspace::prune_workspace_imports,
            hide_to_tray,
            quit_app,
            set_tray_menu
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|_app_handle, _event| match _event {
        // macOS：点击 Dock 图标（窗口被最小化或隐藏）时恢复并聚焦主窗口。
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => focus_main_window(_app_handle),
        // macOS：用户经系统菜单 / Dock 退出时，同样交给前端弹确认（app.exit 的 code 为 Some，不拦截）。
        #[cfg(target_os = "macos")]
        tauri::RunEvent::ExitRequested {
            code: None,
            ref api,
            ..
        } => {
            if _app_handle.get_webview_window("main").is_some() {
                api.prevent_exit();
                let _ = _app_handle.emit("request-close", ());
            }
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// 拖拽分类：只接受已登记路径；目录归入 dirs，图片文件归入 images，.cbz 归入 cbz；普通文件、未登记路径与不存在的路径都忽略。
    #[test]
    fn classify_drop_paths_separates_dirs_and_images() {
        let dir = std::env::temp_dir().join(format!("koma-classify-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let img = dir.join("001.jpg");
        fs::write(&img, b"x").unwrap();
        let txt = dir.join("note.txt");
        fs::write(&txt, b"x").unwrap();
        let cbz = dir.join("vol1.CBZ");
        fs::write(&cbz, b"x").unwrap();
        let missing = dir.join("missing.png");

        let all = vec![
            dir.to_string_lossy().to_string(),
            img.to_string_lossy().to_string(),
            cbz.to_string_lossy().to_string(),
            txt.to_string_lossy().to_string(),
            missing.to_string_lossy().to_string(),
        ];

        // 未登记（不是用户通过对话框或拖拽交给应用的路径）：一律不分类，也不暴露磁盘信息
        let before = classify_drop_paths(all.clone());
        assert!(before.dirs.is_empty());
        assert!(before.images.is_empty());
        assert!(before.cbz.is_empty());

        // 模拟原生对话框 / 系统拖拽事件登记：目录递归放行其下文件
        access::allow_root(&dir).unwrap();
        let r = classify_drop_paths(all);

        assert_eq!(r.dirs, vec![dir.to_string_lossy().to_string()]);
        assert_eq!(r.images, vec![img.to_string_lossy().to_string()]);
        assert_eq!(r.cbz, vec![cbz.to_string_lossy().to_string()]);

        let _ = fs::remove_dir_all(&dir);
    }
}
