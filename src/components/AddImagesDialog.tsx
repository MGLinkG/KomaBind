import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import type { FolderImport } from "@/lib/api";
import { ArchiveIcon } from "./Icons";

interface AddSourceDialogProps {
  open: boolean;
  onClose: () => void;
  onPickImages: () => void;
  onPickFolder: () => void;
  /** 从 CBZ 漫画包添加（多选 .cbz，解压后追加到当前任务） */
  onPickCbz: () => void;
}

/** 添加图片第 1 步：用户选择加入当前任务的来源（多选图片文件 / 从文件夹批量添加 / 从 CBZ 添加）。 */
export function AddSourceDialog({
  open,
  onClose,
  onPickImages,
  onPickFolder,
  onPickCbz,
}: AddSourceDialogProps) {
  const t = useT();
  const firstRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    firstRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="create-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-source-title"
      >
        <header className="create-head">
          <div className="create-title" id="add-source-title">
            {t("添加图片")}
          </div>
          <button
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            title={t("关闭（Esc）")}
            aria-label={t("关闭")}
          >
            ✕
          </button>
        </header>

        <div className="create-body">
          <div className="create-desc">{t("选择要添加的图片来源：")}</div>
          <div className="create-options">
            <button ref={firstRef} className="create-option" onClick={onPickImages}>
              <span className="co-icon" aria-hidden="true">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="4" width="18" height="16" rx="3" />
                  <circle cx="8.5" cy="9.5" r="1.5" />
                  <path d="M4 17l4.5-4.5 3 3L15 12l4.5 4.5" />
                </svg>
              </span>
              <span className="co-text">
                <span className="co-title">{t("选择图片")}</span>
                <span className="co-desc">
                  {t("可多选图片文件，按文件名自然排序，追加到当前任务末尾")}
                </span>
              </span>
            </button>

            <button className="create-option" onClick={onPickFolder}>
              <span className="co-icon" aria-hidden="true">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
              </span>
              <span className="co-text">
                <span className="co-title">{t("从文件夹添加")}</span>
                <span className="co-desc">
                  {t("递归读取文件夹内全部图片（按文件夹路径排序），批量追加到当前任务末尾")}
                </span>
              </span>
            </button>

            <button className="create-option" onClick={onPickCbz}>
              <span className="co-icon" aria-hidden="true">
                <ArchiveIcon size={18} />
              </span>
              <span className="co-text">
                <span className="co-title">{t("从 CBZ 添加")}</span>
                <span className="co-desc">
                  {t("多选 .cbz 漫画包，解压后按包内路径排序追加到当前任务末尾")}
                </span>
              </span>
            </button>
          </div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onClose}>
            {t("取消")}
          </button>
        </footer>
      </div>
    </div>
  );
}

interface FolderAddPreviewDialogProps {
  folders: FolderImport[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: (createChapters: boolean) => void;
}

/** 添加图片第 2 步（从文件夹）：展示页数预览，可选择是否按第一层子文件夹各建一话。 */
export function FolderAddPreviewDialog({
  folders,
  busy,
  onCancel,
  onConfirm,
}: FolderAddPreviewDialogProps) {
  const t = useT();
  const [createChapters, setCreateChapters] = useState(false);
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

  const totalPages = folders.reduce((sum, f) => sum + f.pages.length, 0);
  const groupCount = folders.reduce((sum, f) => sum + f.groups.length, 0);
  const hasGroups = groupCount > 0;
  const willCreate = createChapters && hasGroups;
  const confirmLabel = willCreate
    ? t("添加 {{n}} 页并新建 {{ch}} 话", { n: totalPages, ch: groupCount })
    : t("添加 {{n}} 页", { n: totalPages });

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="create-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="folder-add-title"
      >
        <header className="create-head">
          <div className="create-title" id="folder-add-title">
            {t("从文件夹添加")}
          </div>
          <button
            className="btn btn-icon btn-ghost"
            onClick={onCancel}
            disabled={busy}
            title={t("关闭（Esc）")}
            aria-label={t("关闭")}
          >
            ✕
          </button>
        </header>

        <div className="create-body">
          <div className="create-preview">
            <span className="cp-source">
              {t("已选 {{n}} 个文件夹", { n: folders.length })}
            </span>
            <span className="cp-pages">{t("共 {{n}} 页", { n: totalPages })}</span>
          </div>

          <ul className="folder-add-list" aria-label={t("已选 {{n}} 个文件夹", { n: folders.length })}>
            {folders.map((folder, idx) => (
              <li key={`${folder.path}-${idx}`} title={folder.path}>
                <span className="fa-name">{folder.name}</span>
                <span className="fa-meta">
                  {t("{{n}} 页", { n: folder.pages.length })}
                  {folder.groups.length > 0
                    ? ` · ${t("{{n}} 个子文件夹", { n: folder.groups.length })}`
                    : ""}
                </span>
              </li>
            ))}
          </ul>

          <label className={`folder-chapters${hasGroups ? "" : " is-disabled"}`}>
            <input
              type="checkbox"
              checked={willCreate}
              disabled={!hasGroups || busy}
              onChange={(e) => setCreateChapters(e.target.checked)}
            />
            <span className="fc-text">
              <span className="fc-title">{t("每个子文件夹建一话")}</span>
              <span className="fc-desc">
                {hasGroups
                  ? t(
                      "识别到 {{n}} 个子文件夹，将各新建一话（默认话名）；根目录散图归入未分组。",
                      { n: groupCount },
                    )
                  : t("所选文件夹没有子文件夹，全部图片将归入未分组。")}
              </span>
            </span>
          </label>

          <div className="create-hint">
            {t("新图片追加到当前任务末尾；已在任务中的图片会自动跳过。")}
          </div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {t("取消")}
          </button>
          <button
            className="btn btn-primary"
            onClick={() => onConfirm(willCreate)}
            disabled={busy || folders.length === 0}
          >
            {busy ? t("添加中…") : confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}
