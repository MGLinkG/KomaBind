//! 安装文件守护：应用运行期间可执行文件被删除 / 移走时，让进程自动退出。
//!
//! 背景：Windows / macOS 允许在程序运行时强制删除或移走程序文件（解锁删除、
//! 文件粉碎、把 .app 拖入废纸篓等）。操作系统只移除磁盘上的目录项，不会向进程
//! 发送退出信号，已经加载进内存的代码仍能继续运行，导致「程序已删却还活着」。
//! 这里周期检查当前可执行文件是否仍在磁盘上；连续缺失达到阈值后通知前端展示
//! 不可关闭的说明弹窗，并在宽限期后强制退出（前端响应后也会提前退出）。

use std::path::Path;
use std::time::Duration;

/// 前端监听的「程序文件已被删除或移走」事件名。
pub const REMOVED_EVENT: &str = "app-files-removed";

/// 两次探测之间的间隔。
pub const POLL_INTERVAL: Duration = Duration::from_millis(1000);

/// 连续缺失多少次才判定为已被删除（避免更新替换程序文件的瞬间被误判）。
pub const MISSING_CONFIRM_TICKS: u32 = 2;

/// 后端兜底宽限期：通知前端后最多等待这么久，无论前端是否响应都退出。
pub const EXIT_GRACE: Duration = Duration::from_millis(6000);

/// 探测可执行文件是否仍存在于磁盘：元数据可读，且能按路径打开。
/// Windows 下文件处于「删除挂起」状态时，按路径打开会失败，即使目录项尚未消失。
pub fn executable_present(exe: &Path) -> bool {
    if std::fs::metadata(exe).is_err() {
        return false;
    }
    std::fs::File::open(exe).is_ok()
}

/// 累计一次探测结果：文件存在则清零计数；连续缺失达到阈值后返回 true。
pub fn confirm_removed(present: bool, missing_ticks: &mut u32) -> bool {
    if present {
        *missing_ticks = 0;
        false
    } else {
        *missing_ticks = missing_ticks.saturating_add(1);
        *missing_ticks >= MISSING_CONFIRM_TICKS
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn missing_must_be_confirmed_by_consecutive_ticks() {
        let mut ticks = 0;
        assert!(!confirm_removed(true, &mut ticks));
        // 单次缺失不判定，给更新替换文件留出恢复窗口
        assert!(!confirm_removed(false, &mut ticks));
        assert_eq!(ticks, 1);
        // 路径恢复则清零
        assert!(!confirm_removed(true, &mut ticks));
        assert_eq!(ticks, 0);
        // 连续缺失达到阈值才判定为已删除，之后保持判定
        assert!(!confirm_removed(false, &mut ticks));
        assert!(confirm_removed(false, &mut ticks));
        assert!(confirm_removed(false, &mut ticks));
    }

    #[test]
    fn executable_present_reflects_disk_state() {
        let dir = std::env::temp_dir().join(format!("koma-guard-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("koma-bind.exe");
        fs::write(&exe, b"stub").unwrap();

        assert!(executable_present(&exe));

        fs::remove_file(&exe).unwrap();
        assert!(!executable_present(&exe));
        assert!(!executable_present(&dir.join("missing.exe")));

        let _ = fs::remove_dir_all(&dir);
    }
}
