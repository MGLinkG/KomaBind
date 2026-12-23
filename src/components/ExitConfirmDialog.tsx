import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import type { ExitChoice } from "@/lib/closeBehavior";
import { AlertIcon } from "./Icons";

interface ExitConfirmDialogProps {
  open: boolean;
  /** 当前未打包 / 未导出的任务数，用于说明退出会丢失编辑。 */
  taskCount: number;
  onCancel: () => void;
  /** 选择「最小化到托盘」或「退出应用」；remember 表示勾选了「记住我的选择」。 */
  onChoose: (action: ExitChoice, remember: boolean) => void;
}

/** 对话框内可聚焦元素选择器：用于 Tab 焦点循环。 */
const FOCUSABLE =
  'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * 退出确认弹窗（应用内自绘）：
 * 关闭窗口 / 根级 Esc / 系统退出时，若仍有任务则提示未保存编辑，并让用户选择
 * 「取消」「最小化到托盘」（保留内存任务）或「退出应用」；可勾选记住选择。
 * 支持 Esc / 点击遮罩 / 取消按钮关闭；Tab 在弹窗内循环，默认聚焦「取消」。
 */
export default function ExitConfirmDialog({
  open,
  taskCount,
  onCancel,
  onChoose,
}: ExitConfirmDialogProps) {
  const t = useT();
  const [remember, setRemember] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const cancelCb = useRef(onCancel);
  cancelCb.current = onCancel;

  useEffect(() => {
    if (!open) return;
    // 每次打开都重置勾选，避免沿用上一次退出询问里的选择
    setRemember(false);
    cancelRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cancelCb.current();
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
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="exit-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={cardRef}
        className="exit-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="exit-dialog-title"
      >
        <header className="exit-head">
          <span className="exit-icon" aria-hidden="true">
            <AlertIcon size={18} />
          </span>
          <div className="exit-heading">
            <h2 id="exit-dialog-title" className="exit-title">
              {t("退出 KomaBind？")}
            </h2>
            <p className="exit-message">
              {t(
                "仍有 {{n}} 个任务尚未打包，退出后将丢失未保存的页序、裁剪与分话编辑。",
                { n: taskCount },
              )}
            </p>
          </div>
        </header>

        <p className="exit-hint">
          {t("选择「最小化到托盘」可保留当前任务，点击托盘图标即可恢复。")}
        </p>

        <label className="exit-remember">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          <span>{t("记住我的选择")}</span>
        </label>

        <footer className="exit-foot">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn-ghost"
            onClick={onCancel}
          >
            {t("取消")}
          </button>
          <button
            type="button"
            className="btn btn-tonal"
            onClick={() => onChoose("tray", remember)}
          >
            {t("最小化到托盘")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onChoose("quit", remember)}
          >
            {t("退出应用")}
          </button>
        </footer>
      </div>
    </div>
  );
}
