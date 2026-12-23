//! 会话级路径授权白名单。
//!
//! Tauri 自定义命令只接受前端传入的路径，但前端一旦被注入或误用，
//! 后端若无校验就会变成任意文件读取 / 改名 / 写入的通道。这里维护一份
//! 仅由「用户主动选择或拖入」的目录与文件组成的白名单：
//! - `scan_directory` / `collect_pages` 把用户选中的目录或文件登记进来；
//! - `get_thumbnail` / `rename_page` / `sort_pages` / `pack_*` 在访问前校验；
//! - 所有路径先 `canonicalize`，因此 `..` 穿越与指向目录外的符号链接都会被拒绝。
//!
//! 白名单只存在于当前进程内存：应用退出即失效，不做任何持久化。

use crate::models::PageImage;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};

#[derive(Default)]
struct Allowed {
    /// 用户明确选择的目录（递归允许其下所有文件）。
    roots: Vec<PathBuf>,
    /// 用户明确选择的单个文件。
    files: Vec<PathBuf>,
}

static ALLOWED: LazyLock<Mutex<Allowed>> = LazyLock::new(|| Mutex::new(Allowed::default()));

fn canonical(path: &Path) -> Result<PathBuf, String> {
    std::fs::canonicalize(path).map_err(|e| format!("无法解析路径 {}：{e}", path.display()))
}

fn lock() -> std::sync::MutexGuard<'static, Allowed> {
    // 授权表只是路径列表，即使持锁线程 panic 也不会处于不一致状态，忽略毒化继续使用。
    ALLOWED.lock().unwrap_or_else(|e| e.into_inner())
}

fn is_under_roots(guard: &Allowed, canon: &Path) -> bool {
    guard.roots.iter().any(|root| canon.starts_with(root))
}

/// 登记一个用户选中的目录（递归允许其下文件），返回规范化后的路径。
pub fn allow_root(path: &Path) -> Result<PathBuf, String> {
    let canon = canonical(path)?;
    let mut guard = lock();
    if !guard.roots.contains(&canon) {
        guard.roots.push(canon.clone());
    }
    Ok(canon)
}

/// 登记一个用户选中的文件，返回规范化后的路径。
pub fn allow_file(path: &Path) -> Result<PathBuf, String> {
    let canon = canonical(path)?;
    let mut guard = lock();
    if !guard.files.contains(&canon) {
        guard.files.push(canon.clone());
    }
    Ok(canon)
}

/// 校验路径是否在会话白名单内；通过时返回其规范化路径。
pub fn ensure_authorized(path: &Path) -> Result<PathBuf, String> {
    let canon = canonical(path)?;
    let guard = lock();
    // 文件需精确命中，或位于任一已授权目录之内（starts_with 按路径组件比较，不会被 `/a/bc` 冒充 `/a/b`）。
    if guard.files.iter().any(|f| f == &canon) || is_under_roots(&guard, &canon) {
        Ok(canon)
    } else {
        Err(format!("未授权的路径：{}", path.display()))
    }
}

/// 重命名成功后同步白名单：移除旧路径的精确文件授权，并登记新路径（位于已授权目录内的无需单列）。
pub fn replace_file(old_canon: &Path, new_path: &Path) -> Result<PathBuf, String> {
    let new_canon = canonical(new_path)?;
    let mut guard = lock();
    guard.files.retain(|f| f != old_canon);
    if !is_under_roots(&guard, &new_canon) && !guard.files.contains(&new_canon) {
        guard.files.push(new_canon.clone());
    }
    Ok(new_canon)
}

/// 批量校验页面路径（打包 / 排序前调用），任一页面未授权即整体拒绝。
pub fn ensure_pages_authorized(pages: &[PageImage]) -> Result<(), String> {
    for page in pages {
        ensure_authorized(Path::new(&page.path))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir =
            std::env::temp_dir().join(format!("koma-access-{tag}-{}-{nanos}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn directory_root_allows_nested_files_only() {
        let dir = temp_dir("root");
        // 构造同前缀的兄弟目录，验证用的是路径组件比较而不是字符串前缀
        let sibling_name = format!("{}-evil", dir.file_name().unwrap().to_string_lossy());
        let sibling = dir.parent().unwrap().join(sibling_name);
        let _ = fs::remove_dir_all(&sibling);
        fs::create_dir_all(&sibling).unwrap();

        let inside = dir.join("book").join("001.jpg");
        let outside = sibling.join("secret.jpg");
        fs::create_dir_all(inside.parent().unwrap()).unwrap();
        fs::write(&inside, b"x").unwrap();
        fs::write(&outside, b"x").unwrap();

        allow_root(&dir).unwrap();
        assert!(ensure_authorized(&inside).is_ok());
        assert!(ensure_authorized(&outside).is_err());

        // 通过 `..` 从已授权目录穿越到兄弟目录同样被拒绝
        let traversal = dir
            .join("book")
            .join("..")
            .join("..")
            .join(sibling.file_name().unwrap())
            .join("secret.jpg");
        assert!(ensure_authorized(&traversal).is_err());

        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&sibling);
    }

    #[test]
    fn explicit_file_authorization_and_rename() {
        let dir = temp_dir("file");
        let src = dir.join("a.jpg");
        let dst = dir.join("b.jpg");
        fs::write(&src, b"x").unwrap();

        // 未登记前拒绝
        assert!(ensure_authorized(&src).is_err());

        let old_canon = allow_file(&src).unwrap();
        assert!(ensure_authorized(&src).is_ok());

        // 模拟重命名：旧路径移出白名单，新路径登记
        fs::rename(&src, &dst).unwrap();
        let new_canon = replace_file(&old_canon, &dst).unwrap();
        assert!(ensure_authorized(&dst).is_ok());
        assert!(ensure_authorized(&src).is_err());

        // 目录内其余文件仍未授权
        let sibling = dir.join("c.jpg");
        fs::write(&sibling, b"x").unwrap();
        assert!(ensure_authorized(&sibling).is_err());

        let _ = new_canon;
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn pages_batch_check_reports_unauthorized() {
        let dir = temp_dir("pages");
        let allowed = dir.join("ok.jpg");
        fs::write(&allowed, b"x").unwrap();
        allow_root(&dir).unwrap();

        let page = |name: &str| PageImage {
            path: name.to_string(),
            filename: name.to_string(),
            crop: None,
        };
        assert!(ensure_pages_authorized(&[page(&allowed.to_string_lossy())]).is_ok());

        let other = temp_dir("pages-outside");
        let denied = other.join("x.jpg");
        fs::write(&denied, b"x").unwrap();
        let err = ensure_pages_authorized(&[
            page(&allowed.to_string_lossy()),
            page(&denied.to_string_lossy()),
        ]);
        assert!(err.unwrap_err().contains("未授权"));

        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&other);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_escaping_root_is_rejected() {
        use std::os::unix::fs::symlink;

        let root = temp_dir("symlink-root");
        let outside = temp_dir("symlink-outside");
        let secret = outside.join("secret.jpg");
        fs::write(&secret, b"x").unwrap();
        allow_root(&root).unwrap();

        let link = root.join("link.jpg");
        symlink(&secret, &link).unwrap();

        // 符号链接本身位于授权目录，但解析后的真实路径在目录外，必须拒绝
        assert!(ensure_authorized(&link).is_err());

        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }
}
