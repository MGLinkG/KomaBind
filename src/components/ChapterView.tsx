import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import ImageViewer from "./ImageViewer";
import MergeChaptersDialog from "./MergeChaptersDialog";
import { useT } from "@/i18n";
import {
  chapterColorIndex,
  chapterDisplayName,
  chapterRangeLabel,
  defaultChapterName,
  hasChapterNumbering,
  movePagesNearTarget,
  pagesOfChapter,
  reorderGroupPages,
  unassignedPages,
  type ChapterMoveTarget,
} from "@/lib/chapters";
import {
  availableMoveTargets,
  filterChapterTargets,
  hasChapterOwnership,
  resolveContextPaths,
  shouldDismissMenuOnScroll,
} from "@/lib/chapterMenu";
import { splitFilename } from "@/lib/filename";
import {
  chapterCollapseAvailability,
  setAllChaptersCollapsed,
} from "@/lib/chapterCollapse";
import {
  nextChapterSelection,
  toggleChapterGroupSelection,
} from "@/lib/chapterSelection";
import { useThumbnailSrc } from "@/lib/thumbnails";
import type { CropScope } from "@/lib/crop";
import type { ChapterViewerScope } from "@/lib/chapterViewerScope";
import { PencilIcon, PlusIcon, TrashIcon } from "./Icons";
import type { Chapter, ComicTask, CropRect, PageImage } from "@/types";

const CHAPTER_DROP_PREFIX = "chapter:";
/** 话排序（拖拽手柄）的可排序/可投放 id 前缀，与页面拖拽和页面投放目标隔离 */
const CHAPTER_SORT_PREFIX = "chapter-sort:";
const UNASSIGNED_DROP_ID = "unassigned";
const NEW_CHAPTER_DROP_ID = "new-chapter";
/** 「还没有分话」空状态卡片：无分话时可拖入直接创建第一话 */
const EMPTY_STATE_DROP_ID = "empty-new-chapter";
/** 列表空白背景：悬停片刻触发新建一话 */
const CHAPTER_BODY_DROP_ID = "chapter-body";
/** 在分组/空白上悬停多久后确认目标（松开生效） */
const HOVER_ARM_MS = 800;
/**
 * 拖拽浮层包装层样式：DragOverlay 默认 fixed 定位且接收指针事件，
 * 浮层跟随指针时会成为滚轮事件的命中目标；它不在 .chapter-view-body 滚动容器内，
 * 浏览器找不到可滚动祖先（html/body 为 overflow: hidden），导致拖拽中滚轮无法滚动分话列表。
 * 设为 pointer-events: none 让滚轮穿透到底层滚动容器；传感器监听在 document 上，拖拽不受影响。
 */
export const DRAG_OVERLAY_STYLE = { pointerEvents: "none" } as const;
/** 右键菜单尺寸估算（用于视口边缘避让） */
const CONTEXT_MENU_WIDTH = 264;
const CONTEXT_MENU_HEIGHT_PAGE = 184;
/** 话操作菜单高度估算（含上移/下移、序号前缀开关、合并话与全部收起/展开） */
const CONTEXT_MENU_HEIGHT_CHAPTER = 280;
/** 空白菜单高度估算（含新建空话与全部收起/展开） */
const CONTEXT_MENU_HEIGHT_BLANK = 140;
/** 菜单与视口边缘的最小距离 */
const CONTEXT_MENU_MARGIN = 8;
/** 子菜单宽度估算（用于判断左右展开与横向避让） */
const CONTEXT_SUBMENU_WIDTH = 300;

type WindowKeyboardEvent = WindowEventMap["keydown"];
type WindowPointerEvent = WindowEventMap["pointerdown"];

/** 右键命中的目标：图片 / 话头部 / 空白（含未分组头部） */
type MenuTarget =
  | { kind: "page"; pagePath: string }
  | { kind: "chapter"; chapterId: string }
  | { kind: "blank" };

/** 右键菜单状态：记录视口内位置与命中的图片/话（均为 null 时表示空白区域） */
interface ContextMenuState {
  x: number;
  y: number;
  pagePath: string | null;
  chapterId: string | null;
}

const chapterDropId = (chapterId: string) => `${CHAPTER_DROP_PREFIX}${chapterId}`;
const chapterSortId = (chapterId: string) => `${CHAPTER_SORT_PREFIX}${chapterId}`;

type DropSide = "before" | "after";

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
  /** 分话选择模式：单击勾选/取消，Ctrl/⌘ 单选、Shift 连选；拖动已选页可整组移动 */
  selectMode: boolean;
  selectedPaths: Set<string>;
  onSelectionChange: (next: Set<string>) => void;
  /** 退出分话选择模式并清空勾选（用于右键「新建话并移入」后自动进入改名） */
  onExitSelectMode: () => void;
  onMovePages: (paths: string[], target: ChapterMoveTarget, nextPages?: PageImage[]) => void;
  /** 组内拖拽排序后的整本页序 */
  onReorderPages: (pages: PageImage[]) => void;
  /** 话排序（拖拽手柄或右键上移/下移）：把 activeId 的话移动到 overId 的位置 */
  onReorderChapters: (activeId: string, overId: string) => void;
  /** 按话名整理话顺序（自然排序 / 倒序），由上层排序、自动重命名默认话并支持撤销 */
  onSortChaptersByName: (dir: "asc" | "desc") => void;
  /** 按当前排序为全部话添加或移除序号前缀（只改展示前缀，不改原名，可撤销） */
  onSetChapterNumbering: (enabled: boolean) => void;
  onRemovePage: (index: number) => void;
  onRenamePage: (index: number, newStem: string) => void;
  onCropPage: (index: number, crop: CropRect | null, scope: CropScope) => void;
  /** 拖拽新建话：name 为默认话名，paths 为拖入的页面 */
  onCreateChapterFromDrag: (name: string, paths: string[]) => void;
  /** 未分组快捷入口：创建 0 页空话并自动进入改名 */
  onCreateEmptyChapter: () => void;
  /** 新建后需要自动进入话名编辑的话 id */
  pendingRenameId: string | null;
  onPendingRenameConsumed: () => void;
  /** 查看大图时的左右翻页范围（设置 → 更多选项） */
  viewerScope: ChapterViewerScope;
  onRenameChapter: (id: string, name: string) => void;
  onRemoveChapter: (id: string) => void;
  onExportChapter: (id: string) => void;
  onExportAllChapters: () => void;
  /** 合并话：把 sourceIds 话并入 targetId 话，name 为最终话名 */
  onMergeChapters: (targetId: string, sourceIds: string[], name: string) => void;
  /** 进入分话选择模式（停留在分话视图） */
  onStartSelect: () => void;
  /** 分话视图缩放倍率（1 = 100%，相对基准列宽 96px 等比缩放） */
  zoom?: number;
  /** Ctrl/⌘ + 滚轮缩放：在当前档位基础上 +1 / -1 */
  onZoomStep?: (dir: -1 | 1) => void;
  /** 分话导出文件名与包内标题是否不带书名前缀（分话工具条开关，持久化） */
  chapterNoBookPrefix: boolean;
  /** 切换分话导出「文件名不带书名」开关 */
  onToggleChapterNoBookPrefix: () => void;
}

interface ChapterThumbProps {
  page: PageImage;
  label: string;
  /** 整本页序中的 1 起页码（用于无障碍标签） */
  pageNumber: number;
  /** 是否允许直接点击选择（忙碌时禁用） */
  selectable: boolean;
  selected: boolean;
  /** 任意页面处于选中态：显示全部勾选框，提示可多选 */
  selectionActive: boolean;
  picked: boolean;
  dragDisabled: boolean;
  dropClass: string;
  /** shiftKey=连选，exclusiveKey(Ctrl/⌘)=清空后仅选此页，其余=切换勾选 */
  onSelect: (path: string, shiftKey: boolean, exclusiveKey: boolean) => void;
  shouldIgnoreClick: () => boolean;
  onOpen: (path: string) => void;
  onRemove: (path: string) => void;
  onRename: (path: string, newStem: string) => void;
}

/**
 * 分话视图缩略图：使用已预热的 512px 缩略图。
 * 支持组内拖拽排序、双击打开查看器、悬停重命名/删除；
 * 直接单击切换勾选（全选后可逐张取消，Ctrl/⌘ 单选、Shift 连选）。
 */
function ChapterThumb({
  page,
  label,
  pageNumber,
  selectable,
  selected,
  selectionActive,
  picked,
  dragDisabled,
  dropClass,
  onSelect,
  shouldIgnoreClick,
  onOpen,
  onRemove,
  onRename,
}: ChapterThumbProps) {
  const t = useT();
  const src = useThumbnailSrc(page.path, page.crop);
  const [broken, setBroken] = useState(false);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.path,
    disabled: dragDisabled,
    data: { path: page.path },
  });

  const { stem, ext } = splitFilename(page.filename);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    setBroken(false);
  }, [page.path]);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [editing]);

  // 进入选择模式时结束重命名，避免输入框与勾选操作冲突
  useEffect(() => {
    if (!selectable || !editing) return;
    doneRef.current = true;
    setEditing(false);
  }, [selectable, editing]);

  const startRename = () => {
    if (dragDisabled) return;
    doneRef.current = false;
    setDraft(stem);
    setEditing(true);
  };

  const commitRename = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setEditing(false);
    let next = draft.trim();
    if (ext && next.toLowerCase().endsWith(ext.toLowerCase())) {
      next = next.slice(0, next.length - ext.length).trim();
    }
    if (!next || next === stem) return;
    onRename(page.path, next);
  };

  const cancelRename = () => {
    doneRef.current = true;
    setEditing(false);
  };

  const onRenameKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      commitRename();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancelRename();
    }
  };

  const handleClick = (e: ReactMouseEvent<HTMLElement>) => {
    if (!selectable || shouldIgnoreClick()) return;
    const target = e.target as HTMLElement;
    if (target.closest("button, input, textarea")) return;
    onSelect(page.path, e.shiftKey, e.ctrlKey || e.metaKey);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if ((e.target as HTMLElement).closest("button, input, textarea")) return;
    if (selectable) {
      e.preventDefault();
      if (!shouldIgnoreClick()) {
        onSelect(page.path, e.shiftKey, e.ctrlKey || e.metaKey);
      }
    } else if (e.key === "Enter" && !shouldIgnoreClick()) {
      e.preventDefault();
      onOpen(page.path);
    }
  };

  const title = selectable
    ? t(
        selected
          ? "{{name}}（已选中；单击取消选择，拖动可移动）"
          : "{{name}}（单击勾选/取消，Ctrl/⌘ 单选，Shift 连选；双击查看大图，拖动可移动）",
        { name: page.filename },
      )
    : t("{{name}}（双击查看大图，拖动可排序或移动归属）", { name: page.filename });

  const className = [
    "cg-thumb",
    selectable ? "selectable" : "",
    selected ? "selected" : "",
    selectionActive ? "selection-active" : "",
    picked ? "picked" : "",
    isDragging ? "dragging" : "",
    dropClass,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <figure
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={className}
      title={title}
      data-page-path={page.path}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <div
        className="cg-thumb-img"
        {...attributes}
        {...listeners}
        onDoubleClick={() => {
          if (!shouldIgnoreClick()) onOpen(page.path);
        }}
      >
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
        <span className="card-check cg-check" aria-hidden="true">
          {selected ? "✓" : ""}
        </span>
        <span className="cg-actions">
            <button
              type="button"
              className="cg-act"
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                startRename();
              }}
              disabled={dragDisabled}
              title={t("重命名")}
              aria-label={t("重命名第 {{n}} 页：{{filename}}", {
                n: pageNumber,
                filename: page.filename,
              })}
            >
              <PencilIcon size={12} />
            </button>
            <button
              type="button"
              className="cg-act cg-act-del"
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onRemove(page.path);
              }}
              disabled={dragDisabled}
              title={t("删除")}
              aria-label={t("删除第 {{n}} 页：{{filename}}", {
                n: pageNumber,
                filename: page.filename,
              })}
            >
              <TrashIcon size={12} />
            </button>
        </span>
      </div>
      {editing ? (
        <span className="rename-wrap cg-rename-wrap">
          <input
            ref={inputRef}
            className="rename-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitRename}
            onKeyDown={onRenameKeyDown}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            aria-label={t("重命名第 {{n}} 页", { n: pageNumber })}
          />
          {ext && <span className="rename-ext">{ext}</span>}
        </span>
      ) : (
        <figcaption
          title={page.filename}
          onDoubleClick={(e) => {
            if (dragDisabled) return;
            e.stopPropagation();
            startRename();
          }}
        >
          {page.filename}
        </figcaption>
      )}
    </figure>
  );
}

/** 话拖拽手柄图标（六点）。 */
function GripIcon() {
  return (
    <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" focusable="false">
      <circle cx="2.5" cy="2.5" r="1.3" />
      <circle cx="7.5" cy="2.5" r="1.3" />
      <circle cx="2.5" cy="7" r="1.3" />
      <circle cx="7.5" cy="7" r="1.3" />
      <circle cx="2.5" cy="11.5" r="1.3" />
      <circle cx="7.5" cy="11.5" r="1.3" />
    </svg>
  );
}

/** 单个话分组：可接收拖入的页面；话名重命名、导出、删除，以及组内缩略图。 */
function ChapterGroup({
  chapter,
  displayName,
  colorIndex,
  task,
  indexMap,
  busy,
  selecting,
  sortDisabled,
  selectedPaths,
  dragPaths,
  dropInfo,
  overThumb,
  armed,
  collapsed,
  onToggleCollapsed,
  noBookPrefix,
  onSelect,
  onToggleGroupSelection,
  shouldIgnoreClick,
  onOpen,
  onRemove,
  onRename,
  onRenameChapter,
  onRemoveChapter,
  onExportChapter,
  onToggleNoBookPrefix,
  autoRename,
  onAutoRenameConsumed,
}: {
  chapter: Chapter;
  /** 含序号前缀的展示名（重命名编辑框仍编辑原名 chapter.name） */
  displayName: string;
  colorIndex: number;
  task: ComicTask;
  indexMap: Map<string, number>;
  busy: boolean;
  selecting: boolean;
  /** 话排序拖拽禁用（选择模式、忙碌或只有一个话时） */
  sortDisabled: boolean;
  selectedPaths: Set<string>;
  dragPaths: Set<string>;
  dropInfo: DropInfo | null;
  overThumb: { path: string; cls: string } | null;
  /** 已在话分组上悬停确认（松手移入） */
  armed: boolean;
  /** 是否收起缩略图区（只保留话头部，仍可接收拖入） */
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** 分话导出文件名与包内标题是否不带书名前缀 */
  noBookPrefix: boolean;
  /** 切换「文件名不带书名」（与工具条/弹窗共享全局开关） */
  onToggleNoBookPrefix: () => void;
  onSelect: (path: string, shiftKey: boolean, exclusiveKey: boolean) => void;
  /** 按话全选 / 取消本话已选页面 */
  onToggleGroupSelection: (paths: string[], shouldSelect: boolean) => void;
  shouldIgnoreClick: () => boolean;
  onOpen: (path: string) => void;
  onRemove: (path: string) => void;
  onRename: (path: string, newStem: string) => void;
  onRenameChapter: (id: string, name: string) => void;
  onRemoveChapter: (id: string) => void;
  onExportChapter: (id: string) => void;
  autoRename: boolean;
  onAutoRenameConsumed: () => void;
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
  // 话排序拖拽：手柄为激活节点，整块话卡片作为可排序/可投放节点（碰撞检测按拖拽类型过滤）
  const {
    attributes: sortAttributes,
    listeners: sortListeners,
    setNodeRef: setSortRef,
    setActivatorNodeRef,
    transform: sortTransform,
    transition: sortTransition,
    isDragging: chapterDragging,
  } = useSortable({
    id: chapterSortId(chapter.id),
    data: { type: "chapter-sort", chapterId: chapter.id },
    disabled: sortDisabled,
  });
  const setSectionRef = (node: HTMLElement | null) => {
    setDropRef(node);
    setSortRef(node);
  };

  const groupPages = useMemo(
    () => pagesOfChapter(task.pages, chapter),
    [task.pages, chapter],
  );
  const groupItems = useMemo(() => groupPages.map((p) => p.path), [groupPages]);
  // 收起时在头部提示本话内已选中的页数
  const selectedInGroup = useMemo(
    () => groupPages.reduce((n, p) => n + (selectedPaths.has(p.path) ? 1 : 0), 0),
    [groupPages, selectedPaths],
  );

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [editing]);

  // 拖拽新建话后自动进入话名编辑（只触发一次，由父层清理 pendingRenameId）
  useEffect(() => {
    if (!autoRename) return;
    doneRef.current = false;
    setDraft(chapter.name);
    setEditing(true);
    onAutoRenameConsumed();
  }, [autoRename, chapter.name, onAutoRenameConsumed]);

  // 进入分话选择模式时结束话名编辑，避免输入框与勾选操作冲突；
  // 仅响应进入选择模式的切换，选择模式中新建话触发的自动改名不被立刻关闭。
  const wasSelectingRef = useRef(selecting);
  useEffect(() => {
    const wasSelecting = wasSelectingRef.current;
    wasSelectingRef.current = selecting;
    if (!selecting || wasSelecting || !editing) return;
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

  const dropClass = isOver
    ? armed
      ? " drop-target drop-armed"
      : dropInfo?.noop
        ? " drop-noop"
        : " drop-target"
    : "";
  const showDropHint = isOver && dropInfo !== null;
  const actionsDisabled = busy || selecting;

  return (
    <section
      ref={setSectionRef}
      data-chapter-id={chapter.id}
      style={{
        transform: CSS.Transform.toString(sortTransform),
        transition: sortTransition,
      }}
      className={`chapter-group ch-${colorIndex}${collapsed ? " collapsed" : ""}${dropClass}${
        chapterDragging ? " chapter-sorting" : ""
      }`}
      aria-label={t("话：{{name}}", { name: displayName })}
    >
      <header className="chapter-group-head">
        <button
          type="button"
          className="cg-collapse"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          title={collapsed ? t("展开话内容") : t("收起话内容")}
          aria-label={collapsed ? t("展开话内容") : t("收起话内容")}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="cg-drag-handle"
          {...sortAttributes}
          {...sortListeners}
          disabled={sortDisabled}
          title={t("拖动调整话顺序")}
          aria-label={t("拖动调整话顺序：{{name}}", { name: displayName })}
        >
          <GripIcon />
        </button>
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
          <span
            className="cg-name"
            title={displayName}
            onDoubleClick={(e) => {
              if (actionsDisabled) return;
              e.preventDefault();
              e.stopPropagation();
              startRename();
            }}
          >
            {displayName}
          </span>
        )}
        <span className="cg-count">{t("{{n}} 页", { n: groupPages.length })}</span>
        {groupPages.length > 0 && (
          <span className="cg-range">{chapterRangeLabel(task.pages, chapter)}</span>
        )}
        {collapsed && selectedInGroup > 0 && (
          <span className="cg-selected">{t("已选 {{n}} 页", { n: selectedInGroup })}</span>
        )}
        {selecting && groupPages.length > 0 && (() => {
          const allSelected = selectedInGroup === groupPages.length;
          return (
            <button
              type="button"
              className="btn btn-ghost btn-sm cg-select-btn"
              disabled={busy}
              onClick={() =>
                onToggleGroupSelection(
                  groupPages.map((p) => p.path),
                  !allSelected,
                )
              }
              title={
                allSelected
                  ? t("取消本话已选 {{n}} 页", { n: selectedInGroup })
                  : t("勾选本话全部 {{n}} 页", { n: groupPages.length })
              }
            >
              {allSelected ? t("取消本话") : t("全选本话")}
            </button>
          );
        })()}
        {showDropHint && (
          <span className={`cg-drop-hint${dropInfo.noop ? " noop" : ""}`} role="status">
            {dropInfo.text}
          </span>
        )}
        <span className="cg-spacer" />
        <button
          type="button"
          className={`btn btn-ghost btn-sm cv-no-book-btn cg-no-book-btn${noBookPrefix ? " active" : ""}`}
          onClick={onToggleNoBookPrefix}
          disabled={busy}
          aria-pressed={noBookPrefix}
          aria-label={t("文件名不带书名")}
          title={
            noBookPrefix
              ? t("当前分话导出不带书名前缀：文件名为「话名.cbz」，包内标题同为话名（未分组另存为「未分组.cbz」）；点击恢复带书名")
              : t("开启后分话导出不带书名前缀：直接以「话名.cbz」导出，包内标题与未分组另存也只保留话名")
          }
        >
          {t("文件名不带书名")}
        </button>
        <button
          type="button"
          className="btn btn-tonal btn-sm"
          onClick={() => onExportChapter(chapter.id)}
          disabled={actionsDisabled || groupPages.length === 0}
          title={t("导出为「{{name}}.cbz」", {
            name: noBookPrefix ? displayName : `${task.title}-${displayName}`,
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
          aria-label={t("重命名 {{name}}", { name: displayName })}
        >
          <PencilIcon size={14} />
        </button>
        <button
          type="button"
          className="btn btn-icon btn-ghost cg-del"
          onClick={() => onRemoveChapter(chapter.id)}
          disabled={actionsDisabled}
          title={t("删除此话（页面保留为未分组）")}
          aria-label={t("删除 {{name}}", { name: displayName })}
        >
          <TrashIcon size={14} />
        </button>
      </header>
      {collapsed ? null : groupPages.length === 0 ? (
        <div className="cg-empty">{t("这一话没有页面")}</div>
      ) : (
        <SortableContext items={groupItems} strategy={rectSortingStrategy}>
          <div className="cg-thumbs">
            {groupPages.map((page) => {
              const gi = indexMap.get(page.path) ?? 0;
              return (
                <ChapterThumb
                  key={page.path}
                  page={page}
                  label={String(gi + 1).padStart(3, "0")}
                  pageNumber={gi + 1}
                  selectable={!busy}
                  selected={selectedPaths.has(page.path)}
                  selectionActive={selecting}
                  picked={dragPaths.has(page.path)}
                  dragDisabled={busy}
                  dropClass={overThumb?.path === page.path ? overThumb.cls : ""}
                  onSelect={onSelect}
                  shouldIgnoreClick={shouldIgnoreClick}
                  onOpen={onOpen}
                  onRemove={onRemove}
                  onRename={onRename}
                />
              );
            })}
          </div>
        </SortableContext>
      )}
    </section>
  );
}

/** 未分组区域：页面容器 + 拖拽移出话的放置目标；头部提供快捷新建空话按钮。 */
function UnassignedGroup({
  pages,
  indexMap,
  busy,
  selecting,
  selectedPaths,
  dragPaths,
  dropInfo,
  overThumb,
  newChapterArmed,
  onCreateEmptyChapter,
  onSelect,
  shouldIgnoreClick,
  onOpen,
  onRemove,
  onRename,
}: {
  pages: PageImage[];
  indexMap: Map<string, number>;
  busy: boolean;
  selecting: boolean;
  selectedPaths: Set<string>;
  dragPaths: Set<string>;
  dropInfo: DropInfo | null;
  overThumb: { path: string; cls: string } | null;
  newChapterArmed: boolean;
  onCreateEmptyChapter: () => void;
  onSelect: (path: string, shiftKey: boolean, exclusiveKey: boolean) => void;
  shouldIgnoreClick: () => boolean;
  onOpen: (path: string) => void;
  onRemove: (path: string) => void;
  onRename: (path: string, newStem: string) => void;
}) {
  const t = useT();
  const dropTarget = useMemo<ChapterMoveTarget>(() => ({ type: "unassigned" }), []);
  const { setNodeRef, isOver } = useDroppable({
    id: UNASSIGNED_DROP_ID,
    data: { target: dropTarget },
  });
  const items = useMemo(() => pages.map((p) => p.path), [pages]);
  const dropClass = isOver
    ? newChapterArmed
      ? " drop-new"
      : dropInfo?.noop
        ? " drop-noop"
        : " drop-target"
    : "";
  const showDropHint = isOver && dropInfo !== null;
  const actionsDisabled = busy || selecting;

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
        <button
          type="button"
          className="btn btn-ghost btn-sm cg-new-btn"
          onClick={onCreateEmptyChapter}
          disabled={actionsDisabled}
          title={t("新建空话并进入改名，随后可把页面拖进去")}
        >
          <PlusIcon size={12} />
          {t("新建话")}
        </button>
      </header>
      {pages.length === 0 ? (
        <div className="cg-empty">
          {t("暂无未分组页面，可将页面拖到此处移出话")}
        </div>
      ) : (
        <SortableContext items={items} strategy={rectSortingStrategy}>
          <div className="cg-thumbs">
            {pages.map((page) => {
              const gi = indexMap.get(page.path) ?? 0;
              return (
                <ChapterThumb
                  key={page.path}
                  page={page}
                  label={String(gi + 1).padStart(3, "0")}
                  pageNumber={gi + 1}
                  selectable={!busy}
                  selected={selectedPaths.has(page.path)}
                  selectionActive={selecting}
                  picked={dragPaths.has(page.path)}
                  dragDisabled={busy}
                  dropClass={overThumb?.path === page.path ? overThumb.cls : ""}
                  onSelect={onSelect}
                  shouldIgnoreClick={shouldIgnoreClick}
                  onOpen={onOpen}
                  onRemove={onRemove}
                  onRename={onRename}
                />
              );
            })}
          </div>
        </SortableContext>
      )}
    </section>
  );
}

/** 「还没有分话」空状态卡片：无分话时作为投放区，拖入即刻新建第一话。 */
function EmptyStateCard({
  name,
  dragging,
  busy,
  canSelect,
  noBookPrefix,
  onStartSelect,
}: {
  name: string;
  dragging: boolean;
  busy: boolean;
  canSelect: boolean;
  noBookPrefix: boolean;
  onStartSelect: () => void;
}) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: EMPTY_STATE_DROP_ID });
  const dropClass = dragging ? (isOver ? " is-dragging drop-target" : " is-dragging") : "";
  return (
    <div ref={setNodeRef} className={`cv-empty${dropClass}`}>
      <div className="cv-empty-title">{t("还没有分话")}</div>
      <div className="cv-empty-desc">
        {t("点击「选择分话」勾选若干页后点「完成」或「打包为 1 话」。")}
        {t("也可以直接把缩略图拖到其他话或「未分组」调整归属。")}
        {noBookPrefix
          ? t(
              "每话导出为「话名.cbz」（不带书名前缀）；未分组的页面可用底部「打包当前为 CBZ」整本导出。",
            )
          : t(
              "每话导出为「书名-话名.cbz」；未分组的页面可用底部「打包当前为 CBZ」整本导出。",
            )}
        {t("也可以把缩略图直接拖到这里新建一话。")}
      </div>
      <button
        type="button"
        className="btn btn-tonal btn-sm"
        onClick={onStartSelect}
        disabled={busy || !canSelect}
      >
        {t("选择分话")}
      </button>
      {dragging && (
        <div className={`cv-empty-drop${isOver ? " over" : ""}`} role="status">
          {isOver ? t("松开新建「{{name}}」", { name }) : t("拖入此处即可新建一话")}
        </div>
      )}
    </div>
  );
}

/** 分话列表内容容器：同时作为列表空白处的投放区，并统一承接右键/菜单键打开菜单。 */
function ChapterBodyDrop({
  className,
  children,
  onContextMenu,
  onKeyDown,
  onClick,
  onZoomStep,
}: {
  className: string;
  children: ReactNode;
  onContextMenu: (e: ReactMouseEvent<HTMLElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
  /** 点击列表空白区域（非缩略图/控件）时触发，用于清空选择 */
  onClick?: (e: ReactMouseEvent<HTMLElement>) => void;
  /** Ctrl/⌘ + 滚轮缩放分话视图 */
  onZoomStep?: (dir: -1 | 1) => void;
}) {
  const { setNodeRef } = useDroppable({ id: CHAPTER_BODY_DROP_ID });
  const elRef = useRef<HTMLDivElement | null>(null);
  const zoomStepRef = useRef(onZoomStep);
  zoomStepRef.current = onZoomStep;
  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      setNodeRef(node);
      elRef.current = node;
    },
    [setNodeRef],
  );

  // Ctrl/⌘ + 滚轮（含触控板双指捏合产生的 ctrl+wheel）缩放；普通滚轮保持滚动。
  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    let accum = 0;
    let lastStep = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      if (!zoomStepRef.current) return;
      // 阻止 WebView 把整个界面一起放大 / 浏览器默认缩放
      e.preventDefault();
      // deltaMode：0 像素、1 行、2 页，统一折算为像素再累计
      const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 320 : 1;
      accum += e.deltaY * unit;
      const now = performance.now();
      if (Math.abs(accum) < 24 || now - lastStep < 50) return;
      const dir: -1 | 1 = accum < 0 ? 1 : -1;
      accum = 0;
      lastStep = now;
      zoomStepRef.current(dir);
    };
    const preventGesture = (e: Event) => e.preventDefault();
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", preventGesture);
    el.addEventListener("gesturechange", preventGesture);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", preventGesture);
      el.removeEventListener("gesturechange", preventGesture);
    };
  }, []);

  return (
    <div
      ref={setRefs}
      className={`chapter-view-body${className ? ` ${className}` : ""}`}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
      onClick={onClick}
    >
      {children}
    </div>
  );
}

/** 列表底部的「新建一话」投放区：拖拽时显示，拖入空白区域或悬停未分组片刻后高亮。 */
function NewChapterZone({ name, armed }: { name: string; armed: boolean }) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: NEW_CHAPTER_DROP_ID });
  const hot = isOver || armed;
  return (
    <div
      ref={setNodeRef}
      className={`cv-new-chapter${hot ? " armed" : ""}${isOver ? " over" : ""}`}
    >
      <span className="cv-new-icon" aria-hidden="true">
        <PlusIcon size={16} />
      </span>
      <div className="cv-new-text">
        <span className="cv-new-title">
          {hot ? t("松开新建「{{name}}」", { name }) : t("拖到此处新建一话")}
        </span>
        <span className="cv-new-hint">
          {t("也可在「未分组」上悬停片刻触发新建")}
        </span>
      </div>
    </div>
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
          {t("松开移入目标话、调整顺序或新建一话")}
        </span>
      </div>
    );
  }
  return <SingleDragPreview page={state.page} label={state.label} />;
}

/** 话排序拖拽浮层：显示话名与页数。 */
function ChapterDragPreview({ name, count }: { name: string; count: number }) {
  const t = useT();
  return (
    <div className="chapter-drag-preview">
      <GripIcon />
      <span className="cg-name">{name}</span>
      <span className="cg-count">{t("{{n}} 页", { n: count })}</span>
    </div>
  );
}

/** 分话视图：按话分组展示页面，支持查看大图、删除/重命名、勾选建话、拖拽排序与新建话、导出。 */
export default function ChapterView({
  task,
  busy,
  selectMode,
  selectedPaths,
  onSelectionChange,
  onExitSelectMode,
  onMovePages,
  onReorderPages,
  onReorderChapters,
  onSortChaptersByName,
  onSetChapterNumbering,
  onRemovePage,
  onRenamePage,
  onCropPage,
  onCreateChapterFromDrag,
  onCreateEmptyChapter,
  pendingRenameId,
  onPendingRenameConsumed,
  viewerScope,
  onRenameChapter,
  onRemoveChapter,
  onExportChapter,
  onExportAllChapters,
  onMergeChapters,
  onStartSelect,
  zoom = 1,
  onZoomStep,
  chapterNoBookPrefix,
  onToggleChapterNoBookPrefix,
}: ChapterViewProps) {
  const t = useT();
  const { pages, chapters } = task;
  // 直接选择：分话视图下点击缩略图即可选中；选择模式或已有选中页时进入选择操作状态
  const selecting = pages.length > 0 && (selectMode || selectedPaths.size > 0);

  const indexMap = useMemo(
    () => new Map(pages.map((p, i) => [p.path, i])),
    [pages],
  );
  const pageByPath = useMemo(
    () => new Map(pages.map((p) => [p.path, p])),
    [pages],
  );
  const pagePathSet = useMemo(() => new Set(pages.map((p) => p.path)), [pages]);
  const unassigned = useMemo(() => unassignedPages(pages, chapters), [pages, chapters]);
  const assignedCount = pages.length - unassigned.length;
  const hasExportableChapter = useMemo(
    () => chapters.some((c) => pagesOfChapter(pages, c).length > 0),
    [chapters, pages],
  );

  const ownerByPath = useMemo(() => {
    const owners = new Map<string, string>();
    for (const chapter of chapters) {
      for (const path of chapter.paths) owners.set(path, chapter.id);
    }
    return owners;
  }, [chapters]);
  const ownerNameByPath = useMemo(() => {
    const names = new Map<string, string>();
    for (const chapter of chapters) {
      const displayName = chapterDisplayName(chapters, chapter);
      for (const path of chapter.paths) names.set(path, displayName);
    }
    return names;
  }, [chapters]);

  /** 是否已为全部话启用序号前缀（添加/移除统一作用于全部话） */
  const numberingEnabled = useMemo(() => hasChapterNumbering(chapters), [chapters]);

  /** 话排序拖拽会话：记录被拖动的话 id（与页面拖拽状态互斥） */
  const [chapterDrag, setChapterDrag] = useState<{ id: string } | null>(null);
  const nextChapterName = useMemo(() => defaultChapterName(chapters), [chapters]);
  /** 话排序的 sortable 项 id（仅包含已分话；未分组固定在末尾不参与排序） */
  const chapterSortItems = useMemo(
    () => chapters.map((c) => chapterSortId(c.id)),
    [chapters],
  );
  /** 当前正在拖动排序的话（用于拖拽浮层预览） */
  const draggingChapter = chapterDrag
    ? chapters.find((c) => c.id === chapterDrag.id) ?? null
    : null;

  // 分话视图当前显示顺序：各话内按整本页序，最后是未分组；用于 Shift 连选与整组拖拽
  const displayOrder = useMemo(() => {
    const order: string[] = [];
    for (const chapter of chapters) {
      for (const page of pagesOfChapter(pages, chapter)) order.push(page.path);
    }
    for (const page of unassigned) order.push(page.path);
    return order;
  }, [pages, chapters, unassigned]);
  // Shift 连选锚点（按分话视图显示顺序）
  const anchorRef = useRef<number | null>(null);
  useEffect(() => {
    anchorRef.current = null;
  }, [task.id]);
  useEffect(() => {
    if (selectedPaths.size === 0) anchorRef.current = null;
  }, [selectedPaths.size]);

  /**
   * 直接点击选择：普通单击切换勾选（未选加入、已选取消，全选后可逐张排除）；
   * Ctrl/⌘ 单击清空后仅选此页；Shift 点击从锚点连选到当前页；锚点随每次点击更新。
   */
  const handleThumbSelect = useCallback(
    (path: string, shiftKey: boolean, exclusiveKey: boolean) => {
      const { next, nextAnchor } = nextChapterSelection({
        selected: selectedPaths,
        displayOrder,
        path,
        shiftKey,
        exclusiveKey,
        anchor: anchorRef.current,
      });
      anchorRef.current = nextAnchor;
      onSelectionChange(next);
    },
    [selectedPaths, displayOrder, onSelectionChange],
  );

  /** 按话全选 / 取消本话已选页面：在现有勾选集合上只增减本话路径，不影响其他话。 */
  const handleToggleGroupSelection = useCallback(
    (paths: string[], shouldSelect: boolean) => {
      onSelectionChange(
        toggleChapterGroupSelection(selectedPaths, paths, shouldSelect),
      );
    },
    [selectedPaths, onSelectionChange],
  );

  /** 点击列表空白（非缩略图/控件）清空当前选择 */
  const handleBodyClick = (e: ReactMouseEvent<HTMLElement>) => {
    if (selectedPaths.size === 0 || busy) return;
    const target = e.target as HTMLElement;
    if (
      target.closest(
        "button, input, textarea, [contenteditable='true'], [data-page-path]",
      )
    ) {
      return;
    }
    onSelectionChange(new Set());
  };

  // Esc：清空当前选择并退出选择模式（弹窗 / 查看器 / 右键菜单打开时由它们自行处理）
  useEffect(() => {
    if (!selectMode && selectedPaths.size === 0) return;
    const onKey = (e: WindowKeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector(".modal-overlay, .viewer-overlay, .ctx-menu")) return;
      e.preventDefault();
      onSelectionChange(new Set());
      if (selectMode) onExitSelectMode();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectMode, selectedPaths.size, onSelectionChange, onExitSelectMode]);

  // 按路径解析到整本页序的下标后复用 App 的删除/重命名逻辑（支持撤销、话归属同步）
  const handleRemovePath = useCallback(
    (path: string) => {
      const idx = indexMap.get(path);
      if (idx !== undefined) onRemovePage(idx);
    },
    [indexMap, onRemovePage],
  );
  const handleRenamePath = useCallback(
    (path: string, newStem: string) => {
      const idx = indexMap.get(path);
      if (idx !== undefined) onRenamePage(idx, newStem);
    },
    [indexMap, onRenamePage],
  );

  // 查看大图状态：记录来源组（chapter id / null = 未分组）与当前页路径
  const [preview, setPreview] = useState<{ groupId: string | null; path: string } | null>(
    null,
  );
  const openViewer = useCallback((groupId: string | null, path: string) => {
    setPreview({ groupId, path });
  }, []);
  useEffect(() => {
    setPreview((prev) => {
      if (!prev) return prev;
      return pagePathSet.has(prev.path) ? prev : null;
    });
  }, [pagePathSet]);
  useEffect(() => {
    setPreview(null);
  }, [task.id]);

  const viewerPages = useMemo(() => {
    if (!preview) return null;
    if (viewerScope === "book") return pages;
    if (preview.groupId !== null) {
      const chapter = chapters.find((c) => c.id === preview.groupId);
      return chapter ? pagesOfChapter(pages, chapter) : null;
    }
    return unassigned;
  }, [preview, viewerScope, pages, chapters, unassigned]);
  const viewerIndex = useMemo(() => {
    if (!preview || !viewerPages) return -1;
    return viewerPages.findIndex((p) => p.path === preview.path);
  }, [preview, viewerPages]);
  const viewerPage =
    preview && viewerPages && viewerIndex >= 0 ? viewerPages[viewerIndex] : null;

  const handleViewerIndexChange = (nextIndex: number) => {
    const target = viewerPages?.[nextIndex];
    if (!target) return;
    setPreview({ groupId: ownerByPath.get(target.path) ?? null, path: target.path });
  };

  /** 查看器内删除当前页：先算出下一张再删除，视图停在原位（原下一张），删完关闭。 */
  const handleViewerRemove = (idx: number) => {
    if (!preview || !viewerPages) return;
    const removed = viewerPages[idx];
    if (!removed) return;
    const globalIdx = indexMap.get(removed.path);
    if (globalIdx === undefined) return;
    const remaining = viewerPages.length - 1;
    if (remaining <= 0) {
      setPreview(null);
      onRemovePage(globalIdx);
      return;
    }
    const nextPage =
      idx < viewerPages.length - 1 ? viewerPages[idx + 1] : viewerPages[idx - 1];
    setPreview({ groupId: preview.groupId, path: nextPage.path });
    onRemovePage(globalIdx);
  };

  const handleViewerCrop = (
    localIndex: number,
    crop: CropRect | null,
    scope: CropScope,
  ) => {
    const target = viewerPages?.[localIndex];
    if (!target) return;
    const globalIdx = indexMap.get(target.path);
    if (globalIdx === undefined) return;
    onCropPage(globalIdx, crop, scope);
  };

  // 拖拽状态
  const [dragState, setDragState] = useState<DragState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [dropSide, setDropSide] = useState<DropSide>("before");
  const dropSideRef = useRef<DropSide>("before");
  /** 悬停已确认的目标 id：话分组（松手移入）或未分组/列表空白（松手新建）；其余目标直接判定 */
  const [armedId, setArmedId] = useState<string | null>(null);
  const lastDragEndRef = useRef(0);

  useEffect(() => {
    dragStateRef.current = null;
    setDragState(null);
    setChapterDrag(null);
    setOverId(null);
    setArmedId(null);
    dropSideRef.current = "before";
    setDropSide("before");
  }, [task.id, selectMode]);

  const shouldIgnoreClick = useCallback(
    () => performance.now() - lastDragEndRef.current < 250,
    [],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
  );

  // 指针命中优先级：页面缩略图 > 新建投放区（底部/空状态卡片）> 话分组/未分组 > 列表空白背景。
  // 话排序拖拽与页面拖拽共用 DndContext，按 active id 前缀隔离各自的可投放目标。
  const collisionDetection = useCallback<CollisionDetection>(
    (args) => {
      const chapterSorting = String(args.active.id).startsWith(CHAPTER_SORT_PREFIX);
      const hits = pointerWithin(args).filter((h) => {
        const id = String(h.id);
        return chapterSorting
          ? id.startsWith(CHAPTER_SORT_PREFIX)
          : !id.startsWith(CHAPTER_SORT_PREFIX);
      });
      if (hits.length === 0) return [];
      if (chapterSorting) return [hits[0]];
      const pageHit = hits.find((h) => pagePathSet.has(String(h.id)));
      if (pageHit) return [pageHit];
      const newHit = hits.find(
        (h) => h.id === NEW_CHAPTER_DROP_ID || h.id === EMPTY_STATE_DROP_ID,
      );
      if (newHit) return [newHit];
      const groupHit = hits.find(
        (h) =>
          h.id === UNASSIGNED_DROP_ID || String(h.id).startsWith(CHAPTER_DROP_PREFIX),
      );
      if (groupHit) return [groupHit];
      const bodyHit = hits.find((h) => h.id === CHAPTER_BODY_DROP_ID);
      return bodyHit ? [bodyHit] : hits;
    },
    [pagePathSet],
  );

  const handleDragStart = (event: DragStartEvent) => {
    const activeId = String(event.active.id);
    // 话排序拖拽：不进入页面拖拽状态（不显示页面投放提示与新建话区）
    if (activeId.startsWith(CHAPTER_SORT_PREFIX)) {
      const chapterId = activeId.slice(CHAPTER_SORT_PREFIX.length);
      dragStateRef.current = null;
      setDragState(null);
      setChapterDrag({ id: chapterId });
      setOverId(null);
      setArmedId(null);
      dropSideRef.current = "before";
      setDropSide("before");
      return;
    }
    const path = activeId;
    const fromSelection = selectedPaths.has(path);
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
    setArmedId(null);
    dropSideRef.current = "before";
    setDropSide("before");
  };

  const handleDragOver = (event: DragOverEvent) => {
    // 话排序拖拽不处理页面移入/新建目标
    if (String(event.active.id).startsWith(CHAPTER_SORT_PREFIX)) return;
    const id = event.over ? String(event.over.id) : null;
    setOverId(id);
    if (id && pagePathSet.has(id)) {
      const rect = event.over?.rect;
      const activator = event.activatorEvent as { clientX?: number } | null;
      const px =
        typeof activator?.clientX === "number"
          ? activator.clientX + event.delta.x
          : null;
      let side: DropSide = "before";
      if (px !== null && rect) {
        side = px >= rect.left + rect.width / 2 ? "after" : "before";
      }
      dropSideRef.current = side;
      setDropSide(side);
    }
  };

  // 悬停确认：在未分组/列表空白上停留片刻 → 松开新建；在已有话上停留片刻 → 松开移入。
  // 离开目标、切换到页面缩略图或拖拽结束即复位；同组目标（无归属变化）不确认。
  useEffect(() => {
    if (!dragState || !overId) {
      setArmedId(null);
      return;
    }
    let candidate: string | null = null;
    if (overId === UNASSIGNED_DROP_ID || overId === CHAPTER_BODY_DROP_ID) {
      candidate = overId;
    } else if (overId.startsWith(CHAPTER_DROP_PREFIX)) {
      const id = overId.slice(CHAPTER_DROP_PREFIX.length);
      const noop = dragState.paths.every((p) => ownerByPath.get(p) === id);
      if (!noop) candidate = overId;
    }
    if (!candidate) {
      setArmedId(null);
      return;
    }
    setArmedId(null);
    const timer = window.setTimeout(() => setArmedId(candidate), HOVER_ARM_MS);
    return () => window.clearTimeout(timer);
  }, [dragState, overId, ownerByPath]);

  const finishDrag = () => {
    lastDragEndRef.current = performance.now();
    const state = dragStateRef.current;
    dragStateRef.current = null;
    setDragState(null);
    setOverId(null);
    setArmedId(null);
    return state;
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const activeKey = String(event.active.id);
    // 话排序拖拽结束：落在另一话上时调整话顺序（自动重命名与撤销由上层处理）
    if (activeKey.startsWith(CHAPTER_SORT_PREFIX)) {
      finishDrag();
      setChapterDrag(null);
      const overKey = event.over ? String(event.over.id) : null;
      if (!overKey || !overKey.startsWith(CHAPTER_SORT_PREFIX)) return;
      const activeChapterId = activeKey.slice(CHAPTER_SORT_PREFIX.length);
      const overChapterId = overKey.slice(CHAPTER_SORT_PREFIX.length);
      if (activeChapterId !== overChapterId) {
        onReorderChapters(activeChapterId, overChapterId);
      }
      return;
    }
    const state = finishDrag();
    if (!state) return;
    // 整组拖拽结束后清空勾选，仍停留在分话视图
    if (state.fromSelection) onSelectionChange(new Set());
    const overKey = event.over ? String(event.over.id) : null;
    if (!overKey) return;

    // 拖到新建投放区（底部/空状态卡片直接触发；未分组/列表空白需悬停确认）→ 默认话名建话并自动改名
    if (
      overKey === NEW_CHAPTER_DROP_ID ||
      overKey === EMPTY_STATE_DROP_ID ||
      (overKey === UNASSIGNED_DROP_ID && armedId === UNASSIGNED_DROP_ID) ||
      (overKey === CHAPTER_BODY_DROP_ID && armedId === CHAPTER_BODY_DROP_ID)
    ) {
      onCreateChapterFromDrag(nextChapterName, state.paths);
      return;
    }

    // 列表空白处未悬停确认：松手取消，不做变化
    if (overKey === CHAPTER_BODY_DROP_ID) return;

    if (overKey === UNASSIGNED_DROP_ID) {
      onMovePages(state.paths, { type: "unassigned" });
      return;
    }

    if (overKey.startsWith(CHAPTER_DROP_PREFIX)) {
      const id = overKey.slice(CHAPTER_DROP_PREFIX.length);
      onMovePages(state.paths, { type: "chapter", id });
      return;
    }

    // 落在页缩略图上：同组为组内排序，跨组为移入目标组并按落点插入
    if (!pagePathSet.has(overKey) || state.paths.includes(overKey)) return;
    const overOwner = ownerByPath.get(overKey) ?? null;
    const sameGroup = state.paths.every(
      (p) => (ownerByPath.get(p) ?? null) === overOwner,
    );
    if (sameGroup) {
      const memberPaths = overOwner
        ? chapters.find((c) => c.id === overOwner)?.paths ?? []
        : unassigned.map((p) => p.path);
      const nextPages = reorderGroupPages(
        pages,
        memberPaths,
        state.paths,
        overKey,
      );
      if (nextPages) onReorderPages(nextPages);
      return;
    }
    const target: ChapterMoveTarget = overOwner
      ? { type: "chapter", id: overOwner }
      : { type: "unassigned" };
    const nextPages = movePagesNearTarget(pages, state.paths, overKey, dropSideRef.current);
    onMovePages(state.paths, target, nextPages ?? undefined);
  };

  const handleDragCancel = () => {
    setChapterDrag(null);
    finishDrag();
  };

  // 合并话弹窗当前目标话（右键「合并话…」打开）；切换任务时关闭避免残留旧任务的话
  const [mergeTargetId, setMergeTargetId] = useState<string | null>(null);
  useEffect(() => {
    setMergeTargetId(null);
  }, [task.id]);
  const mergeTarget =
    mergeTargetId !== null
      ? chapters.find((c) => c.id === mergeTargetId) ?? null
      : null;

  // ---------- 右键菜单：图片支持添加到话 / 移出话 / 新建话并移入；空白与头部保留新建空话 ----------
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [submenuOpen, setSubmenuOpen] = useState(false);
  const [submenuQuery, setSubmenuQuery] = useState("");
  const [submenuSide, setSubmenuSide] = useState<"right" | "left">("right");
  const [submenuShift, setSubmenuShift] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuHostRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const submenuTriggerRef = useRef<HTMLButtonElement>(null);
  const firstSubmenuItemRef = useRef<HTMLButtonElement>(null);
  const submenuSearchRef = useRef<HTMLInputElement>(null);
  /** 子菜单延迟收起定时器（指针离开宿主后宽限一小段时间，期间回到子菜单则不收起） */
  const submenuLeaveTimerRef = useRef<number | null>(null);
  /** 用户是否已在子菜单内按下指针（点击搜索框）：是则指针移开、焦点仍在子菜单时保持展开 */
  const submenuInteractedRef = useRef(false);
  /** 最近一次在菜单内按下指针的时刻（ms）：用于忽略点击输入框时 WebView 露显光标触发的瞬时滚动 */
  const menuPointerDownAtRef = useRef(-Infinity);

  // 操作集合：选择模式且有勾选时，任意位置（已选页/未选页/话头部/空白）均操作全部已选页；
  // 否则只操作右键命中的单页；未命中图片时为空白集合。
  const menuPaths = useMemo(
    () =>
      menu
        ? resolveContextPaths(
            menu.pagePath,
            selecting,
            selectedPaths,
            displayOrder,
          )
        : [],
    [menu, selecting, selectedPaths, displayOrder],
  );
  const menuTargetOptions = useMemo(
    () =>
      availableMoveTargets(chapters, menuPaths, ownerByPath).map((chapter) => ({
        chapter,
        count: pagesOfChapter(pages, chapter).length,
      })),
    [chapters, menuPaths, pages, ownerByPath],
  );
  // 子菜单搜索：按显示话名筛选目标话，保持原话顺序
  const menuFilteredOptions = useMemo(
    () =>
      filterChapterTargets(menuTargetOptions, submenuQuery, ({ chapter }) =>
        chapterDisplayName(chapters, chapter),
      ),
    [menuTargetOptions, submenuQuery, chapters],
  );
  const menuCanRemove = useMemo(
    () => hasChapterOwnership(menuPaths, ownerByPath),
    [menuPaths, ownerByPath],
  );
  /** 操作是否批量作用于当前选择（批量操作后清空勾选并保留选择模式） */
  const menuFromSelection =
    selecting && selectedPaths.size > 0 && menuPaths.length > 0;
  const menuChapter = menu?.chapterId
    ? chapters.find((c) => c.id === menu.chapterId) ?? null
    : null;
  const menuChapterIndex = menuChapter
    ? chapters.findIndex((c) => c.id === menuChapter.id)
    : -1;
  /** 菜单类型：有操作页面 → 页面操作菜单；命中话头部 → 话操作菜单；其余 → 空白菜单 */
  const menuMode: "page" | "chapter" | "blank" =
    menuPaths.length > 0 ? "page" : menuChapter ? "chapter" : "blank";

  /** 清理子菜单延迟收起定时器 */
  const cancelSubmenuClose = useCallback(() => {
    if (submenuLeaveTimerRef.current !== null) {
      window.clearTimeout(submenuLeaveTimerRef.current);
      submenuLeaveTimerRef.current = null;
    }
  }, []);

  const closeMenu = useCallback(() => {
    cancelSubmenuClose();
    submenuInteractedRef.current = false;
    setMenu(null);
    setSubmenuOpen(false);
    setSubmenuQuery("");
    setSubmenuShift(0);
  }, [cancelSubmenuClose]);

  const closeSubmenu = useCallback(() => {
    cancelSubmenuClose();
    submenuInteractedRef.current = false;
    setSubmenuOpen(false);
    setSubmenuQuery("");
    setSubmenuShift(0);
  }, [cancelSubmenuClose]);

  /**
   * 指针离开「添加到话」子菜单时延迟收起：
   * - 宽限 180ms，指针短暂滑过菜单缝隙或点击时不会立刻把子菜单关掉；
   * - 用户已点击子菜单内搜索框且焦点仍在子菜单内（正在输入筛选）时保持展开，不打断输入。
   */
  const scheduleCloseSubmenu = useCallback(() => {
    cancelSubmenuClose();
    submenuLeaveTimerRef.current = window.setTimeout(() => {
      submenuLeaveTimerRef.current = null;
      if (
        submenuInteractedRef.current &&
        submenuRef.current?.contains(document.activeElement)
      ) {
        return;
      }
      closeSubmenu();
    }, 180);
  }, [cancelSubmenuClose, closeSubmenu]);

  // 卸载时清理延迟收起定时器，避免对已卸载组件调用状态更新
  useEffect(() => cancelSubmenuClose, [cancelSubmenuClose]);

  const openMenu = useCallback(
    (x: number, y: number, target: MenuTarget) => {
      if (busy) return;
      const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
      const vh = typeof window !== "undefined" ? window.innerHeight : 768;
      const width = CONTEXT_MENU_WIDTH;
      const opensPageMenu =
        (selecting && selectedPaths.size > 0) || target.kind === "page";
      const height = opensPageMenu
        ? CONTEXT_MENU_HEIGHT_PAGE
        : target.kind === "chapter"
          ? CONTEXT_MENU_HEIGHT_CHAPTER
          : CONTEXT_MENU_HEIGHT_BLANK;
      cancelSubmenuClose();
      setSubmenuOpen(false);
      setSubmenuQuery("");
      setSubmenuSide("right");
      setSubmenuShift(0);
      setMenu({
        x: Math.max(
          CONTEXT_MENU_MARGIN,
          Math.min(x, vw - width - CONTEXT_MENU_MARGIN),
        ),
        y: Math.max(
          CONTEXT_MENU_MARGIN,
          Math.min(y, vh - height - CONTEXT_MENU_MARGIN),
        ),
        pagePath: target.kind === "page" ? target.pagePath : null,
        chapterId: target.kind === "chapter" ? target.chapterId : null,
      });
    },
    [busy, selecting, selectedPaths, cancelSubmenuClose],
  );

  // 解析事件目标：图片 / 话头部 / 空白；undefined 表示不处理
  // （按钮/输入框，或选择模式尚未勾选任何页时的话头部与空白）
  const resolveMenuTarget = (
    target: HTMLElement | null,
  ): MenuTarget | undefined => {
    if (!target) return undefined;
    if (target.closest("button, input, textarea, [contenteditable='true']")) {
      return undefined;
    }
    const thumb = target.closest<HTMLElement>("[data-page-path]");
    const pagePath = thumb?.dataset.pagePath ?? null;
    if (pagePath) {
      return pagePathSet.has(pagePath) ? { kind: "page", pagePath } : undefined;
    }
    if (selecting && selectedPaths.size === 0) return undefined;
    const chapterId =
      target.closest<HTMLElement>("[data-chapter-id]")?.dataset.chapterId ?? null;
    if (chapterId) return { kind: "chapter", chapterId };
    return { kind: "blank" };
  };

  const handleContextMenu = (e: ReactMouseEvent<HTMLElement>) => {
    if (busy || dragStateRef.current || chapterDrag) return;
    const resolved = resolveMenuTarget(e.target as HTMLElement | null);
    if (resolved === undefined) return;
    e.preventDefault();
    openMenu(e.clientX, e.clientY, resolved);
  };

  const handleMenuKey = (e: KeyboardEvent<HTMLElement>) => {
    if (busy || dragStateRef.current || chapterDrag) return;
    if (e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
    const target = e.target as HTMLElement | null;
    const resolved = resolveMenuTarget(target);
    if (resolved === undefined) return;
    e.preventDefault();
    const rect = target?.getBoundingClientRect?.();
    openMenu(rect ? rect.left + 12 : 24, rect ? rect.bottom + 4 : 24, resolved);
  };

  // 菜单打开时聚焦第一个可用项，键盘可直接操作
  useEffect(() => {
    if (!menu) return;
    menuRef.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      ?.focus();
  }, [menu]);

  // 子菜单展开后自动聚焦搜索框，打开即可直接输入筛选
  useEffect(() => {
    if (submenuOpen) {
      // 程序化聚焦同样可能让 WebView 为露显光标滚动外层容器：记录时刻供滚动收起判定忽略
      menuPointerDownAtRef.current = performance.now();
      submenuSearchRef.current?.focus();
    }
  }, [submenuOpen]);

  // 子菜单展开后测量视口边缘：右侧/底部不足时翻到左侧或向上平移
  useEffect(() => {
    if (!submenuOpen) return;
    const host = submenuHostRef.current;
    const sub = submenuRef.current;
    if (!host || !sub || typeof window === "undefined") return;
    const hostRect = host.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const side: "right" | "left" =
      hostRect.right + CONTEXT_SUBMENU_WIDTH + CONTEXT_MENU_MARGIN > vw
        ? "left"
        : "right";
    if (side !== submenuSide) setSubmenuSide(side);
    const desiredTop = hostRect.top - 5;
    const maxTop = vh - CONTEXT_MENU_MARGIN - sub.offsetHeight;
    const actualTop = Math.max(CONTEXT_MENU_MARGIN, Math.min(desiredTop, maxTop));
    setSubmenuShift(desiredTop - actualTop);
  }, [submenuOpen, submenuSide, menuFilteredOptions.length]);

  // 菜单关闭：点击外部、Esc（先收子菜单）、Tab、滚动、缩放、失焦；任务/选择模式/忙碌/页面被删时收起
  useEffect(() => {
    closeMenu();
  }, [task.id, selectMode, busy, pagePathSet, closeMenu]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: WindowPointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".ctx-menu")) {
        // 记录菜单内按下时刻：点击搜索框时 WebView 可能为露显光标滚动外层容器，
        // 紧随其后的滚动不是用户滚动菜单外内容，不应据此收起菜单
        menuPointerDownAtRef.current = performance.now();
        return;
      }
      closeMenu();
    };
    const onKeyDown = (e: WindowKeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (submenuOpen) {
          closeSubmenu();
          submenuTriggerRef.current?.focus();
        } else {
          closeMenu();
        }
      } else if (e.key === "Tab") {
        closeMenu();
      }
    };
    const onResize = () => closeMenu();
    // 聚焦输入框 / 切换输入法时 WebView 可能派发瞬时的 window blur：
    // 下一轮事件循环确认文档确实失焦后才收起，避免点击搜索框时弹窗被误关
    let blurTimer: number | null = null;
    const onWindowBlur = () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(() => {
        blurTimer = null;
        if (typeof document !== "undefined" && document.hasFocus()) return;
        closeMenu();
      }, 0);
    };
    // scroll 不冒泡但在捕获阶段会到达 window，需区分菜单内部滚动（子菜单滚轮/滚动条）与外部滚动
    const onScroll = (e: Event) => {
      if (performance.now() - menuPointerDownAtRef.current < 500) return;
      if (!shouldDismissMenuOnScroll(e.target)) return;
      closeMenu();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      if (blurTimer !== null) window.clearTimeout(blurTimer);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [menu, submenuOpen, closeMenu, closeSubmenu]);

  const applyMoveToChapter = (chapterId: string) => {
    const paths = menuPaths;
    const fromSelection = menuFromSelection;
    closeMenu();
    if (paths.length === 0) return;
    onMovePages(paths, { type: "chapter", id: chapterId });
    // 批量操作后清空勾选并保留选择模式
    if (fromSelection) onSelectionChange(new Set());
  };

  const applyRemoveFromChapters = () => {
    const paths = menuPaths;
    const fromSelection = menuFromSelection;
    closeMenu();
    if (paths.length === 0) return;
    onMovePages(paths, { type: "unassigned" });
    if (fromSelection) onSelectionChange(new Set());
  };

  const applyNewChapterWithPages = () => {
    const paths = menuPaths;
    const fromSelection = menuFromSelection;
    closeMenu();
    if (paths.length === 0) return;
    onCreateChapterFromDrag(nextChapterName, paths);
    if (fromSelection) {
      // 退出选择模式并清空勾选，让新话自动进入话名编辑
      onExitSelectMode();
    }
  };

  /** 话操作菜单「上移 / 下移」：与相邻话交换位置，交由上层做自动重命名与撤销 */
  const handleMoveChapter = (id: string, dir: -1 | 1) => {
    const idx = chapters.findIndex((c) => c.id === id);
    const neighbor = idx >= 0 ? chapters[idx + dir] : undefined;
    closeMenu();
    if (!neighbor) return;
    onReorderChapters(id, neighbor.id);
  };

  const openSubmenu = () => {
    if (menuTargetOptions.length === 0) return;
    cancelSubmenuClose();
    submenuInteractedRef.current = false;
    setSubmenuQuery("");
    setSubmenuShift(0);
    setSubmenuOpen(true);
  };

  /** 搜索框方向键：↓/↑ 进入筛选结果列表（首项/末项） */
  const handleSubmenuSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = Array.from(
        submenuRef.current?.querySelectorAll<HTMLButtonElement>(
          ".ctx-submenu-list > [role='menuitem']:not(:disabled)",
        ) ?? [],
      );
      if (items.length === 0) return;
      (e.key === "ArrowDown" ? items[0] : items[items.length - 1]).focus();
    } else if (e.key === "Enter") {
      // 输入法组词中的回车不触发选择
      if (e.nativeEvent.isComposing) return;
      e.preventDefault();
      const first = menuFilteredOptions[0];
      if (first) applyMoveToChapter(first.chapter.id);
    }
  };

  const moveMenuFocus = (current: HTMLElement, dir: 1 | -1) => {
    const menuEl = current.closest<HTMLElement>('[role="menu"]');
    if (!menuEl) return;
    const items = Array.from(
      menuEl.querySelectorAll<HTMLButtonElement>(
        ':scope > [role="menuitem"], :scope > .ctx-submenu-host > [role="menuitem"], :scope > .ctx-submenu-list > [role="menuitem"]',
      ),
    ).filter((el) => !el.disabled);
    if (items.length === 0) return;
    const idx = items.indexOf(current as HTMLButtonElement);
    const next = items[(idx + dir + items.length) % items.length];
    next?.focus();
  };

  const handleMenuItemKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const item = e.currentTarget;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!item.closest(".ctx-submenu") && submenuOpen) closeSubmenu();
      moveMenuFocus(item, e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "ArrowRight") {
      if (item.getAttribute("aria-haspopup") !== "menu") return;
      e.preventDefault();
      if (menuTargetOptions.length === 0) return;
      if (submenuOpen) {
        firstSubmenuItemRef.current?.focus();
      } else {
        setSubmenuQuery("");
        setSubmenuSide("right");
        setSubmenuShift(0);
        setSubmenuOpen(true);
      }
    } else if (e.key === "ArrowLeft" && item.closest(".ctx-submenu")) {
      e.preventDefault();
      e.stopPropagation();
      closeSubmenu();
      submenuTriggerRef.current?.focus();
    }
  };

  // 悬停目标提示：高亮由 useDroppable 的 isOver 驱动，文案按是否已悬停确认区分
  const dropInfo = useMemo<DropInfo | null>(() => {
    if (!dragState || !overId) return null;
    if (overId === UNASSIGNED_DROP_ID) {
      if (armedId === UNASSIGNED_DROP_ID) {
        return {
          noop: false,
          text: t("松开新建「{{name}}」", { name: nextChapterName }),
        };
      }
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
      const displayName = chapterDisplayName(chapters, chapter);
      const noop = dragState.paths.every((p) => ownerByPath.get(p) === id);
      if (noop) {
        return {
          noop: true,
          text: t("已在「{{name}}」，松开无变化", { name: displayName }),
        };
      }
      return {
        noop: false,
        text:
          armedId === overId
            ? t("已悬停确认 · 松开移入「{{name}}」", { name: displayName })
            : t("松开移入「{{name}}」", { name: displayName }),
      };
    }
    return null;
  }, [dragState, overId, armedId, nextChapterName, ownerByPath, chapters, t]);

  const dragPaths = useMemo(
    () => new Set(dragState?.paths ?? []),
    [dragState],
  );

  // 按名称排序的下一次方向：首次正序（A→Z），再次点击切换倒序（Z→A）；切换任务重置
  const [chapterSortDir, setChapterSortDir] = useState<"asc" | "desc">("asc");
  useEffect(() => {
    setChapterSortDir("asc");
  }, [task.id]);

  // 分话收起状态：仅当前会话按任务保留；切换任务后恢复全部展开（不持久化）
  const [collapsedChapters, setCollapsedChapters] = useState<Set<string>>(
    () => new Set(),
  );
  useEffect(() => {
    setCollapsedChapters(new Set());
  }, [task.id]);
  const toggleChapterCollapsed = useCallback((id: string) => {
    setCollapsedChapters((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const { allCollapsed, canCollapseAll, canExpandAll } = useMemo(
    () => chapterCollapseAvailability(chapters, collapsedChapters),
    [chapters, collapsedChapters],
  );
  const applyAllCollapsed = useCallback(
    (shouldCollapse: boolean) => {
      setCollapsedChapters((prev) =>
        setAllChaptersCollapsed(chapters, prev, shouldCollapse),
      );
    },
    [chapters],
  );
  const toggleAllCollapsed = () => applyAllCollapsed(!allCollapsed);

  // 悬停在某个页缩略图上时的插入位置提示（同组排序 / 跨组前后）
  const overThumb = useMemo(() => {
    if (
      !dragState ||
      !overId ||
      !pagePathSet.has(overId) ||
      dragState.paths.includes(overId)
    ) {
      return null;
    }
    const overOwner = ownerByPath.get(overId) ?? null;
    const sameGroup = dragState.paths.every(
      (p) => (ownerByPath.get(p) ?? null) === overOwner,
    );
    const cls = sameGroup
      ? "sort-over"
      : dropSide === "before"
        ? "drop-before"
        : "drop-after";
    return cls ? { path: overId, cls } : null;
  }, [dragState, overId, pagePathSet, ownerByPath, dropSide]);

  // 缩放：按档位等比缩放网格最小列宽、字号与操作按钮尺寸（CSS 自定义属性注入）
  const zoomScale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const zoomStyle: CSSProperties & Record<`--${string}`, string> = {
    "--cg-col-min": `${96 * zoomScale}px`,
    "--cg-font": `${10.5 * zoomScale}px`,
    "--cg-act-size": `${24 * zoomScale}px`,
  };

  /** 话头部与空白右键菜单共用的「全部收起 / 全部展开」选项，禁用态与工具条共用同一状态 */
  const collapseMenuItems = (
    <>
      <div className="ctx-menu-sep" role="separator" />
      <button
        type="button"
        role="menuitem"
        className="ctx-menu-item"
        disabled={busy || selecting || !canCollapseAll}
        title={t("收起全部话的缩略图，只保留话头部")}
        onClick={() => {
          closeMenu();
          applyAllCollapsed(true);
        }}
        onKeyDown={handleMenuItemKeyDown}
      >
        <span className="ctx-menu-glyph" aria-hidden="true">
          −
        </span>
        <span>{t("全部收起")}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        className="ctx-menu-item"
        disabled={busy || selecting || !canExpandAll}
        title={t("展开全部话的缩略图")}
        onClick={() => {
          closeMenu();
          applyAllCollapsed(false);
        }}
        onKeyDown={handleMenuItemKeyDown}
      >
        <span className="ctx-menu-glyph" aria-hidden="true">
          +
        </span>
        <span>{t("全部展开")}</span>
      </button>
    </>
  );

  return (
    <div className="chapter-view" style={zoomStyle}>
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
              className="btn btn-ghost btn-sm"
              onClick={toggleAllCollapsed}
              disabled={busy || chapters.length === 0}
              title={
                allCollapsed
                  ? t("展开全部话的缩略图")
                  : t("收起全部话的缩略图，只保留话头部")
              }
            >
              {allCollapsed ? t("全部展开") : t("全部收起")}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm cv-sort-btn"
              onClick={() => {
                onSortChaptersByName(chapterSortDir);
                setChapterSortDir(chapterSortDir === "asc" ? "desc" : "asc");
              }}
              disabled={busy || chapters.length < 2}
              title={
                chapters.length < 2
                  ? t("至少需要 2 个话才能按名称排序")
                  : chapterSortDir === "asc"
                    ? t("按话名自然正序整理（数字按大小、忽略大小写）；再次点击切换倒序")
                    : t("按话名自然倒序整理；再次点击切换正序")
              }
            >
              {t("按名称排序")}
              <span className="cv-sort-dir" aria-hidden="true">
                {chapterSortDir === "asc" ? "↑" : "↓"}
              </span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onSetChapterNumbering(!numberingEnabled)}
              disabled={busy || chapters.length === 0}
              title={
                numberingEnabled
                  ? t("移除全部话的序号前缀，原话名不变")
                  : t("按当前排序为全部话添加「1. 原名」前缀，原话名不变")
              }
            >
              {numberingEnabled ? t("移除序号前缀") : t("添加序号前缀")}
            </button>
            <button
              type="button"
              className={`btn btn-ghost btn-sm cv-no-book-btn${chapterNoBookPrefix ? " active" : ""}`}
              onClick={onToggleChapterNoBookPrefix}
              aria-pressed={chapterNoBookPrefix}
              disabled={busy}
              title={
                chapterNoBookPrefix
                  ? t("当前分话导出不带书名前缀：文件名为「话名.cbz」，包内标题同为话名（未分组另存为「未分组.cbz」）；点击恢复带书名")
                  : t("开启后分话导出不带书名前缀：直接以「话名.cbz」导出，包内标题与未分组另存也只保留话名")
              }
            >
              {t("文件名不带书名")}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onExportAllChapters}
              disabled={busy || !hasExportableChapter}
              title={t("每个话导出为一个 CBZ；未分组的页面不会被包含")}
            >
              {t("导出全部话")}
            </button>
          </div>
        )}
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <ChapterBodyDrop
          className={
            overId === CHAPTER_BODY_DROP_ID
              ? armedId === CHAPTER_BODY_DROP_ID
                ? "drop-new-bg armed"
                : "drop-new-bg"
              : ""
          }
          onContextMenu={handleContextMenu}
          onKeyDown={handleMenuKey}
          onClick={handleBodyClick}
          onZoomStep={onZoomStep}
        >
          {!selecting && chapters.length === 0 && (
            <EmptyStateCard
              name={nextChapterName}
              dragging={dragState !== null}
              busy={busy}
              canSelect={pages.length > 0}
              noBookPrefix={chapterNoBookPrefix}
              onStartSelect={onStartSelect}
            />
          )}

          <SortableContext
            items={chapterSortItems}
            strategy={verticalListSortingStrategy}
          >
            {chapters.map((chapter) => (
              <ChapterGroup
                key={chapter.id}
                chapter={chapter}
                displayName={chapterDisplayName(chapters, chapter)}
                colorIndex={chapterColorIndex(chapters, chapter.id)}
                task={task}
                indexMap={indexMap}
                busy={busy}
                selecting={selecting}
                sortDisabled={busy || selecting || chapters.length <= 1}
                selectedPaths={selectedPaths}
                dragPaths={dragPaths}
                dropInfo={dropInfo}
                overThumb={overThumb}
                armed={armedId === chapterDropId(chapter.id)}
                collapsed={collapsedChapters.has(chapter.id)}
                onToggleCollapsed={() => toggleChapterCollapsed(chapter.id)}
                noBookPrefix={chapterNoBookPrefix}
                onToggleNoBookPrefix={onToggleChapterNoBookPrefix}
                onSelect={handleThumbSelect}
                onToggleGroupSelection={handleToggleGroupSelection}
                shouldIgnoreClick={shouldIgnoreClick}
                onOpen={(path) => openViewer(chapter.id, path)}
                onRemove={handleRemovePath}
                onRename={handleRenamePath}
                onRenameChapter={onRenameChapter}
                onRemoveChapter={onRemoveChapter}
                onExportChapter={onExportChapter}
                autoRename={pendingRenameId === chapter.id}
                onAutoRenameConsumed={onPendingRenameConsumed}
              />
            ))}
          </SortableContext>

          <UnassignedGroup
            pages={unassigned}
            indexMap={indexMap}
            busy={busy}
            selecting={selecting}
            selectedPaths={selectedPaths}
            dragPaths={dragPaths}
            dropInfo={dropInfo}
            overThumb={overThumb}
            newChapterArmed={armedId === UNASSIGNED_DROP_ID}
            onCreateEmptyChapter={onCreateEmptyChapter}
            onSelect={handleThumbSelect}
            shouldIgnoreClick={shouldIgnoreClick}
            onOpen={(path) => openViewer(null, path)}
            onRemove={handleRemovePath}
            onRename={handleRenamePath}
          />

          {dragState && (
            <NewChapterZone
              name={nextChapterName}
              armed={
                armedId === UNASSIGNED_DROP_ID || armedId === CHAPTER_BODY_DROP_ID
              }
            />
          )}
        </ChapterBodyDrop>

        <DragOverlay dropAnimation={null} style={DRAG_OVERLAY_STYLE}>
          {dragState ? (
            <DragPreview state={dragState} />
          ) : draggingChapter ? (
            <ChapterDragPreview
              name={chapterDisplayName(chapters, draggingChapter)}
              count={pagesOfChapter(pages, draggingChapter).length}
            />
          ) : null}
        </DragOverlay>
      </DndContext>

      {menu && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              className="ctx-menu"
              role="menu"
              aria-label={
                menuMode === "page"
                  ? t("页面操作")
                  : menuMode === "chapter"
                    ? t("话操作")
                    : t("分话操作")
              }
              style={{ left: menu.x, top: menu.y }}
              onContextMenu={(e) => e.preventDefault()}
            >
              {menuMode === "page" ? (
                <>
                  {menuFromSelection && (
                    <div className="ctx-menu-heading" role="presentation">
                      {t("已选 {{n}} 页", { n: menuPaths.length })}
                    </div>
                  )}
                  <div
                    ref={submenuHostRef}
                    className="ctx-submenu-host"
                    onPointerEnter={cancelSubmenuClose}
                    onPointerLeave={scheduleCloseSubmenu}
                  >
                    <button
                      ref={submenuTriggerRef}
                      type="button"
                      role="menuitem"
                      className="ctx-menu-item ctx-submenu-trigger"
                      aria-haspopup="menu"
                      aria-expanded={submenuOpen}
                      disabled={menuTargetOptions.length === 0}
                      title={
                        menuTargetOptions.length === 0
                          ? t("没有可添加的话")
                          : undefined
                      }
                      onPointerEnter={openSubmenu}
                      onClick={openSubmenu}
                      onKeyDown={handleMenuItemKeyDown}
                    >
                      <span className="ctx-menu-label">{t("添加到话")}</span>
                      <span className="ctx-menu-arrow" aria-hidden="true">
                        ▸
                      </span>
                    </button>
                    {submenuOpen && menuTargetOptions.length > 0 && (
                      <div
                        ref={submenuRef}
                        className={`ctx-submenu${submenuSide === "left" ? " left" : ""}`}
                        role="menu"
                        aria-label={t("添加到话")}
                        style={{ top: -5 - submenuShift }}
                      >
                        <div className="ctx-submenu-search">
                          <span
                            className="ctx-submenu-search-icon"
                            aria-hidden="true"
                          >
                            <svg
                              width="13"
                              height="13"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.1"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <circle cx="11" cy="11" r="7" />
                              <path d="m20 20-3.2-3.2" />
                            </svg>
                          </span>
                          <input
                            ref={submenuSearchRef}
                            type="text"
                            className="ctx-submenu-input"
                            role="searchbox"
                            aria-label={t("搜索话")}
                            placeholder={t("搜索话…")}
                            value={submenuQuery}
                            onPointerDown={() => {
                              submenuInteractedRef.current = true;
                            }}
                            onChange={(e) => setSubmenuQuery(e.target.value)}
                            onKeyDown={handleSubmenuSearchKeyDown}
                            autoComplete="off"
                            spellCheck={false}
                          />
                          {submenuQuery !== "" && (
                            <button
                              type="button"
                              className="ctx-submenu-clear"
                              aria-label={t("清除搜索")}
                              title={t("清除搜索")}
                              onPointerDown={(e) => e.preventDefault()}
                              onClick={() => {
                                setSubmenuQuery("");
                                submenuSearchRef.current?.focus();
                              }}
                            >
                              ×
                            </button>
                          )}
                        </div>
                        <div className="ctx-submenu-list">
                          {menuFilteredOptions.length === 0 ? (
                            <div
                              className="ctx-submenu-empty"
                              role="status"
                            >
                              {t("没有匹配的话")}
                            </div>
                          ) : (
                            menuFilteredOptions.map(({ chapter, count }, idx) => (
                              <button
                                key={chapter.id}
                                ref={
                                  idx === 0 ? firstSubmenuItemRef : undefined
                                }
                                type="button"
                                role="menuitem"
                                className="ctx-menu-item"
                                title={chapterDisplayName(chapters, chapter)}
                                onClick={() => applyMoveToChapter(chapter.id)}
                                onKeyDown={handleMenuItemKeyDown}
                              >
                                <span
                                  className={`cg-dot ch-${chapterColorIndex(
                                    chapters,
                                    chapter.id,
                                  )}`}
                                  aria-hidden="true"
                                />
                                <span className="ctx-submenu-name">
                                  {chapterDisplayName(chapters, chapter)}
                                </span>
                                <span className="ctx-submenu-count">
                                  {t("{{n}} 页", { n: count })}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className="ctx-menu-item"
                    disabled={!menuCanRemove}
                    onClick={applyRemoveFromChapters}
                    onKeyDown={handleMenuItemKeyDown}
                  >
                    <span>{t("移出话（变为未分组）")}</span>
                  </button>
                  <div className="ctx-menu-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="ctx-menu-item"
                    onClick={applyNewChapterWithPages}
                    onKeyDown={handleMenuItemKeyDown}
                  >
                    <PlusIcon size={13} />
                    <span>
                      {menuPaths.length > 1
                        ? t("新建话并移入 {{n}} 页", { n: menuPaths.length })
                        : t("新建话并移入")}
                    </span>
                  </button>
                </>
              ) : menuMode === "chapter" && menuChapter ? (
                <>
                  <div
                    className="ctx-menu-heading"
                    role="presentation"
                    title={chapterDisplayName(chapters, menuChapter)}
                  >
                    {chapterDisplayName(chapters, menuChapter)}
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className="ctx-menu-item"
                    disabled={busy || selecting || menuChapterIndex <= 0}
                    onClick={() => handleMoveChapter(menuChapter.id, -1)}
                    onKeyDown={handleMenuItemKeyDown}
                  >
                    <span className="ctx-menu-glyph" aria-hidden="true">
                      ↑
                    </span>
                    <span>{t("上移")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ctx-menu-item"
                    disabled={
                      busy || selecting || menuChapterIndex >= chapters.length - 1
                    }
                    onClick={() => handleMoveChapter(menuChapter.id, 1)}
                    onKeyDown={handleMenuItemKeyDown}
                  >
                    <span className="ctx-menu-glyph" aria-hidden="true">
                      ↓
                    </span>
                    <span>{t("下移")}</span>
                  </button>
                  <div className="ctx-menu-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="ctx-menu-item"
                    disabled={busy || selecting}
                    title={
                      numberingEnabled
                        ? t("移除全部话的序号前缀，原话名不变")
                        : t("按当前排序为全部话添加「1. 原名」前缀，原话名不变")
                    }
                    onClick={() => {
                      closeMenu();
                      onSetChapterNumbering(!numberingEnabled);
                    }}
                    onKeyDown={handleMenuItemKeyDown}
                  >
                    <span className="ctx-menu-glyph" aria-hidden="true">
                      #
                    </span>
                    <span>
                      {numberingEnabled ? t("移除序号前缀") : t("添加序号前缀")}
                    </span>
                  </button>
                  <div className="ctx-menu-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="ctx-menu-item"
                    disabled={busy || selecting || chapters.length < 2}
                    title={
                      chapters.length < 2
                        ? t("至少需要两话才能合并")
                        : t("把其他话并入「{{name}}」，可选择保留哪一话名或另起名称", {
                            name: chapterDisplayName(chapters, menuChapter),
                          })
                    }
                    onClick={() => {
                      const id = menuChapter.id;
                      closeMenu();
                      setMergeTargetId(id);
                    }}
                    onKeyDown={handleMenuItemKeyDown}
                  >
                    <span className="ctx-menu-glyph" aria-hidden="true">
                      ⇄
                    </span>
                    <span>{t("合并话…")}</span>
                  </button>
                  {collapseMenuItems}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="ctx-menu-item"
                    disabled={busy || selecting}
                    onClick={() => {
                      closeMenu();
                      onCreateEmptyChapter();
                    }}
                    onKeyDown={handleMenuItemKeyDown}
                  >
                    <PlusIcon size={13} />
                    <span>{t("新建空话")}</span>
                  </button>
                  {collapseMenuItems}
                </>
              )}
            </div>,
            document.body,
          )
        : null}

      {dragState && overId === CHAPTER_BODY_DROP_ID && (
        <div
          className={`cv-body-drop-hint${armedId === CHAPTER_BODY_DROP_ID ? " armed" : ""}`}
          role="status"
        >
          <PlusIcon size={14} />
          <span>
            {armedId === CHAPTER_BODY_DROP_ID
              ? t("松开新建「{{name}}」", { name: nextChapterName })
              : t("停留片刻即可新建一话")}
          </span>
        </div>
      )}

      {mergeTarget && (
        <MergeChaptersDialog
          key={mergeTarget.id}
          chapters={chapters}
          pages={pages}
          targetId={mergeTarget.id}
          onCancel={() => setMergeTargetId(null)}
          onConfirm={(sourceIds, name) => {
            const targetId = mergeTarget.id;
            setMergeTargetId(null);
            onMergeChapters(targetId, sourceIds, name);
          }}
        />
      )}

      {preview && viewerPages && viewerPage && viewerIndex >= 0 && (
        <ImageViewer
          pages={viewerPages}
          index={viewerIndex}
          onIndexChange={handleViewerIndexChange}
          onClose={() => setPreview(null)}
          onRemove={handleViewerRemove}
          onCrop={handleViewerCrop}
          chapterName={ownerNameByPath.get(viewerPage.path)}
          selectedCount={selectedPaths.size}
          totalCount={pages.length}
        />
      )}
    </div>
  );
}
