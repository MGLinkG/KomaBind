use crate::models::{ComicTask, PageImage, ReadingDirection};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;

/// 支持的图片扩展名（小写）。
const IMAGE_EXTS: &[&str] = &["jpg", "jpeg", "png", "webp", "gif", "bmp"];

/// 简单、进程内唯一的任务 id 生成器。
static COUNTER: AtomicU64 = AtomicU64::new(0);

pub(crate) fn new_id() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("task-{nanos}-{n}")
}

/// 判断是否为可导入的 CBZ 漫画包：按 `.cbz` 扩展名（不区分大小写）。
pub fn is_cbz_file(path: &Path) -> bool {
    path.extension()
        .and_then(|s| s.to_str())
        .map(|e| e.eq_ignore_ascii_case("cbz"))
        .unwrap_or(false)
}

/// 判断是否为需要打包的图片文件：按扩展名 + 跳过隐藏/系统垃圾文件。
pub fn is_image_file(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
        return false;
    };
    // 跳过隐藏文件（. 开头）与常见系统垃圾。
    if name.starts_with('.') {
        return false;
    }
    if name.eq_ignore_ascii_case("thumbs.db") {
        return false;
    }
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase());
    matches!(ext.as_deref(), Some(e) if IMAGE_EXTS.contains(&e))
}

/// 收集目录下的图片并自然排序。
///
/// - `recursive = true`：递归读入所有子目录中的图片（用于「一本」内部）。
/// - `recursive = false`：只读取该目录第一层（用于根目录散图）。
pub fn collect_images(dir: &Path, recursive: bool) -> Vec<PageImage> {
    let mut pages: Vec<PageImage> = Vec::new();

    if recursive {
        for entry in WalkDir::new(dir)
            .min_depth(1)
            .into_iter()
            .filter_map(Result::ok)
        {
            if entry.file_type().is_file() && is_image_file(entry.path()) {
                pages.push(page_from_path(entry.path()));
            }
        }
    } else if let Ok(read) = fs::read_dir(dir) {
        for entry in read.filter_map(Result::ok) {
            let p = entry.path();
            if p.is_file() && is_image_file(&p) {
                pages.push(page_from_path(&p));
            }
        }
    }

    natural_sort(&mut pages);
    pages
}

fn page_from_path(path: &Path) -> PageImage {
    PageImage {
        path: path.to_string_lossy().to_string(),
        filename: path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default(),
        crop: None,
    }
}

/// 按文件名自然排序（2 在 10 前）。文件名相同再比完整路径，保证稳定。
pub fn natural_sort(pages: &mut [PageImage]) {
    pages.sort_by(|a, b| {
        natord::compare(&a.filename, &b.filename).then_with(|| natord::compare(&a.path, &b.path))
    });
}

/// 目录扫描入口：每个第一层子目录 = 一本漫画；根目录散图另作一本。
pub fn scan_root(root: &Path) -> Result<Vec<ComicTask>, String> {
    if !root.is_dir() {
        return Err(format!("不是目录：{}", root.display()));
    }

    let mut tasks: Vec<ComicTask> = Vec::new();

    // 第一层子目录，各自成为一本。
    let mut subdirs: Vec<PathBuf> = Vec::new();
    for entry in fs::read_dir(root)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
    {
        let p = entry.path();
        if p.is_dir() {
            // 跳过隐藏目录。
            let hidden = p
                .file_name()
                .and_then(|s| s.to_str())
                .map(|s| s.starts_with('.'))
                .unwrap_or(false);
            if !hidden {
                subdirs.push(p);
            }
        }
    }
    subdirs.sort_by(|a, b| {
        natord::compare(
            &a.file_name().unwrap_or_default().to_string_lossy(),
            &b.file_name().unwrap_or_default().to_string_lossy(),
        )
    });

    for dir in subdirs {
        let pages = collect_images(&dir, true);
        if pages.is_empty() {
            continue;
        }
        let title = dir
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "未命名".to_string());
        tasks.push(ComicTask {
            id: new_id(),
            title,
            author: String::new(),
            series: String::new(),
            volume: String::new(),
            reading_direction: ReadingDirection::LeftToRight,
            pages,
            source_dir: Some(dir.to_string_lossy().to_string()),
        });
    }

    // 根目录直接包含的散图，作为额外一本（用根目录名）。
    let loose = collect_images(root, false);
    if !loose.is_empty() {
        let title = root
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "根目录散图".to_string());
        tasks.push(ComicTask {
            id: new_id(),
            title,
            author: String::new(),
            series: String::new(),
            volume: String::new(),
            reading_direction: ReadingDirection::LeftToRight,
            pages: loose,
            source_dir: Some(root.to_string_lossy().to_string()),
        });
    }

    Ok(tasks)
}

/// 一次「从文件夹添加」的收集结果：按相对路径自然排序，同时给出第一层子目录分组。
#[derive(Debug, Clone, Serialize)]
pub struct FolderImport {
    /// 所选文件夹的绝对路径
    pub path: String,
    /// 文件夹显示名
    pub name: String,
    /// 递归收集的全部图片（按相对路径自然排序，同一子文件夹连续）
    pub pages: Vec<PageImage>,
    /// 第一层子目录分组（仅包含有图片的子目录，按首次出现顺序）
    pub groups: Vec<FolderGroup>,
    /// 文件夹根目录直接包含的图片（未分组）
    pub loose: Vec<PageImage>,
}

/// 文件夹导入中的第一层子目录分组（用于「每个子文件夹建一话」）。
#[derive(Debug, Clone, Serialize)]
pub struct FolderGroup {
    pub name: String,
    pub pages: Vec<PageImage>,
}

/// 按相对路径逐级自然比较：同一子目录的图片连续排列（ch2 排在 ch10 前）。
pub(crate) fn compare_relative_paths(a: &Path, b: &Path) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let mut ai = a.components();
    let mut bi = b.components();
    loop {
        match (ai.next(), bi.next()) {
            (Some(x), Some(y)) => {
                let xs = x.as_os_str().to_string_lossy();
                let ys = y.as_os_str().to_string_lossy();
                let ord = natord::compare(&xs, &ys);
                if ord != Ordering::Equal {
                    return ord;
                }
            }
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (None, None) => return Ordering::Equal,
        }
    }
}

/// 递归收集单个文件夹：图片按相对路径自然排序，并按第一层子目录分组。
/// 空文件夹（无可识别图片）返回 None。
fn collect_folder_import(root: &Path) -> Option<FolderImport> {
    let mut entries: Vec<(PathBuf, PageImage)> = Vec::new();
    for entry in WalkDir::new(root)
        .min_depth(1)
        .into_iter()
        .filter_map(Result::ok)
    {
        if entry.file_type().is_file() && is_image_file(entry.path()) {
            let rel = entry
                .path()
                .strip_prefix(root)
                .unwrap_or(entry.path())
                .to_path_buf();
            entries.push((rel, page_from_path(entry.path())));
        }
    }
    entries.sort_by(|a, b| compare_relative_paths(&a.0, &b.0));
    if entries.is_empty() {
        return None;
    }

    let mut pages = Vec::with_capacity(entries.len());
    let mut loose = Vec::new();
    let mut groups: Vec<FolderGroup> = Vec::new();
    let mut group_index: std::collections::HashMap<String, usize> =
        std::collections::HashMap::new();
    for (rel, page) in entries {
        let mut comps = rel
            .components()
            .map(|c| c.as_os_str().to_string_lossy().to_string());
        let first = comps.next().unwrap_or_default();
        if comps.next().is_none() {
            loose.push(page.clone());
        } else {
            let idx = match group_index.get(&first) {
                Some(&idx) => idx,
                None => {
                    groups.push(FolderGroup {
                        name: first.clone(),
                        pages: Vec::new(),
                    });
                    let idx = groups.len() - 1;
                    group_index.insert(first, idx);
                    idx
                }
            };
            groups[idx].pages.push(page.clone());
        }
        pages.push(page);
    }

    let name = root
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| root.to_string_lossy().to_string());
    Some(FolderImport {
        path: root.to_string_lossy().to_string(),
        name,
        pages,
        groups,
        loose,
    })
}

/// 收集所选多个文件夹的图片（按传入顺序，各自按相对路径自然排序）；
/// 跳过没有图片的文件夹，全部为空时返回错误。不做去重（由调用方按已有页判断）。
pub fn collect_folder_imports(roots: &[PathBuf]) -> Result<Vec<FolderImport>, String> {
    if roots.is_empty() {
        return Err("未选择任何图片或文件夹".to_string());
    }
    let mut out = Vec::new();
    for root in roots {
        if !root.is_dir() {
            return Err(format!("不是目录：{}", root.display()));
        }
        if let Some(item) = collect_folder_import(root) {
            out.push(item);
        }
    }
    if out.is_empty() {
        return Err("所选文件夹里没有可打包的图片".to_string());
    }
    Ok(out)
}

/// 收集选中的图片 / 文件夹为页面列表：文件夹递归读取，仅保留图片并自然排序。
/// 用于「向当前任务追加图片」，不做去重（去重由调用方按已有页判断）。
pub fn collect_pages(paths: &[PathBuf]) -> Result<Vec<PageImage>, String> {
    if paths.is_empty() {
        return Err("未选择任何图片或文件夹".to_string());
    }

    let mut pages: Vec<PageImage> = Vec::new();
    for p in paths {
        if p.is_dir() {
            pages.extend(collect_images(p, true));
        } else if p.is_file() && is_image_file(p) {
            pages.push(page_from_path(p));
        }
    }

    if pages.is_empty() {
        return Err("所选内容里没有可打包的图片".to_string());
    }

    natural_sort(&mut pages);
    Ok(pages)
}

/// 支持的排序字段（「原始顺序」由前端按 origIndex 处理）。
const SORT_KEYS: &[&str] = &["filename", "modified", "created", "size"];

fn system_time_ms(t: Option<SystemTime>) -> u64 {
    t.and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// 按指定字段排序页面（仅重排列表，不改磁盘文件）；主键相同按文件名自然排序保证稳定。
/// - `key`: filename / modified / created / size
pub fn sort_pages(
    pages: Vec<PageImage>,
    key: &str,
    descending: bool,
) -> Result<Vec<PageImage>, String> {
    if !SORT_KEYS.contains(&key) {
        return Err(format!("不支持的排序方式：{key}"));
    }

    // (页面, 修改时间ms, 创建时间ms（不可用时回退修改时间）, 大小字节)
    let mut entries: Vec<(PageImage, u64, u64, u64)> = pages
        .into_iter()
        .map(|p| {
            let meta = fs::metadata(&p.path).ok();
            let size = meta.as_ref().map(|m| m.len()).unwrap_or(0);
            let modified = system_time_ms(meta.as_ref().and_then(|m| m.modified().ok()));
            let created = meta
                .as_ref()
                .and_then(|m| m.created().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(modified);
            (p, modified, created, size)
        })
        .collect();

    entries.sort_by(|a, b| {
        let primary = match key {
            "filename" => natord::compare(&a.0.filename, &b.0.filename),
            "modified" => a.1.cmp(&b.1),
            "created" => a.2.cmp(&b.2),
            "size" => a.3.cmp(&b.3),
            _ => std::cmp::Ordering::Equal,
        };
        let primary = if descending {
            primary.reverse()
        } else {
            primary
        };
        primary
            .then_with(|| natord::compare(&a.0.filename, &b.0.filename))
            .then_with(|| natord::compare(&a.0.path, &b.0.path))
    });

    Ok(entries.into_iter().map(|e| e.0).collect())
}

/// 重命名单页图片文件：只改文件名主体，保留原扩展名；不覆盖已存在的其他文件。
pub fn rename_page(path: &Path, new_stem: &str) -> Result<PageImage, String> {
    if !path.is_file() {
        return Err(format!("文件不存在：{}", path.display()));
    }

    let stem = new_stem.trim();
    if stem.is_empty() {
        return Err("文件名不能为空".to_string());
    }
    if stem == "." || stem == ".." {
        return Err("文件名不合法".to_string());
    }
    if stem.chars().any(|c| {
        c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
    }) {
        return Err("文件名包含非法字符（/ \\ : * ? \" < > |）".to_string());
    }
    if stem.ends_with(' ') || stem.ends_with('.') {
        return Err("文件名不能以空格或点结尾".to_string());
    }

    let old_filename = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_string();
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default();
    let new_filename = if ext.is_empty() {
        stem.to_string()
    } else {
        format!("{stem}.{ext}")
    };

    if new_filename == old_filename {
        return Ok(page_from_path(path));
    }

    // Windows 保留设备名（CON / NUL / COM1 等）会创建失败或指向系统设备，直接拒绝。
    if crate::packer::is_windows_reserved(&new_filename) {
        return Err(format!(
            "文件名是系统保留名（如 CON、NUL），请更换：{new_filename}"
        ));
    }

    let parent = path
        .parent()
        .ok_or_else(|| "无法获取文件所在目录".to_string())?;
    let new_path = parent.join(&new_filename);
    if new_path.exists() {
        // 允许仅大小写变化的重命名（macOS/Windows 大小写不敏感文件系统）
        let same_file = match (fs::canonicalize(&new_path), fs::canonicalize(path)) {
            (Ok(a), Ok(b)) => a == b,
            _ => false,
        };
        if !same_file {
            return Err(format!("同名文件已存在：{new_filename}"));
        }
    }

    fs::rename(path, &new_path).map_err(|e| format!("重命名失败：{e}"))?;
    Ok(page_from_path(&new_path))
}

/// 手动建任务入口：把选中的图片文件 / 文件夹合并成一个任务。
pub fn create_task(
    title: &str,
    pages: Vec<PageImage>,
    source_dir: Option<String>,
) -> Result<ComicTask, String> {
    if pages.is_empty() {
        return Err("没有可打包的图片".to_string());
    }
    let title = title.trim();
    Ok(ComicTask {
        id: new_id(),
        title: if title.is_empty() {
            "未命名".to_string()
        } else {
            title.to_string()
        },
        author: String::new(),
        series: String::new(),
        volume: String::new(),
        reading_direction: ReadingDirection::LeftToRight,
        pages,
        source_dir,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_filter() {
        assert!(is_image_file(Path::new("a.jpg")));
        assert!(is_image_file(Path::new("b.PNG")));
        assert!(is_image_file(Path::new("c.webp")));
        assert!(!is_image_file(Path::new("d.txt")));
        assert!(!is_image_file(Path::new(".hidden.jpg")));
        assert!(!is_image_file(Path::new("Thumbs.db")));
        assert!(!is_image_file(Path::new("noext")));
    }

    #[test]
    fn natural_order() {
        let mut pages = vec![
            PageImage {
                path: "10".into(),
                filename: "10.jpg".into(),
                crop: None,
            },
            PageImage {
                path: "2".into(),
                filename: "2.jpg".into(),
                crop: None,
            },
            PageImage {
                path: "1".into(),
                filename: "1.jpg".into(),
                crop: None,
            },
        ];
        natural_sort(&mut pages);
        let names: Vec<_> = pages.iter().map(|p| p.filename.clone()).collect();
        assert_eq!(names, vec!["1.jpg", "2.jpg", "10.jpg"]);
    }

    #[test]
    fn collect_pages_filters_and_sorts() {
        let base = std::env::temp_dir().join(format!("komabind-collect-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("sub")).unwrap();
        fs::write(base.join("page2.jpg"), b"x").unwrap();
        fs::write(base.join("page10.jpg"), b"x").unwrap();
        fs::write(base.join("note.txt"), b"x").unwrap();
        fs::write(base.join("sub/page1.png"), b"x").unwrap();

        // 同时传图片文件和文件夹（目录递归），过滤非图片，自然排序。
        let pages = collect_pages(&[
            base.join("page2.jpg"),
            base.join("sub"),
            base.join("note.txt"),
        ])
        .unwrap();
        let names: Vec<_> = pages.iter().map(|p| p.filename.clone()).collect();
        assert_eq!(names, vec!["page1.png", "page2.jpg"]);

        // 同时传 page10 应排到 page2 后面
        let pages = collect_pages(&[base.join("page10.jpg"), base.join("page2.jpg")]).unwrap();
        let names: Vec<_> = pages.iter().map(|p| p.filename.clone()).collect();
        assert_eq!(names, vec!["page2.jpg", "page10.jpg"]);

        // 无图片时返回错误
        assert!(collect_pages(&[base.join("note.txt")]).is_err());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn collect_folder_imports_orders_by_relative_path_and_groups() {
        let base =
            std::env::temp_dir().join(format!("komabind-folder-import-{}", std::process::id()));
        let other = std::env::temp_dir().join(format!(
            "komabind-folder-import-other-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&other);
        fs::create_dir_all(base.join("vol2").join("nested")).unwrap();
        fs::create_dir_all(base.join("vol10")).unwrap();
        fs::create_dir_all(base.join("empty")).unwrap();
        fs::create_dir_all(&other).unwrap();
        fs::write(base.join("cover.jpg"), b"x").unwrap();
        fs::write(base.join("vol2/page1.png"), b"x").unwrap();
        fs::write(base.join("vol2/page2.jpg"), b"x").unwrap();
        fs::write(base.join("vol2/nested/page3.webp"), b"x").unwrap();
        fs::write(base.join("vol2/note.txt"), b"x").unwrap();
        fs::write(base.join("vol10/page1.jpg"), b"x").unwrap();
        fs::write(other.join("extra.jpg"), b"x").unwrap();

        let imports = collect_folder_imports(&[base.clone()]).unwrap();
        assert_eq!(imports.len(), 1);
        let item = &imports[0];
        let names: Vec<_> = item.pages.iter().map(|p| p.filename.clone()).collect();
        // 相对路径自然排序：cover.jpg 在前，vol2（含嵌套子目录）连续排在 vol10 前
        assert_eq!(
            names,
            vec![
                "cover.jpg",
                "page3.webp",
                "page1.png",
                "page2.jpg",
                "page1.jpg"
            ]
        );
        assert_eq!(
            item.loose
                .iter()
                .map(|p| p.filename.clone())
                .collect::<Vec<_>>(),
            vec!["cover.jpg"]
        );
        // 第一层子目录分组只包含有图片的目录（empty 被忽略）
        assert_eq!(
            item.groups
                .iter()
                .map(|g| g.name.clone())
                .collect::<Vec<_>>(),
            vec!["vol2", "vol10"]
        );
        assert_eq!(item.groups[0].pages.len(), 3);
        assert_eq!(item.groups[1].pages.len(), 1);

        // 多文件夹按传入顺序保留，各自内部有序
        let imports = collect_folder_imports(&[other.clone(), base.clone()]).unwrap();
        assert_eq!(imports.len(), 2);
        assert_eq!(imports[0].path, other.to_string_lossy());
        assert_eq!(imports[0].pages.len(), 1);
        assert_eq!(imports[1].path, base.to_string_lossy());

        // 空文件夹 / 非目录返回错误
        assert!(collect_folder_imports(&[base.join("empty")]).is_err());
        assert!(collect_folder_imports(&[base.join("cover.jpg")]).is_err());
        assert!(collect_folder_imports(&[]).is_err());

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&other);
    }

    #[test]
    fn rename_page_keeps_ext_and_validates() {
        let base = std::env::temp_dir().join(format!("komabind-rename-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        let p = base.join("001.jpg");
        fs::write(&p, b"x").unwrap();
        fs::write(base.join("exists.jpg"), b"x").unwrap();

        // 正常改名：保留扩展名，磁盘文件随之变化
        let renamed = rename_page(&p, " cover ").unwrap();
        assert_eq!(renamed.filename, "cover.jpg");
        assert!(base.join("cover.jpg").exists());
        assert!(!p.exists());

        // 改为同名（同主体）视为无变化
        let same = rename_page(&base.join("cover.jpg"), "cover").unwrap();
        assert_eq!(same.filename, "cover.jpg");

        // 与已有文件重名应拒绝且不改动原文件
        let err = rename_page(&base.join("cover.jpg"), "exists").unwrap_err();
        assert!(err.contains("同名文件已存在"));
        assert!(base.join("cover.jpg").exists());

        // 非法字符 / 空名 / 结尾点号 / Windows 保留设备名应拒绝
        assert!(rename_page(&base.join("cover.jpg"), "a/b").is_err());
        assert!(rename_page(&base.join("cover.jpg"), "bad:name").is_err());
        assert!(rename_page(&base.join("cover.jpg"), "   ").is_err());
        assert!(rename_page(&base.join("cover.jpg"), "tail.").is_err());
        assert!(rename_page(&base.join("cover.jpg"), "CON").is_err());
        assert!(base.join("cover.jpg").exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn sort_pages_by_size_and_name() {
        let base = std::env::temp_dir().join(format!("komabind-sort-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        fs::write(base.join("page10.jpg"), vec![0u8; 30]).unwrap();
        fs::write(base.join("page2.jpg"), vec![0u8; 10]).unwrap();
        fs::write(base.join("page1.jpg"), vec![0u8; 20]).unwrap();

        let pages: Vec<PageImage> = ["page10.jpg", "page1.jpg", "page2.jpg"]
            .iter()
            .map(|n| page_from_path(&base.join(n)))
            .collect();
        let names = |res: Result<Vec<PageImage>, String>| -> Vec<String> {
            res.unwrap().into_iter().map(|p| p.filename).collect()
        };

        // 文件名自然排序 正序/倒序
        assert_eq!(
            names(sort_pages(pages.clone(), "filename", false)),
            vec!["page1.jpg", "page2.jpg", "page10.jpg"]
        );
        assert_eq!(
            names(sort_pages(pages.clone(), "filename", true)),
            vec!["page10.jpg", "page2.jpg", "page1.jpg"]
        );
        // 文件大小 正序/倒序
        assert_eq!(
            names(sort_pages(pages.clone(), "size", false)),
            vec!["page2.jpg", "page1.jpg", "page10.jpg"]
        );
        assert_eq!(
            names(sort_pages(pages.clone(), "size", true)),
            vec!["page10.jpg", "page1.jpg", "page2.jpg"]
        );
        // 时间字段可用（不校验具体顺序）
        assert_eq!(
            sort_pages(pages.clone(), "modified", true).unwrap().len(),
            3
        );
        assert_eq!(
            sort_pages(pages.clone(), "created", false).unwrap().len(),
            3
        );
        // 不支持的字段拒绝
        assert!(sort_pages(pages, "unknown", false).is_err());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn create_task_uses_title_and_pages() {
        let pages = vec![PageImage {
            path: "a.jpg".into(),
            filename: "a.jpg".into(),
            crop: None,
        }];

        // 使用指定任务名并保留页面
        let task = create_task("  我的漫画  ", pages.clone(), Some("/tmp/book".into())).unwrap();
        assert_eq!(task.title, "我的漫画");
        assert_eq!(task.pages.len(), 1);
        assert_eq!(task.source_dir.as_deref(), Some("/tmp/book"));
        assert!(task.id.starts_with("task-"));

        // 空任务名回退为「未命名」
        assert_eq!(
            create_task("   ", pages.clone(), None).unwrap().title,
            "未命名"
        );

        // 无页面拒绝创建
        assert!(create_task("x", vec![], None).is_err());
    }
}
