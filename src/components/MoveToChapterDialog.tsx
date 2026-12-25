import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import { chapterColorIndex, chapterDisplayName } from "@/lib/chapters";
import type { Chapter } from "@/types";

export interface MoveTargetOption {
  chapter: Chapter;
  /** 目标话当前页数 */
  count: number;
}

export interface MoveToChapterDialogProps {
  /** 全部话（用于颜色档位与展示名解析） */
  chapters: Chapter[];
  /** 可选目标话：排除已包含全部所选页的话 */
  targets: MoveTargetOption[];
  selectedCount: number;
  onCancel: () => void;
  onConfirm: (chapterId: string) => void;
}

/**
 * 移动到话弹窗：
 * - 列出可移入的目标话（含 0 页空话），展示颜色、话名与页数；
 * - 默认选中第一个目标，可切换后确认；确认后由上层移动已选页面并清空选择；
 * - Esc / 点击遮罩 / 取消关闭。
 */
export default function MoveToChapterDialog({
  chapters,
  targets,
  selectedCount,
  onCancel,
  onConfirm,
}: MoveToChapterDialogProps) {
  const t = useT();
  const [targetId, setTargetId] = useState<string | null>(
    () => targets[0]?.chapter.id ?? null,
  );
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  const firstTargetRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    firstTargetRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const chosen = targets.find((item) => item.chapter.id === targetId) ?? null;

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="create-dialog move-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-dialog-title"
        aria-describedby="move-dialog-desc"
      >
        <header className="create-head">
          <div className="create-title" id="move-dialog-title">
            {t("移动到话")}
          </div>
          <button
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onCancel}
            title={t("关闭（Esc）")}
            aria-label={t("关闭")}
          >
            ✕
          </button>
        </header>

        <div className="create-body">
          <div className="create-desc" id="move-dialog-desc">
            {t(
              "将已选的 {{n}} 页移动到目标话；原话中的这些页面会移出，被移空的话将自动移除（可撤销）。",
              { n: selectedCount },
            )}
          </div>

          {targets.length === 0 ? (
            <div className="create-hint">{t("没有可移动的话")}</div>
          ) : (
            <div className="move-list" role="radiogroup" aria-label={t("目标话")}>
              {targets.map(({ chapter, count }, idx) => {
                const display = chapterDisplayName(chapters, chapter);
                const checked = chapter.id === targetId;
                return (
                  <button
                    key={chapter.id}
                    ref={idx === 0 ? firstTargetRef : undefined}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    className={`move-target-option${checked ? " checked" : ""}`}
                    title={display}
                    onClick={() => setTargetId(chapter.id)}
                  >
                    <span
                      className={`cg-dot ch-${chapterColorIndex(chapters, chapter.id)}`}
                      aria-hidden="true"
                    />
                    <span className="move-target-name">{display}</span>
                    <span className="move-target-count">
                      {t("{{n}} 页", { n: count })}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="create-hint">
            {t("将所选页面按整本页序移入目标话，移动后可撤销。")}
          </div>
        </div>

        <footer className="create-foot">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t("取消")}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!chosen}
            title={chosen ? t("移入「{{name}}」", { name: chapterDisplayName(chapters, chosen.chapter) }) : undefined}
            onClick={() => {
              if (chosen) onConfirm(chosen.chapter.id);
            }}
          >
            {t("移动 {{n}} 页", { n: selectedCount })}
          </button>
        </footer>
      </div>
    </div>
  );
}
