import { useEffect, useState } from "react";
import { getCurrentWindow, type Window } from "@tauri-apps/api/window";
import { useT } from "@/i18n";
import { CloseIcon } from "./Icons";

/** 是否 macOS：macOS 保留原生交通灯（Overlay 透明标题栏），其他平台使用自绘窗口按钮。 */
const isMac =
  typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent || "");

function currentWindow(): Window | null {
  try {
    return getCurrentWindow();
  } catch {
    // 非 Tauri 环境（如浏览器预览）直接忽略
    return null;
  }
}

/** 最小化图标。 */
function MinimizeIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
      <path d="M1 5.5h9" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

/** 最大化图标。 */
function MaximizeIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
      <rect x="1.25" y="1.25" width="8.5" height="8.5" rx="1.2" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

/** 还原图标（已最大化时显示双窗口）。 */
function RestoreIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
      <rect x="3.25" y="1.25" width="6.5" height="6.5" rx="1.1" stroke="currentColor" strokeWidth="1.1" />
      <path d="M7.75 7.75v1.1a.9.9 0 0 1-.9.9h-4.6a.9.9 0 0 1-.9-.9v-4.6a.9.9 0 0 1 .9-.9h1.1" stroke="currentColor" strokeWidth="1.1" />
    </svg>
  );
}

/**
 * 应用标题栏：背景透明，直接透出 .app 的主题背景（浅色 / 深色 / 纯黑随外观设置同步）。
 * - macOS：原生交通灯浮在左侧，标题居中；
 * - Windows：窗口无系统边框，右侧渲染最小化 / 最大化 / 关闭按钮。
 * 整条标题栏为拖拽区域（双击切换最大化）。
 * 关闭按钮不直接关窗：统一交给 onCloseRequest 走退出确认 / 最小化到托盘流程。
 */
interface TitleBarProps {
  /** 点击关闭按钮时触发；由 App 统一决定询问、最小化到托盘或退出。 */
  onCloseRequest: () => void;
}

export default function TitleBar({ onCloseRequest }: TitleBarProps) {
  const t = useT();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (isMac) return;
    const win = currentWindow();
    if (!win) return;
    let alive = true;
    const sync = () => {
      win
        .isMaximized()
        .then((v) => {
          if (alive) setMaximized(v);
        })
        .catch(() => {});
    };
    sync();
    let unlisten: (() => void) | undefined;
    win
      .onResized(sync)
      .then((fn) => {
        if (alive) unlisten = fn;
        else fn();
      })
      .catch(() => {});
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);

  const minimize = () => {
    currentWindow()
      ?.minimize()
      .catch(() => {});
  };
  const toggleMaximize = () => {
    currentWindow()
      ?.toggleMaximize()
      .catch(() => {});
  };
  const close = () => {
    onCloseRequest();
  };

  return (
    <header className={`titlebar ${isMac ? "mac" : "win"}`} data-tauri-drag-region>
      <span className="titlebar-title" data-tauri-drag-region>
        KomaBind
      </span>
      {!isMac && (
        <div className="titlebar-controls">
          <button
            type="button"
            className="titlebar-btn"
            onClick={minimize}
            aria-label={t("最小化")}
            title={t("最小化")}
          >
            <MinimizeIcon />
          </button>
          <button
            type="button"
            className="titlebar-btn"
            onClick={toggleMaximize}
            aria-label={maximized ? t("还原") : t("最大化")}
            title={maximized ? t("还原") : t("最大化")}
          >
            {maximized ? <RestoreIcon /> : <MaximizeIcon />}
          </button>
          <button
            type="button"
            className="titlebar-btn close"
            onClick={close}
            aria-label={t("关闭")}
            title={t("关闭")}
          >
            <CloseIcon size={13} />
          </button>
        </div>
      )}
    </header>
  );
}
