import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  chapterColorIndex,
  chapterRangeLabel,
  pagesOfChapter,
  unassignedPages,
} from "@/lib/chapters";
import { useThumbnailSrc } from "@/lib/thumbnails";
import { PencilIcon, TrashIcon } from "./Icons";
import type { Chapter, ComicTask, PageImage } from "@/types";

interface ChapterViewProps {
  task: ComicTask;
  busy: boolean;
  onRenameChapter: (id: string, name: string) => void;
  onRemoveChapter: (id: string) => void;
  onExportChapter: (id: string) => void;
  onExportAllChapters: () => void;
  /** 切回列表视图并进入分话选择模式 */
  onStartSelect: () => void;
}

/** 分话视图里的缩略图：直接使用已预热的 512px 缩略图。 */
function ChapterThumb({ page, label }: { page: PageImage; label: string }) {
  const src = useThumbnailSrc(page.path);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [page.path]);

  return (
    <figure className="cg-thumb" title={page.filename}>
      <div className="cg-thumb-img">
        {broken ? (
          <span className="cg-broken" aria-hidden="true">
            🖼
          </span>
        ) : src ? (
          <img
            src={src}
            alt={page.filename}
            decoding="async"
            draggable={false}
            onError={() => setBroken(true)}
          />
        ) : (
          <span className="cg-placeholder" aria-hidden="true" />
        )}
        <span className="cg-page-no">{label}</span>
      </div>
      <figcaption>{page.filename}</figcaption>
    </figure>
  );
}

/** 单个话分组：话名（可重命名）、页数 / 页码范围、导出 / 重命名 / 删除，以及组内缩略图。 */
function ChapterGroup({
  chapter,
  colorIndex,
  task,
  indexMap,
  busy,
  onRenameChapter,
  onRemoveChapter,
  onExportChapter,
}: {
  chapter: Chapter;
  colorIndex: number;
  task: ComicTask;
  indexMap: Map<string, number>;
  busy: boolean;
  onRenameChapter: (id: string, name: string) => void;
  onRemoveChapter: (id: string) => void;
  onExportChapter: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(chapter.name);
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);

  const groupPages = useMemo(
    () => pagesOfChapter(task.pages, chapter),
    [task.pages, chapter],
  );

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [editing]);

  const startRename = () => {
    doneRef.current = false;
    setDraft(chapter.name);
    setEditing(true);
  };

  const commit = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setEditing(false);
    const next = draft.trim();
    if (!next || next === chapter.name) return;
    onRenameChapter(chapter.id, next);
  };

  const cancel = () => {
    doneRef.current = true;
    setEditing(false);
    setDraft(chapter.name);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  };

  return (
    <section className={`chapter-group ch-${colorIndex}`} aria-label={`话：${chapter.name}`}>
      <header className="chapter-group-head">
        <span className="cg-dot" aria-hidden="true" />
        {editing ? (
          <input
            ref={inputRef}
            className="cg-name-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={onKeyDown}
            aria-label="话名"
          />
        ) : (
          <span className="cg-name" title={chapter.name}>
            {chapter.name}
          </span>
        )}
        <span className="cg-count">{groupPages.length} 页</span>
        <span className="cg-range">{chapterRangeLabel(task.pages, chapter)}</span>
        <span className="cg-spacer" />
        <button
          type="button"
          className="btn btn-tonal btn-sm"
          onClick={() => onExportChapter(chapter.id)}
          disabled={busy || groupPages.length === 0}
          title={`导出为「${task.title}-${chapter.name}.cbz」`}
        >
          导出本话
        </button>
        <button
          type="button"
          className="btn btn-icon btn-ghost"
          onClick={startRename}
          disabled={busy}
          title="重命名话"
          aria-label={`重命名 ${chapter.name}`}
        >
          <PencilIcon size={14} />
        </button>
        <button
          type="button"
          className="btn btn-icon btn-ghost cg-del"
          onClick={() => onRemoveChapter(chapter.id)}
          disabled={busy}
          title="删除此话（页面保留为未分组）"
          aria-label={`删除 ${chapter.name}`}
        >
          <TrashIcon size={14} />
        </button>
      </header>
      {groupPages.length === 0 ? (
        <div className="cg-empty">这一话没有页面</div>
      ) : (
        <div className="cg-thumbs">
          {groupPages.map((page) => (
            <ChapterThumb
              key={page.path}
              page={page}
              label={String((indexMap.get(page.path) ?? 0) + 1).padStart(3, "0")}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** 分话视图：按话分组展示全部页面，支持重命名单话、删除单话、导出单话与导出全部话。 */
export default function ChapterView({
  task,
  busy,
  onRenameChapter,
  onRemoveChapter,
  onExportChapter,
  onExportAllChapters,
  onStartSelect,
}: ChapterViewProps) {
  const { pages, chapters } = task;

  const indexMap = useMemo(
    () => new Map(pages.map((p, i) => [p.path, i])),
    [pages],
  );
  const unassigned = useMemo(() => unassignedPages(pages, chapters), [pages, chapters]);
  const assignedCount = pages.length - unassigned.length;

  return (
    <div className="chapter-view">
      <div className="chapter-view-head">
        <div className="cv-summary">
          <span className="cv-title">分话打包</span>
          <span className="cv-meta">
            {chapters.length > 0
              ? `共 ${chapters.length} 话 · ${assignedCount} 页已分话 · ${unassigned.length} 页未分组`
              : `共 ${pages.length} 页，尚未分话`}
          </span>
        </div>
        <div className="cv-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onStartSelect}
            disabled={busy || pages.length === 0}
            title="切回列表视图并进入选择模式，勾选页面后打包为 1 话"
          >
            选择分话
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onExportAllChapters}
            disabled={busy || chapters.length === 0}
            title="每个话导出为一个 CBZ；未分组的页面不会被包含"
          >
            导出全部话
          </button>
        </div>
      </div>

      <div className="chapter-view-body">
        {chapters.length === 0 && (
          <div className="cv-empty">
            <div className="cv-empty-title">还没有分话</div>
            <div className="cv-empty-desc">
              在「列表」或「网格」中点击「选择分话」，勾选若干页后点「完成」或「打包为 1 话」。
              每话导出为「书名-话名.cbz」；未分组的页面可用底部「打包当前为 CBZ」整本导出。
            </div>
            <button
              type="button"
              className="btn btn-tonal btn-sm"
              onClick={onStartSelect}
              disabled={busy || pages.length === 0}
            >
              选择分话
            </button>
          </div>
        )}

        {chapters.map((chapter) => (
          <ChapterGroup
            key={chapter.id}
            chapter={chapter}
            colorIndex={chapterColorIndex(chapters, chapter.id)}
            task={task}
            indexMap={indexMap}
            busy={busy}
            onRenameChapter={onRenameChapter}
            onRemoveChapter={onRemoveChapter}
            onExportChapter={onExportChapter}
          />
        ))}

        {unassigned.length > 0 && (
          <section className="chapter-group unassigned" aria-label="未分组页面">
            <header className="chapter-group-head">
              <span className="cg-dot" aria-hidden="true" />
              <span className="cg-name">未分组</span>
              <span className="cg-count">{unassigned.length} 页</span>
              <span className="cg-range">不会被「导出全部话」打包</span>
              <span className="cg-spacer" />
            </header>
            <div className="cg-thumbs">
              {unassigned.map((page) => (
                <ChapterThumb
                  key={page.path}
                  page={page}
                  label={String((indexMap.get(page.path) ?? 0) + 1).padStart(3, "0")}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
