import { useEffect, useRef } from "react";
import { useT } from "@/i18n";

interface ExportChapterDialogProps {
  title: string;
  /** 主说明：将导出多少话 / 哪一话、有多少未分组页不会被包含 */
  message: string;
  /** 补充说明：文件名规则与后续可用的整本打包入口 */
  hint: string;
  /** 主按钮文案（分话导出为「仅导出分话」，单话导出为「导出本话」） */
  onlyLabel: string;
  /** 可选的次按钮文案（「未分组另存」）；单话导出或无需处理未分组页时不传 */
  includeLabel?: string;
  /** 分话导出文件名与包内标题是否不带书名 */
  noBookPrefix: boolean;
  /** 切换「文件名不带书名」（由上层持久化并弹出提示） */
  onToggleNoBookPrefix: (next: boolean) => void;
  /** 当前命名下的最终文件名示例 */
  filenamePreview: string;
  /** 额外文件名示例（如未分组另存） */
  extraPreview?: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (includeUnassigned: boolean) => void;
}

/**
 * 按话导出前的确认弹窗：
 * - 明确告知未分组页不会自动进入任何话，让用户选择忽略或另存为「未分组.cbz」；
 * - 单话导出时只保留一个确认按钮；
 * - 两种导出都提供「文件名不带书名」勾选项，并实时预览最终文件名，点击即可切换并收到提示。
 */
export default function ExportChapterDialog({
  title,
  message,
  hint,
  onlyLabel,
  includeLabel,
  noBookPrefix,
  onToggleNoBookPrefix,
  filenamePreview,
  extraPreview,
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

          <label className="export-no-book">
            <input
              type="checkbox"
              className="export-no-book-check"
              checked={noBookPrefix}
              disabled={busy}
              onChange={(e) => onToggleNoBookPrefix(e.target.checked)}
            />
            <span className="export-no-book-text">
              <span className="export-no-book-title">
                {tr("文件名不带书名")}
              </span>
              <span className="export-no-book-desc">
                {noBookPrefix
                  ? tr("已开启：文件名与包内标题只保留话名，如「话名.cbz」。")
                  : tr("未开启：文件名与包内标题保留书名，如「书名-话名.cbz」。")}
              </span>
            </span>
          </label>

          <div className="export-preview" role="status" aria-live="polite">
            <span className="export-preview-label">{tr("最终文件名示例")}</span>
            <span className="export-preview-names">
              <code className="export-preview-name">{filenamePreview}</code>
              {extraPreview ? (
                <code className="export-preview-name">{extraPreview}</code>
              ) : null}
            </span>
            <span className="export-preview-note">
              {tr("切换后立即更新；仅影响按话导出，整本打包不受影响。")}
            </span>
          </div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {tr("取消")}
          </button>
          {includeLabel ? (
            <button
              className="btn btn-tonal"
              onClick={() => onConfirm(true)}
              disabled={busy}
              title={includeLabel}
            >
              {includeLabel}
            </button>
          ) : null}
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
