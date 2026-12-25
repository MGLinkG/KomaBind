import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import { chapterDisplayName, pagesOfChapter } from "@/lib/chapters";
import { hasNameConflict } from "@/lib/nameConflicts";
import NameConflictDialog from "./NameConflictDialog";
import type { Chapter, PageImage } from "@/types";

export interface MergeChaptersDialogProps {
  chapters: Chapter[];
  pages: PageImage[];
  /** 被右键选中的目标话：结果保留其位置 */
  targetId: string;
  onCancel: () => void;
  /** 确认合并：sourceIds 为并入目标话的其他话 id，name 为已确认不重复的最终话名 */
  onConfirm: (sourceIds: string[], name: string) => void;
}

/**
 * 合并话弹窗：
 * - 勾选要并入目标话的其他话（可为 0 页空话），展示各话页数与合并后总页数；
 * - 合并后话名默认沿用目标话名，可点击其他话名沿用或直接输入新名称；
 * - 名称与未被合并的剩余话重复时弹出重名弹窗，继续不改动则自动追加后缀。
 */
export default function MergeChaptersDialog({
  chapters,
  pages,
  targetId,
  onCancel,
  onConfirm,
}: MergeChaptersDialogProps) {
  const t = useT();
  const target = chapters.find((c) => c.id === targetId) ?? null;
  const others = chapters.filter((c) => c.id !== targetId);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [draft, setDraft] = useState(target?.name ?? "");
  const [conflictName, setConflictName] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  useEffect(() => {
    if (conflictName) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (conflictName) return;
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    const el = nameInputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
    return () => window.removeEventListener("keydown", onKey);
  }, [conflictName]);

  if (!target) return null;

  const targetDisplay = chapterDisplayName(chapters, target);
  const sourceIds = others
    .filter((c) => selectedIds.has(c.id))
    .map((c) => c.id);
  const mergedPathSet = new Set<string>(target.paths);
  for (const chapter of chapters) {
    if (selectedIds.has(chapter.id)) {
      for (const path of chapter.paths) mergedPathSet.add(path);
    }
  }
  const mergedPaths = pages
    .filter((p) => mergedPathSet.has(p.path))
    .map((p) => p.path);
  const mergedPages = pagesOfChapter(pages, { paths: mergedPaths }).length;

  // 可沿用的原话名（目标话 + 已勾选待合并话），去重且保持原顺序
  const sourceNames: string[] = [];
  for (const chapter of chapters) {
    if (chapter.id !== targetId && !selectedIds.has(chapter.id)) continue;
    if (!sourceNames.includes(chapter.name)) sourceNames.push(chapter.name);
  }

  // 合并后仍保留的其他话名（重名比较基准）
  const remainingNames = others
    .filter((c) => !selectedIds.has(c.id))
    .map((c) => c.name);

  const trimmed = draft.trim();

  const submit = () => {
    if (!target || sourceIds.length === 0 || !trimmed) return;
    if (hasNameConflict(remainingNames, trimmed)) {
      setConflictName(trimmed);
      return;
    }
    onConfirm(sourceIds, trimmed);
  };

  if (conflictName) {
    return (
      <NameConflictDialog
        kind="chapter"
        initialName={conflictName}
        existingNames={remainingNames}
        onCancel={() => setConflictName(null)}
        onConfirm={(finalName) => onConfirm(sourceIds, finalName)}
      />
    );
  }

  const allSelected = others.length > 0 && selectedIds.size === others.length;
  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="create-dialog merge-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="merge-dialog-title"
        aria-describedby="merge-dialog-desc"
      >
        <header className="create-head">
          <div className="create-title" id="merge-dialog-title">
            {t("合并话")}
          </div>
          <button
            className="btn btn-icon btn-ghost"
            onClick={onCancel}
            title={t("关闭（Esc）")}
            aria-label={t("关闭")}
          >
            ✕
          </button>
        </header>

        <div className="create-body">
          <div className="create-desc" id="merge-dialog-desc">
            {t(
              "选择要并入「{{name}}」的其他话；合并后页面按整本页序排列，未分组页不受影响。",
              { name: targetDisplay },
            )}
          </div>

          <div className="field merge-target">
            <span className="merge-target-dot" aria-hidden="true" />
            <span className="merge-target-name" title={targetDisplay}>
              {targetDisplay}
            </span>
            <span className="cp-pages">
              {t("{{n}} 页", { n: pagesOfChapter(pages, target).length })}
            </span>
          </div>

          <div className="merge-list-head">
            <span>{t("要合并的话")}</span>
            <button
              type="button"
              className="link-btn merge-toggle-all"
              onClick={() =>
                setSelectedIds(
                  allSelected ? new Set() : new Set(others.map((c) => c.id)),
                )
              }
              disabled={others.length === 0}
            >
              {allSelected ? t("清除") : t("全选")}
            </button>
          </div>
          {others.length === 0 ? (
            <div className="create-hint">{t("没有可合并的其他话。")}</div>
          ) : (
            <div className="merge-list" role="group" aria-label={t("要合并的话")}>
              {others.map((chapter) => {
                const display = chapterDisplayName(chapters, chapter);
                const count = pagesOfChapter(pages, chapter).length;
                const checked = selectedIds.has(chapter.id);
                return (
                  <label
                    key={chapter.id}
                    className={`merge-option${checked ? " checked" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(chapter.id)}
                    />
                    <span className="merge-option-name" title={display}>
                      {display}
                    </span>
                    <span className="merge-option-count">
                      {t("{{n}} 页", { n: count })}
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          <div
            className={`merge-summary${sourceIds.length === 0 ? " warn" : ""}`}
            role="status"
          >
            {sourceIds.length === 0
              ? t("请至少选择 1 个要合并的话")
              : t("已选 {{n}} 话，合并后共 {{pages}} 页", {
                  n: sourceIds.length,
                  pages: mergedPages,
                })}
          </div>

          <div className="field">
            <label htmlFor="merge-chapter-name">{t("合并后话名")}</label>
            <input
              id="merge-chapter-name"
              ref={nameInputRef}
              className="input"
              value={draft}
              placeholder={target.name}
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

          <div className="merge-name-chips">
            <span className="merge-name-chips-label">{t("沿用原话名：")}</span>
            {sourceNames.map((name) => (
              <button
                key={name}
                type="button"
                className={`merge-name-chip${draft.trim() === name ? " active" : ""}`}
                title={t("沿用「{{name}}」", { name })}
                aria-label={t("沿用「{{name}}」", { name })}
                onClick={() => setDraft(name)}
              >
                {name}
              </button>
            ))}
          </div>

          <div className="create-hint">
            {t(
              "默认保留当前话名；可点击其他话名或直接输入新名称。与保留的话重名时会弹出提示，不修改则自动追加「 (2)」后缀。",
            )}
          </div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onCancel}>
            {t("取消")}
          </button>
          <button
            className="btn btn-primary"
            onClick={submit}
            disabled={sourceIds.length === 0 || !trimmed}
          >
            {sourceIds.length > 0
              ? t("合并 {{n}} 话", { n: sourceIds.length + 1 })
              : t("合并话")}
          </button>
        </footer>
      </div>
    </div>
  );
}
