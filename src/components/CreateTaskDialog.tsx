import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import { ArchiveIcon } from "./Icons";

/** 命名弹窗所需的预览信息（由已扫描的页面与默认名推导）。 */
export interface CreatePreview {
  pageCount: number;
  defaultTitle: string;
  /** 默认名来源说明：文件夹名称 / 图片名称 / 第一张图片名称 */
  nameHint: string;
  /** 来源摘要：文件夹路径 / 已选图片数量与首张名 */
  sourceLabel: string;
}

interface SourceDialogProps {
  open: boolean;
  onClose: () => void;
  onPickFolder: () => void;
  onPickImages: () => void;
  /** 导入 CBZ 漫画包（多选，每本一个任务） */
  onPickCbz: () => void;
}

/** 创建任务第 1 步：居中弹窗三选一（选择文件夹 / 选择图片 / 导入 CBZ 漫画包）。 */
export function CreateSourceDialog({
  open,
  onClose,
  onPickFolder,
  onPickImages,
  onPickCbz,
}: SourceDialogProps) {
  const tr = useT();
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
        aria-labelledby="create-source-title"
      >
        <header className="create-head">
          <div className="create-title" id="create-source-title">
            {tr("创建任务")}
          </div>
          <button
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            title={tr("关闭（Esc）")}
            aria-label={tr("关闭")}
          >
            ✕
          </button>
        </header>

        <div className="create-body">
          <div className="create-desc">
            {tr("选择图片来源，将合并为一个漫画任务：")}
          </div>
          <div className="create-options">
            <button ref={firstRef} className="create-option" onClick={onPickFolder}>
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
                <span className="co-title">{tr("选择文件夹")}</span>
                <span className="co-desc">
                  {tr(
                    "递归读取文件夹内全部图片（自然排序），合并为一本；默认任务名取文件夹名称",
                  )}
                </span>
              </span>
            </button>

            <button className="create-option" onClick={onPickImages}>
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
                <span className="co-title">{tr("选择图片")}</span>
                <span className="co-desc">
                  {tr("可多选图片文件，按自然排序合并；默认任务名取第一张图片的名称")}
                </span>
              </span>
            </button>

            <button className="create-option" onClick={onPickCbz}>
              <span className="co-icon" aria-hidden="true">
                <ArchiveIcon size={18} />
              </span>
              <span className="co-text">
                <span className="co-title">{tr("导入 CBZ 漫画包")}</span>
                <span className="co-desc">
                  {tr(
                    "可多选 .cbz 文件，每个 CBZ 导入为一个任务；可按包内子文件夹建话，并回填 ComicInfo 元数据",
                  )}
                </span>
              </span>
            </button>
          </div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onClose}>
            {tr("取消")}
          </button>
        </footer>
      </div>
    </div>
  );
}

interface TaskNameDialogProps {
  preview: CreatePreview;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (title: string) => void;
}

/** 创建任务第 2 步：显示页数预览 + 预填默认任务名，可修改后创建。 */
export function TaskNameDialog({
  preview,
  busy,
  onCancel,
  onConfirm,
}: TaskNameDialogProps) {
  const tr = useT();
  const [draft, setDraft] = useState(preview.defaultTitle);
  const inputRef = useRef<HTMLInputElement>(null);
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
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const trimmed = draft.trim();
  const submit = () => {
    if (!trimmed || busy) return;
    onConfirm(trimmed);
  };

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
        aria-labelledby="create-name-title"
      >
        <header className="create-head">
          <div className="create-title" id="create-name-title">
            {tr("创建任务")}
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
          <div className="create-preview">
            <span className="cp-source" title={preview.sourceLabel}>
              {preview.sourceLabel}
            </span>
            <span className="cp-pages">{tr("共 {{n}} 页", { n: preview.pageCount })}</span>
          </div>

          <div className="field">
            <label htmlFor="create-task-name">
              {tr("任务名（同时作为导出 CBZ 的文件名）")}
            </label>
            <input
              id="create-task-name"
              ref={inputRef}
              className="input"
              value={draft}
              placeholder={preview.defaultTitle}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  submit();
                }
              }}
            />
          </div>

          <div className="create-hint">
            {tr("默认取{{hint}}，可修改；创建后仍可在任务列表中双击任务名再次修改。", {
              hint: preview.nameHint,
            })}
          </div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {tr("取消")}
          </button>
          <button className="btn btn-primary" onClick={submit} disabled={busy || !trimmed}>
            {busy ? tr("创建中…") : tr("创建任务")}
          </button>
        </footer>
      </div>
    </div>
  );
}
