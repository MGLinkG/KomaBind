import { useEffect, useRef } from "react";
import { useT } from "@/i18n";

interface ExportChapterDialogProps {
  title: string;
  /** 主说明：将导出多少话、有多少未分组页不会被包含 */
  message: string;
  /** 补充说明：文件名规则与后续可用的整本打包入口 */
  hint: string;
  /** 「仅导出分话」按钮文案 */
  onlyLabel: string;
  /** 「未分组页一并另存」按钮文案 */
  includeLabel: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (includeUnassigned: boolean) => void;
}

/**
 * 按话导出前的未分组页确认弹窗：
 * 明确告知未分组页不会自动进入任何话，让用户选择忽略或另存为「书名-未分组.cbz」。
 */
export default function ExportChapterDialog({
  title,
  message,
  hint,
  onlyLabel,
  includeLabel,
  busy,
  onCancel,
  onConfirm,
}: ExportChapterDialogProps) {
  const tr = useT();
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) {
        e.preventDefault();
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="create-dialog export-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-dialog-title"
      >
        <header className="create-head">
          <div className="create-title" id="export-dialog-title">
            {title}
          </div>
          <button
            className="btn btn-icon btn-ghost"
            onClick={onCancel}
            disabled={busy}
            title={tr("关闭（Esc）")}
            aria-label={tr("关闭")}
          >
            ✕
          </button>
        </header>

        <div className="create-body">
          <div className="create-desc export-message">{message}</div>
          <div className="create-hint">{hint}</div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {tr("取消")}
          </button>
          <button
            className="btn btn-tonal"
            onClick={() => onConfirm(true)}
            disabled={busy}
            title={includeLabel}
          >
            {includeLabel}
          </button>
          <button
            className="btn btn-primary"
            onClick={() => onConfirm(false)}
            disabled={busy}
            title={onlyLabel}
          >
            {onlyLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}
