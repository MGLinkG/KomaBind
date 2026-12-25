//! 工作区快照：把任务列表（标题 / 元数据 / 页序 / 裁剪 / 分话 / 原 CBZ 来源）、
//! 当前选中任务与打包选项保存到应用数据目录，应用于退出、崩溃或更新重启后恢复。
//!
//! 设计要点：
//! - 快照只记录页面路径与编辑状态，不复制用户目录中的原图；
//! - 采用「临时文件 → 备份旧文件 → 原子替换」写入，损坏时回退上一版备份；
//! - 恢复时逐页校验文件是否存在，缺失页剔除、整本失效任务跳过并统计数量；
//! - 恢复的页面与原 CBZ 重新登记会话访问白名单与 asset 读取权限（白名单仅存内存，不持久化）；
//! - 从 CBZ 解压的页面存放在应用数据目录，由启动孤立清理按快照引用关系回收。

use crate::access;
use crate::cbz;
use crate::models::{CropRect, PackOptions, ReadingDirection};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use tauri::{AppHandle, Manager};

/// 当前快照格式版本；版本不匹配的快照视为不可读，避免旧版本误解析新格式。
pub const WORKSPACE_VERSION: u32 = 1;
const SNAPSHOT_FILE: &str = "workspace.json";
const SNAPSHOT_BAK: &str = "workspace.json.bak";
const SNAPSHOT_TMP: &str = "workspace.json.tmp";

/// 快照写入互斥锁：前端防抖保存与退出前强制保存可能并发，串行化避免临时文件竞争。
static SAVE_LOCK: LazyLock<Mutex<()>> = LazyLock::new(|| Mutex::new(()));

/// 分话（仅保存归属页面的路径集合；默认名标记与序号前缀开关一并保留）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceChapter {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub paths: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auto_name: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub numbered: Option<bool>,
}

/// 页面（非破坏性裁剪区域与原始序号一并保存）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspacePage {
    pub path: String,
    #[serde(default)]
    pub filename: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub crop: Option<CropRect>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub orig_index: Option<usize>,
}

/// 任务（与前端 ComicTask 字段一致，含仅前端持有的分话与来源 CBZ）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceTask {
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub series: String,
    #[serde(default)]
    pub volume: String,
    #[serde(default)]
    pub reading_direction: ReadingDirection,
    #[serde(default)]
    pub pages: Vec<WorkspacePage>,
    #[serde(default)]
    pub source_dir: Option<String>,
    #[serde(default)]
    pub chapters: Vec<WorkspaceChapter>,
    #[serde(default)]
    pub source_cbz: Option<String>,
}

/// 完整工作区快照。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSnapshot {
    #[serde(default)]
    pub version: u32,
    #[serde(default)]
    pub saved_at: u64,
    #[serde(default)]
    pub tasks: Vec<WorkspaceTask>,
    #[serde(default)]
    pub active_id: Option<String>,
    #[serde(default)]
    pub options: PackOptions,
}

/// 启动恢复结果：清理后的快照（不存在或不可读时为 None）与缺失统计。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceLoad {
    pub snapshot: Option<WorkspaceSnapshot>,
    /// 因文件不存在或无法授权而被剔除的页面数
    pub missing_pages: usize,
    /// 因页面全部缺失而被跳过的任务数
    pub dropped_tasks: usize,
}

/// 应用数据目录（存放工作区快照与 CBZ 持久化解压页）。
pub fn app_data_root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("获取应用数据目录失败：{e}"))
}

/// 快照所在目录。
fn workspace_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app_data_root(app)
}

/// 原子写入快照：先写临时文件并落盘，再把旧主文件改名为备份，最后替换主文件。
pub fn write_snapshot_in(dir: &Path, snapshot: &WorkspaceSnapshot) -> Result<(), String> {
    let _guard = SAVE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    fs::create_dir_all(dir).map_err(|e| format!("保存任务快照失败：{e}"))?;
    let bytes = serde_json::to_vec(snapshot).map_err(|e| format!("保存任务快照失败：{e}"))?;
    let tmp = dir.join(SNAPSHOT_TMP);
    let main = dir.join(SNAPSHOT_FILE);
    let bak = dir.join(SNAPSHOT_BAK);
    {
        let mut file = File::create(&tmp).map_err(|e| format!("保存任务快照失败：{e}"))?;
        file.write_all(&bytes)
            .map_err(|e| format!("保存任务快照失败：{e}"))?;
        let _ = file.sync_all();
    }
    if main.exists() {
        let _ = fs::remove_file(&bak);
        if let Err(e) = fs::rename(&main, &bak) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("保存任务快照失败：{e}"));
        }
    }
    if let Err(e) = fs::rename(&tmp, &main) {
        // 替换失败时尽量还原上一版，避免留下无法恢复的状态
        if bak.exists() {
            let _ = fs::rename(&bak, &main);
        }
        let _ = fs::remove_file(&tmp);
        return Err(format!("保存任务快照失败：{e}"));
    }
    Ok(())
}

/// 清除快照文件（主文件、备份与临时文件）；不存在视为成功。
pub fn clear_snapshot_in(dir: &Path) -> Result<(), String> {
    let _guard = SAVE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    for name in [SNAPSHOT_FILE, SNAPSHOT_BAK, SNAPSHOT_TMP] {
        match fs::remove_file(dir.join(name)) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => return Err(format!("清除任务快照失败：{e}")),
        }
    }
    Ok(())
}

/// 读取快照：主文件不可解析或版本不匹配时回退上一版备份；都不可用返回 None。
pub fn read_snapshot_in(dir: &Path) -> Option<WorkspaceSnapshot> {
    for name in [SNAPSHOT_FILE, SNAPSHOT_BAK] {
        let Ok(bytes) = fs::read(dir.join(name)) else {
            continue;
        };
        let Ok(snapshot) = serde_json::from_slice::<WorkspaceSnapshot>(&bytes) else {
            continue;
        };
        if snapshot.version != WORKSPACE_VERSION {
            continue;
        }
        return Some(snapshot);
    }
    None
}

/// 启动清理：按快照引用关系回收 CBZ 持久化解压目录中的孤立目录。
/// 快照不存在或不可读时保留路径集合为空，所有旧解压目录都会被清理。
pub fn cleanup_startup(app: &AppHandle) -> Result<usize, String> {
    let root = cbz::imports_root(app)?;
    let keep: Vec<String> = read_snapshot_in(&workspace_dir(app)?)
        .map(|s| {
            s.tasks
                .into_iter()
                .flat_map(|t| t.pages.into_iter().map(|p| p.path))
                .collect()
        })
        .unwrap_or_default();
    cbz::prune_imports_orphans(&root, &keep, None)
}

/// 过滤后的恢复计划：纯函数，便于单测缺失页与分话清理规则。
/// `keep_path` 返回该路径是否仍可用（文件存在且已登记访问权限）。
fn filter_tasks(
    tasks: Vec<WorkspaceTask>,
    mut keep_path: impl FnMut(&str) -> bool,
) -> (Vec<WorkspaceTask>, usize, usize) {
    let mut out = Vec::new();
    let mut missing_pages = 0usize;
    let mut dropped_tasks = 0usize;
    for task in tasks {
        let mut alive: HashSet<String> = HashSet::new();
        let mut pages = Vec::with_capacity(task.pages.len());
        for mut page in task.pages {
            if page.path.is_empty() || !keep_path(&page.path) {
                missing_pages += 1;
                continue;
            }
            // 损坏快照中的重复路径只保留第一页，避免列表 key 冲突与重复导出
            if !alive.insert(page.path.clone()) {
                continue;
            }
            if page.filename.is_empty() {
                page.filename = Path::new(&page.path)
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default();
            }
            pages.push(page);
        }
        let mut chapters = Vec::with_capacity(task.chapters.len());
        for mut chapter in task.chapters {
            let had_paths = !chapter.paths.is_empty();
            chapter.paths.retain(|p| alive.contains(p));
            // 原本有页但页面全部缺失的话随页面一起清理；原本就是空话的保留
            if had_paths && chapter.paths.is_empty() {
                continue;
            }
            chapters.push(chapter);
        }
        if pages.is_empty() {
            dropped_tasks += 1;
            continue;
        }
        out.push(WorkspaceTask {
            pages,
            chapters,
            ..task
        });
    }
    (out, missing_pages, dropped_tasks)
}

/// 恢复快照：校验文件、剔除缺失页、重新登记访问白名单与 asset 读取权限。
fn restore_snapshot(app: &AppHandle, snapshot: WorkspaceSnapshot) -> WorkspaceLoad {
    let scope = app.asset_protocol_scope();
    let (mut tasks, missing_pages, dropped_tasks) = filter_tasks(snapshot.tasks, |path| {
        let p = Path::new(path);
        if !p.is_file() {
            return false;
        }
        // 登记会话白名单：恢复的任务可继续缩略图、预览、重命名、裁剪与打包
        let Ok(canon) = access::allow_file(p) else {
            return false;
        };
        // asset 协议权限用于全屏预览直接读取原图
        scope.allow_file(&canon).is_ok()
    });
    // 来源 CBZ 若仍存在则重新授权，供「覆盖原 CBZ」使用；不存在仅清除来源字段
    for task in &mut tasks {
        task.source_cbz = task.source_cbz.take().and_then(|raw| {
            let p = Path::new(&raw);
            if p.is_file() && access::allow_file(p).is_ok() {
                Some(raw)
            } else {
                None
            }
        });
    }
    let active_id = snapshot
        .active_id
        .filter(|id| tasks.iter().any(|t| &t.id == id))
        .or_else(|| tasks.first().map(|t| t.id.clone()));
    WorkspaceLoad {
        snapshot: Some(WorkspaceSnapshot {
            version: WORKSPACE_VERSION,
            saved_at: snapshot.saved_at,
            tasks,
            active_id,
            options: snapshot.options,
        }),
        missing_pages,
        dropped_tasks,
    }
}

/// 读取并恢复快照（命令实现，文件 IO 与权限登记均在阻塞线程池执行）。
fn load_and_restore(app: &AppHandle) -> Result<WorkspaceLoad, String> {
    let Some(snapshot) = read_snapshot_in(&workspace_dir(app)?) else {
        return Ok(WorkspaceLoad {
            snapshot: None,
            missing_pages: 0,
            dropped_tasks: 0,
        });
    };
    Ok(restore_snapshot(app, snapshot))
}

/// 读取上次保存的工作区并恢复；缺失页 / 失效任务计入统计返回前端提示。
#[tauri::command]
pub async fn load_workspace(app: AppHandle) -> Result<WorkspaceLoad, String> {
    tauri::async_runtime::spawn_blocking(move || load_and_restore(&app))
        .await
        .map_err(|e| format!("读取任务快照失败：{e}"))?
}

/// 保存工作区快照（覆盖旧的上一版备份；版本字段由后端统一写入）。
#[tauri::command]
pub async fn save_workspace(
    app: AppHandle,
    mut snapshot: WorkspaceSnapshot,
) -> Result<(), String> {
    let dir = workspace_dir(&app)?;
    snapshot.version = WORKSPACE_VERSION;
    tauri::async_runtime::spawn_blocking(move || write_snapshot_in(&dir, &snapshot))
        .await
        .map_err(|e| format!("保存任务快照失败：{e}"))?
}

/// 清除工作区快照（不删除当前任务引用的磁盘文件）。
#[tauri::command]
pub async fn clear_workspace(app: AppHandle) -> Result<(), String> {
    let dir = workspace_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || clear_snapshot_in(&dir))
        .await
        .map_err(|e| format!("清除任务快照失败：{e}"))?
}

/// 清理 CBZ 持久化解压目录中不再被任何保留路径引用的子目录（如回收站彻底删除后）。
/// 传入 `removable_paths` 时仅允许删除这些路径所在的目录，避免误删并发导入的新目录。
#[tauri::command]
pub async fn prune_workspace_imports(
    app: AppHandle,
    keep_paths: Vec<String>,
    removable_paths: Option<Vec<String>>,
) -> Result<usize, String> {
    let root = cbz::imports_root(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        cbz::prune_imports_orphans(&root, &keep_paths, removable_paths.as_deref())
    })
    .await
    .map_err(|e| format!("CBZ 处理任务执行失败：{e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn tmpdir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "koma-workspace-{tag}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn page(path: &str) -> WorkspacePage {
        let filename = Path::new(path)
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();
        WorkspacePage {
            path: path.to_string(),
            filename,
            crop: Some(CropRect {
                x: 0.1,
                y: 0.2,
                width: 0.5,
                height: 0.6,
            }),
            orig_index: Some(0),
        }
    }

    fn snapshot(tag: &str) -> WorkspaceSnapshot {
        WorkspaceSnapshot {
            version: WORKSPACE_VERSION,
            saved_at: 123,
            tasks: vec![WorkspaceTask {
                id: format!("task-{tag}"),
                title: "书一".into(),
                author: "作者".into(),
                series: "系列".into(),
                volume: "1".into(),
                reading_direction: ReadingDirection::RightToLeft,
                pages: vec![page("/tmp/a/001.jpg"), page("/tmp/a/002.jpg")],
                source_dir: Some("/tmp/a".into()),
                chapters: vec![WorkspaceChapter {
                    id: "ch-1".into(),
                    name: "第一话".into(),
                    paths: vec!["/tmp/a/001.jpg".into(), "/tmp/a/002.jpg".into()],
                    auto_name: Some(true),
                    numbered: Some(true),
                }],
                source_cbz: Some("/tmp/a.cbz".into()),
            }],
            active_id: Some(format!("task-{tag}")),
            options: PackOptions {
                pad_zeroes: false,
                write_comicinfo: true,
            },
        }
    }

    #[test]
    fn write_read_roundtrip_and_keeps_backup() {
        let dir = tmpdir("roundtrip");
        let first = snapshot("1");
        write_snapshot_in(&dir, &first).unwrap();
        assert_eq!(read_snapshot_in(&dir), Some(first.clone()));

        let mut second = snapshot("2");
        second.active_id = None;
        write_snapshot_in(&dir, &second).unwrap();
        assert_eq!(read_snapshot_in(&dir), Some(second.clone()));

        // 主文件损坏时回退到上一版备份（第一版）
        fs::write(dir.join(SNAPSHOT_FILE), b"{broken").unwrap();
        assert_eq!(read_snapshot_in(&dir), Some(first));

        // 版本不匹配的主文件视为不可读，回退上一版备份
        write_snapshot_in(&dir, &second).unwrap();
        let mut future = second.clone();
        future.version = 99;
        write_snapshot_in(&dir, &future).unwrap();
        assert_eq!(read_snapshot_in(&dir), Some(second));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn clear_removes_main_backup_and_tmp() {
        let dir = tmpdir("clear");
        write_snapshot_in(&dir, &snapshot("1")).unwrap();
        write_snapshot_in(&dir, &snapshot("2")).unwrap();
        fs::write(dir.join(SNAPSHOT_TMP), b"tmp").unwrap();
        clear_snapshot_in(&dir).unwrap();
        assert!(read_snapshot_in(&dir).is_none());
        assert!(!dir.join(SNAPSHOT_FILE).exists());
        assert!(!dir.join(SNAPSHOT_BAK).exists());
        assert!(!dir.join(SNAPSHOT_TMP).exists());
        // 重复清除安全
        clear_snapshot_in(&dir).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_pages_and_chapters_are_filtered_and_counted() {
        let keep = std::collections::HashSet::from(["/tmp/a/002.jpg".to_string()]);
        let snap = snapshot("f");
        let (tasks, missing, dropped) =
            filter_tasks(snap.tasks.clone(), |p| keep.contains(p));
        assert_eq!(missing, 1);
        assert_eq!(dropped, 0);
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].pages.len(), 1);
        assert_eq!(tasks[0].pages[0].path, "/tmp/a/002.jpg");
        assert_eq!(tasks[0].chapters.len(), 1);
        assert_eq!(tasks[0].chapters[0].paths, vec!["/tmp/a/002.jpg".to_string()]);

        // 空话原本就是空话时保留；有页但页面全部缺失时随任务一起移除
        let mut empty_ch = snap.clone();
        empty_ch.tasks[0].chapters.push(WorkspaceChapter {
            id: "ch-empty".into(),
            name: "空话".into(),
            paths: vec![],
            auto_name: None,
            numbered: None,
        });
        let (tasks, _, _) = filter_tasks(empty_ch.tasks.clone(), |p| keep.contains(p));
        assert_eq!(tasks[0].chapters.len(), 2);
        let (tasks, _, _) = filter_tasks(empty_ch.tasks, |_| false);
        assert!(tasks.is_empty());
    }

    #[test]
    fn fully_missing_task_is_dropped_and_duplicate_paths_are_deduped() {
        let mut snap = snapshot("d");
        snap.tasks[0].pages.push(page("/tmp/a/001.jpg"));
        let (tasks, missing, dropped) =
            filter_tasks(snap.tasks.clone(), |p| p == "/tmp/a/001.jpg");
        assert_eq!(missing, 1); // 002 缺失
        assert_eq!(dropped, 0);
        assert_eq!(tasks[0].pages.len(), 1); // 重复 001 只保留一页
        let (tasks, missing, dropped) = filter_tasks(snap.tasks, |_| false);
        assert_eq!(missing, 3);
        assert_eq!(dropped, 1);
        assert!(tasks.is_empty());
    }

    #[test]
    fn empty_filename_falls_back_to_path_basename_and_empty_source_cbz_passes_filter() {
        let mut p = page("/tmp/a/003.png");
        p.filename.clear();
        let task = WorkspaceTask {
            id: "t".into(),
            title: "T".into(),
            author: String::new(),
            series: String::new(),
            volume: String::new(),
            reading_direction: ReadingDirection::LeftToRight,
            pages: vec![p],
            source_dir: None,
            chapters: vec![],
            source_cbz: None,
        };
        let (tasks, missing, dropped) = filter_tasks(vec![task], |_| true);
        assert_eq!((missing, dropped), (0, 0));
        assert_eq!(tasks[0].pages[0].filename, "003.png");
    }

    #[test]
    fn cleanup_startup_prunes_import_dirs_without_snapshot() {
        let dir = tmpdir("cleanup");
        let root = dir.join("imports");
        fs::create_dir_all(root.join("orphan")).unwrap();
        assert_eq!(cbz::prune_imports_orphans(&root, &[], None).unwrap(), 1);
        assert!(!root.join("orphan").exists());
        let _ = fs::remove_dir_all(&dir);
    }
}
