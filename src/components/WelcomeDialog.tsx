import { useEffect, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { useT } from "@/i18n";
import { CloseIcon } from "./Icons";
import appLogo from "@/assets/KomaBind-icon.png";

interface WelcomeDialogProps {
  open: boolean;
  onClose: () => void;
  /** 在浏览器打开 GitHub Issues 反馈页。 */
  onOpenIssues: () => void;
  /** 在浏览器打开完整免责声明文档。 */
  onOpenDisclaimer: () => void;
}

/** 非 Tauri 环境（浏览器预览 / SSR）拿不到应用版本时的回退值。 */
const VERSION_FALLBACK = "0.1.11";

/** 对话框内可聚焦元素选择器：用于 Tab 焦点循环。 */
const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 启动欢迎弹窗：每次启动应用弹出一次（显示状态由 App 内存持有，不落盘）。
 * 版式：头像 + 字标/版本 + 欢迎标题；正文卡片含开源免费声明、GitHub Issues 反馈入口与免责链接；
 * 页脚为本地处理标语与「进入应用」主按钮。支持 X / Esc / 点击遮罩 / 主按钮关闭。
 */
export default function WelcomeDialog({
  open,
  onClose,
  onOpenIssues,
  onOpenDisclaimer,
}: WelcomeDialogProps) {
  const t = useT();
  const [version, setVersion] = useState(VERSION_FALLBACK);
  const cardRef = useRef<HTMLDivElement>(null);
  const enterRef = useRef<HTMLButtonElement>(null);

  // 读取实际应用版本；读取失败保留构建期回退版本。
  useEffect(() => {
    if (!open) return;
    let alive = true;
    getVersion()
      .then((v) => {
        if (alive && v) setVersion(v);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open]);

  // 打开时聚焦主按钮，回车即可进入；键盘 Esc 关闭，Tab 在弹窗内循环。
  useEffect(() => {
    if (!open) return;
    enterRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const card = cardRef.current;
      if (!card) return;
      const items = card.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && card.contains(active);
      if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="welcome-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef}
        className="welcome-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
      >
        <header className="welcome-head">
          <img
            className="welcome-avatar"
            src={appLogo}
            alt=""
            width={58}
            height={58}
            draggable={false}
          />
          <div className="welcome-heading">
            <div className="welcome-kicker">KomaBind · v{version}</div>
            <h2 id="welcome-title" className="welcome-title">
              {t("欢迎使用 KomaBind")}
            </h2>
          </div>
          <button
            type="button"
            className="welcome-close"
            onClick={onClose}
            aria-label={t("关闭")}
            title={t("关闭（Esc）")}
          >
            <CloseIcon size={15} />
          </button>
        </header>

        <div className="welcome-body">
          <p className="welcome-lead">
            {t(
              "KomaBind 是由开源社区驱动的免费工具，所有功能均可免费使用。你可以自由转载与分享本软件，但请勿将其收费出售。所有图片与数据均在你的设备本地处理，不会上传到任何服务器。",
            )}
          </p>
          <button type="button" className="welcome-feedback" onClick={onOpenIssues}>
            <span className="welcome-feedback-icon" aria-hidden="true">
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.3 8.9 8.9 0 0 1-3.8-.8L3 20l1.1-5.2A8 8 0 0 1 3.5 11.5 8.4 8.4 0 0 1 12 3.2a8.4 8.4 0 0 1 9 8.3Z" />
                <path d="M8.5 10.5h7M8.5 14h4.5" />
              </svg>
            </span>
            <span className="welcome-feedback-text">
              <span className="welcome-feedback-label">{t("问题反馈与交流")}</span>
              <span className="welcome-feedback-value">
                GitHub Issues
                <span className="welcome-feedback-arrow" aria-hidden="true">
                  ↗
                </span>
              </span>
            </span>
          </button>
          <button
            type="button"
            className="link-btn welcome-disclaimer"
            onClick={onOpenDisclaimer}
            title={t("在浏览器打开完整免责声明")}
          >
            {t("查看完整免责声明 ↗")}
          </button>
        </div>

        <footer className="welcome-foot">
          <span className="welcome-note">
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3 4.5 6v5.4c0 4.5 3 8.3 7.5 9.6 4.5-1.3 7.5-5.1 7.5-9.6V6L12 3Z" />
              <path d="m8.8 12 2.2 2.2 4.2-4.4" />
            </svg>
            {t("本地处理，不上传你的素材")}
          </span>
          <button
            ref={enterRef}
            type="button"
            className="btn btn-primary welcome-enter"
            onClick={onClose}
          >
            {t("进入应用")}
          </button>
        </footer>
      </div>
    </div>
  );
}
