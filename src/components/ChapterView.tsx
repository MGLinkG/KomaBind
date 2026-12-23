import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useT } from "@/i18n";
import {
  chapterColorIndex,
  chapterRangeLabel,
  pagesOfChapter,
  unassignedPages,
  type ChapterMoveTarget,
} from "@/lib/chapters";
import { useThumbnailSrc } from "@/lib/thumbnails";
import { PencilIcon, TrashIcon } from "./Icons";
import type { Chapter, ComicTask, PageImage } from "@/types";

const CHAPTER_DROP_PREFIX = "chapter:";
const UNASSIGNED_DROP_ID = "unassigned";

const chapterDropId = (chapterId: string) => `${CHAPTER_DROP_PREFIX}${chapterId}`;

/** 当前拖拽会话：单页拖拽或已选多页整组拖拽。 */
interface DragState {
  /** 本次拖拽实际移动的页面路径（按分话视图显示顺序） */
  paths: string[];
  count: number;
  /** 单页拖拽时的预览页；多页为 null */
  page: PageImage | null;
  /** 单页预览的页码标签 */
  label: string;
  /** 是否由选择模式中已勾选的页面发起（结束后清空勾选） */
  fromSelection: boolean;
}

interface DropInfo {
  text: string;
  /** true 表示拖到该目标不会产生归属变化 */
  noop: boolean;
}

interface ChapterViewProps {
  task: ComicTask;
  busy: boolean;
  /** 分话选择模式：点击缩略图勾选，支持 Shift 连选；拖动已选页可整组移动 */
  selectMode: boolean;
  selectedPaths: Set<string>;
  onSelectionChange: (next: Set<string>) => void;
  onMovePages: (paths: string[], target: ChapterMoveTarget) => void;
  onRenameChapter: (id: string, name: string) => void;
  onRemoveChapter: (id: string) => void;
  onExportChapter: (id: string) => void;
  onExportAllChapters: () => void;
  /** 进入分话选择模式（停留在分话视图） */
  onStartSelect: () => void;
}

interface ChapterThumbProps {
  page: PageImage;
  label: string;
  selectable: boolean;
  selected: boolean;
  picked: boolean;
  dragDisabled: boolean;
  onSelect: (path: string, shiftKey: boolean) => void;
  shouldIgnoreClick: () => boolean;
}

/** 分话视图里的缩略图：使用已预热的 512px 缩略图，可拖拽、可在选择模式勾选。 */
function ChapterThumb({
  page,
  label,
  selectable,
  selected,
  picked,
  dragDisabled,
  onSelect,
  shouldIgnoreClick,
}: ChapterThumbProps) {
  const t = useT();
  const src = useThumbnailSrc(page.path, page.crop);
  const [broken, setBroken] = useState(false);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: page.path,
    disabled: dragDisabled,
    data: { path: page.path },
  });

  useEffect(() => {
    setBroken(false);
  }, [page.path]);

  const handleClick = (shiftKey: boolean) => {
    if (!selectable || shouldIgnoreClick()) return;
    onSelect(page.path, shiftKey);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!selectable) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleClick(e.shiftKey);
    }
  };

  const className = [
    "cg-thumb",
    selectable ? "selectable" : "",
    selected ? "selected" : "",
    picked ? "picked" : "",
    isDragging ? "dragging" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <figure
      ref={setNodeRef}
      className={className}
      title={
        selectable
          ? t(
              selected
                ? "{{name}}（点击取消选择，拖动可移动归属）"
                : "{{name}}（点击选择，拖动可移动归属）",
              { name: page.filename },
            )
          : t("{{name}}（拖到其他话或未分组）", { name: page.filename })
      }
      onClick={(e) => handleClick(e.shiftKey)}
      onKeyDown={handleKeyDown}
      {...attributes}
      {...listeners}
    >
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
        {selectable && (
          <span className="card-check cg-check" aria-hidden="true">
            {selected ? "✓" : ""}
          </span>
        )}
      </div>
      <figcaption>{page.filename}</figcaption>
    </figure>
  );
}

/** 单个话分组：可接收拖入的页面；话名重命名、导出、删除，以及组内缩略图。 */
function ChapterGroup({
  chapter,
  colorIndex,
  task,
  indexMap,
  busy,
  selecting,
  selectedPaths,
  dragPaths,
  dropInfo,
  onSelect,
  shouldIgnoreClick,
  onRenameChapter,
  onRemoveChapter,
  onExportChapter,
}: {
  chapter: Chapter;
  colorIndex: number;
  task: ComicTask;
  indexMap: Map<string, number>;
  busy: boolean;
  selecting: boolean;
  selectedPaths: Set<string>;
  dragPaths: Set<string>;
  dropInfo: DropInfo | null;
  onSelect: (path: string, shiftKey: boolean) => void;
  shouldIgnoreClick: () => boolean;
  onRenameChapter: (id: string, name: string) => void;
  onRemoveChapter: (id: string) => void;
  onExportChapter: (id: string) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(chapter.name);
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);
  const dropTarget = useMemo<ChapterMoveTarget>(
    () => ({ type: "chapter", id: chapter.id }),
    [chapter.id],
  );
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: chapterDropId(chapter.id),
    data: { target: dropTarget },
  });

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

  // 进入分话选择模式时结束话名编辑，避免输入框与勾选操作冲突
  useEffect(() => {
    if (!selecting || !editing) return;
    doneRef.current = true;
    setEditing(false);
    setDraft(chapter.name);
  }, [selecting, editing, chapter.name]);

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

  const dropClass = isOver ? (dropInfo?.noop ? " drop-noop" : " drop-target") : "";
  const showDropHint = isOver && dropInfo !== null;
  const actionsDisabled = busy || selecting;

  return (
    <section
      ref={setDropRef}
      className={`chapter-group ch-${colorIndex}${dropClass}`}
      aria-label={t("话：{{name}}", { name: chapter.name })}
    >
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
            aria-label={t("话名")}
          />
        ) : (
          <span className="cg-name" title={chapter.name}>
            {chapter.name}
          </span>
        )}
        <span className="cg-count">{t("{{n}} 页", { n: groupPages.length })}</span>
        <span className="cg-range">{chapterRangeLabel(task.pages, chapter)}</span>
        {showDropHint && (
          <span className={`cg-drop-hint${dropInfo.noop ? " noop" : ""}`} role="status">
            {dropInfo.text}
          </span>
        )}
        <span className="cg-spacer" />
        <button
          type="button"
          className="btn btn-tonal btn-sm"
          onClick={() => onExportChapter(chapter.id)}
          disabled={actionsDisabled || groupPages.length === 0}
          title={t("导出为「{{name}}.cbz」", {
            name: `${task.title}-${chapter.name}`,
          })}
        >
          {t("导出本话")}
        </button>
        <button
          type="button"
          className="btn btn-icon btn-ghost"
          onClick={startRename}
          disabled={actionsDisabled}
          title={t("重命名话")}
          aria-label={t("重命名 {{name}}", { name: chapter.name })}
        >
          <PencilIcon size={14} />
        </button>
        <button
          type="button"
          className="btn btn-icon btn-ghost cg-del"
          onClick={() => onRemoveChapter(chapter.id)}
          disabled={actionsDisabled}
          title={t("删除此话（页面保留为未分组）")}
          aria-label={t("删除 {{name}}", { name: chapter.name })}
        >
          <TrashIcon size={14} />
        </button>
      </header>
      {groupPages.length === 0 ? (
        <div className="cg-empty">{t("这一话没有页面")}</div>
      ) : (
        <div className="cg-thumbs">
          {groupPages.map((page) => (
            <ChapterThumb
              key={page.path}
              page={page}
              label={String((indexMap.get(page.path) ?? 0) + 1).padStart(3, "0")}
              selectable={selecting}
              selected={selectedPaths.has(page.path)}
              picked={dragPaths.has(page.path)}
              dragDisabled={busy}
              onSelect={onSelect}
              shouldIgnoreClick={shouldIgnoreClick}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** 未分组区域：始终渲染，既是页面容器也是拖拽移出话的放置目标。 */
function UnassignedGroup({
  pages,
  indexMap,
  busy,
  selecting,
  selectedPaths,
  dragPaths,
  dropInfo,
  onSelect,
  shouldIgnoreClick,
}: {
  pages: PageImage[];
  indexMap: Map<string, number>;
  busy: boolean;
  selecting: boolean;
  selectedPaths: Set<string>;
  dragPaths: Set<string>;
  dropInfo: DropInfo | null;
  onSelect: (path: string, shiftKey: boolean) => void;
  shouldIgnoreClick: () => boolean;
}) {
  const t = useT();
  const dropTarget = useMemo<ChapterMoveTarget>(() => ({ type: "unassigned" }), []);
  const { setNodeRef, isOver } = useDroppable({
    id: UNASSIGNED_DROP_ID,
    data: { target: dropTarget },
  });
  const dropClass = isOver ? (dropInfo?.noop ? " drop-noop" : " drop-target") : "";
  const showDropHint = isOver && dropInfo !== null;

  return (
    <section
      ref={setNodeRef}
      className={`chapter-group unassigned${pages.length === 0 ? " is-empty" : ""}${dropClass}`}
      aria-label={t("未分组页面")}
    >
      <header className="chapter-group-head">
        <span className="cg-dot" aria-hidden="true" />
        <span className="cg-name">{t("未分组")}</span>
        <span className="cg-count">{t("{{n}} 页", { n: pages.length })}</span>
        <span className="cg-range">{t("不会被「导出全部话」打包")}</span>
        {showDropHint && (
          <span className={`cg-drop-hint${dropInfo.noop ? " noop" : ""}`} role="status">
            {dropInfo.text}
          </span>
        )}
        <span className="cg-spacer" />
      </header>
      {pages.length === 0 ? (
        <div className="cg-empty">
          {t("暂无未分组页面，可将页面拖到此处移出话")}
        </div>
      ) : (
        <div className="cg-thumbs">
          {pages.map((page) => (
            <ChapterThumb
              key={page.path}
              page={page}
              label={String((indexMap.get(page.path) ?? 0) + 1).padStart(3, "0")}
              selectable={selecting}
              selected={selectedPaths.has(page.path)}
              picked={dragPaths.has(page.path)}
              dragDisabled={busy}
              onSelect={onSelect}
              shouldIgnoreClick={shouldIgnoreClick}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** 单页拖拽预览：跟随指针的缩略图与页码。 */
function SingleDragPreview({ page, label }: { page: PageImage; label: string }) {
  const src = useThumbnailSrc(page.path, page.crop);
  const [broken, setBroken] = useState(false);

  return (
    <div className="cg-drag-overlay">
      <div className="cg-drag-overlay-img">
        {src && !broken ? (
          <img src={src} alt="" draggable={false} onError={() => setBroken(true)} />
        ) : (
          <span className="cg-placeholder" aria-hidden="true" />
        )}
        <span className="cg-drag-overlay-no">{label}</span>
      </div>
      <span className="cg-drag-overlay-name">{page.filename}</span>
    </div>
  );
}

/** 拖拽浮层：单页显示缩略图，多页显示「N 页」汇总。 */
function DragPreview({ state }: { state: DragState }) {
  const t = useT();
  if (state.count > 1 || !state.page) {
    return (
      <div className="cg-drag-overlay">
        <div className="cg-drag-overlay-multi">
          <b>{state.count}</b>
          <span>{t("页")}</span>
        </div>
        <span className="cg-drag-overlay-name">
          {t("松开移入目标话或未分组")}
        </span>
      </div>
    );
  }
  return <SingleDragPreview page={state.page} label={state.label} />;
}

/** 分话视图：按话分组展示页面，支持勾选建话、拖拽调整归属与导出。 */
export default function ChapterView({
  task,
  busy,
  selectMode,
  selectedPaths,
  onSelectionChange,
  onMovePages,
  onRenameChapter,
  onRemoveChapter,
  onExportChapter,
  onExportAllChapters,
  onStartSelect,
}: ChapterViewProps) {
  const t = useT();
  const { pages, chapters } = task;
  const selecting = selectMode && pages.length > 0;

  const indexMap = useMemo(
    () => new Map(pages.map((p, i) => [p.path, i])),
    [pages],
  );
  const pageByPath = useMemo(
    () => new Map(pages.map((p) => [p.path, p])),
    [pages],
  );
  const unassigned = useMemo(() => unassignedPages(pages, chapters), [pages, chapters]);
  const assignedCount = pages.length - unassigned.length;

  // 分话视图当前显示顺序：各话内按整本页序，最后是未分组；用于 Shift 连选与整组拖拽
  const displayOrder = useMemo(() => {
    const order: string[] = [];
    for (const chapter of chapters) {
      for (const page of pagesOfChapter(pages, chapter)) order.push(page.path);
    }
    for (const page of unassigned) order.push(page.path);
    return order;
  }, [pages, chapters, unassigned]);
  const displayIndex = useMemo(
    () => new Map(displayOrder.map((p, i) => [p, i])),
    [displayOrder],
  );

  const ownerByPath = useMemo(() => {
    const owners = new Map<string, string>();
    for (const chapter of chapters) {
      for (const path of chapter.paths) owners.set(path, chapter.id);
    }
    return owners;
  }, [chapters]);

  // Shift 连选锚点（按分话视图显示顺序）
  const anchorRef = useRef<number | null>(null);
  useEffect(() => {
    anchorRef.current = null;
  }, [selectMode, task.id]);
  useEffect(() => {
    if (!selectMode || selectedPaths.size === 0) anchorRef.current = null;
  }, [selectMode, selectedPaths.size]);

  const handleThumbSelect = useCallback(
    (path: string, shiftKey: boolean) => {
      if (!selectMode) return;
      const clickedIndex = displayIndex.get(path);
      if (clickedIndex === undefined) return;
      const next = new Set(selectedPaths);
      if (shiftKey && anchorRef.current !== null) {
        const anchor = Math.min(Math.max(anchorRef.current, 0), displayOrder.length - 1);
        const from = Math.min(anchor, clickedIndex);
        const to = Math.max(anchor, clickedIndex);
        for (let i = from; i <= to; i++) next.add(displayOrder[i]);
      } else {
        if (next.has(path)) next.delete(path);
        else next.add(path);
        anchorRef.current = clickedIndex;
      }
      onSelectionChange(next);
    },
    [selectMode, displayIndex, selectedPaths, displayOrder, onSelectionChange],
  );

  // 拖拽状态
  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const lastDragEndRef = useRef(0);

  useEffect(() => {
    dragStateRef.current = null;
    setDragState(null);
    setOverId(null);
  }, [task.id, selectMode]);

  const shouldIgnoreClick = useCallback(
    () => performance.now() - lastDragEndRef.current < 250,
    [],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  );

  const handleDragStart = (event: DragStartEvent) => {
    const path = String(event.active.id);
    const fromSelection = selectMode && selectedPaths.has(path);
    const paths = fromSelection
      ? displayOrder.filter((p) => selectedPaths.has(p))
      : [path];
    if (paths.length === 0) return;
    const page = paths.length === 1 ? pageByPath.get(paths[0]) ?? null : null;
    const state: DragState = {
      paths,
      count: paths.length,
      page,
      label: String((indexMap.get(paths[0]) ?? 0) + 1).padStart(3, "0"),
      fromSelection,
    };
    dragStateRef.current = state;
    setDragState(state);
    setOverId(null);
  };

  const handleDragOver = (event: DragOverEvent) => {
    setOverId(event.over ? String(event.over.id) : null);
  };

  const finishDrag = () => {
    lastDragEndRef.current = performance.now();
    const state = dragStateRef.current;
    dragStateRef.current = null;
    setDragState(null);
    setOverId(null);
    return state;
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const state = finishDrag();
    if (!state) return;
    // 整组拖拽结束后清空勾选，仍停留在分话视图
    if (state.fromSelection) onSelectionChange(new Set());
    const target = event.over?.data.current?.target as ChapterMoveTarget | undefined;
    if (target) onMovePages(state.paths, target);
  };

  const handleDragCancel = () => {
    finishDrag();
  };

  // 悬停目标提示：高亮由 useDroppable 的 isOver 驱动，文案按是否会产生变化区分
  const dropInfo = useMemo<DropInfo | null>(() => {
    if (!dragState || !overId) return null;
    if (overId === UNASSIGNED_DROP_ID) {
      const noop = dragState.paths.every((p) => !ownerByPath.has(p));
      return {
        noop,
        text: noop ? t("已在未分组，松开无变化") : t("松开移出话 · 变为未分组"),
      };
    }
    if (overId.startsWith(CHAPTER_DROP_PREFIX)) {
      const id = overId.slice(CHAPTER_DROP_PREFIX.length);
      const chapter = chapters.find((c) => c.id === id);
      if (!chapter) return null;
      const noop = dragState.paths.every((p) => ownerByPath.get(p) === id);
      return {
        noop,
        text: noop
          ? t("已在「{{name}}」，松开无变化", { name: chapter.name })
          : t("松开移入「{{name}}」", { name: chapter.name }),
      };
    }
    return null;
  }, [dragState, overId, ownerByPath, chapters, t]);

  const dragPaths = useMemo(
    () => new Set(dragState?.paths ?? []),
    [dragState],
  );

  return (
    <div className="chapter-view">
      <div className="chapter-view-head">
        <div className="cv-summary">
          <span className="cv-title">{t("分话打包")}</span>
          <span className="cv-meta">
            {chapters.length > 0
              ? t("共 {{chapters}} 话 · {{assigned}} 页已分话 · {{pages}} 页未分组", {
                  chapters: chapters.length,
                  assigned: assignedCount,
                  pages: unassigned.length,
                })
              : t("共 {{n}} 页，尚未分话", { n: pages.length })}
          </span>
        </div>
        {!selecting && (
          <div className="cv-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onStartSelect}
              disabled={busy || pages.length === 0}
              title={t(
                "在当前视图勾选页面打包为 1 话，也可直接拖动缩略图调整归属",
              )}
            >
              {t("选择分话")}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onExportAllChapters}
              disabled={busy || chapters.length === 0}
              title={t("每个话导出为一个 CBZ；未分组的页面不会被包含")}
            >
              {t("导出全部话")}
            </button>
          </div>
        )}
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <div className="chapter-view-body">
          {!selecting && chapters.length === 0 && (
            <div className="cv-empty">
              <div className="cv-empty-title">{t("还没有分话")}</div>
              <div className="cv-empty-desc">
                {t("点击「选择分话」勾选若干页后点「完成」或「打包为 1 话」。")}
                {t("也可以直接把缩略图拖到其他话或「未分组」调整归属。")}
                {t(
                  "每话导出为「书名-话名.cbz」；未分组的页面可用底部「打包当前为 CBZ」整本导出。",
                )}
              </div>
              <button
                type="button"
                className="btn btn-tonal btn-sm"
                onClick={onStartSelect}
                disabled={busy || pages.length === 0}
              >
                {t("选择分话")}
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
              selecting={selecting}
              selectedPaths={selectedPaths}
              dragPaths={dragPaths}
              dropInfo={dropInfo}
              onSelect={handleThumbSelect}
              shouldIgnoreClick={shouldIgnoreClick}
              onRenameChapter={onRenameChapter}
              onRemoveChapter={onRemoveChapter}
              onExportChapter={onExportChapter}
            />
          ))}

          <UnassignedGroup
            pages={unassigned}
            indexMap={indexMap}
            busy={busy}
            selecting={selecting}
            selectedPaths={selectedPaths}
            dragPaths={dragPaths}
            dropInfo={dropInfo}
            onSelect={handleThumbSelect}
            shouldIgnoreClick={shouldIgnoreClick}
          />
        </div>

        <DragOverlay dropAnimation={null}>
          {dragState ? <DragPreview state={dragState} /> : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
