import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  arrayMove,
  verticalListSortingStrategy,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import ImageViewer from "./ImageViewer";
import { useT } from "@/i18n";
import { PencilIcon, TrashIcon } from "./Icons";
import { splitFilename } from "@/lib/filename";
import { isFullRender } from "@/lib/renderLimit";
import { prioritizeThumbnail, useThumbnailSrc } from "@/lib/thumbnails";
import { cropKey, type CropScope } from "@/lib/crop";
import type { CropRect, PageImage } from "@/types";

export type PageViewMode = "list" | "grid";

/** 页面所属话的展示信息（由 TaskEditor 按当前任务构建）。 */
export interface ChapterBadge {
  name: string;
  color: number;
}

const EMPTY_SELECTION: Set<string> = new Set();

interface PageListProps {
  pages: PageImage[];
  onReorder: (pages: PageImage[]) => void;
  onRemove: (index: number) => void;
  onRename: (index: number, newStem: string) => void;
  viewMode: PageViewMode;
  /** 全量渲染上限（页）：页数 ≤ 上限时一次性渲染全部 DOM，超过回退虚拟滚动 */
  renderLimit: number;
  /** 当前视图的缩放倍率（来自 lib/zoom 档位表，1 = 100%） */
  zoom: number;
  /** Ctrl/⌘ + 滚轮缩放回调：+1 放大，-1 缩小 */
  onZoomStep: (dir: -1 | 1) => void;
  /** 分话徽标：页面路径 → 所属话名称与颜色档位（无话时可不传） */
  chapterBadges?: Map<string, ChapterBadge>;
  /** 选择模式：点击页面切换选中并禁用拖拽排序（用于创建话） */
  selectMode?: boolean;
  /** 已选页路径集合 */
  selectedPaths?: Set<string>;
  /** 选择变化回调（传入新的集合） */
  onSelectionChange?: (next: Set<string>) => void;
  /** 应用非破坏性裁剪（查看器内裁剪后回调；null 表示恢复原图） */
  onCrop?: (index: number, crop: CropRect | null, scope: CropScope) => void;
}

// 尺寸基准（1× 时与原始设计一致），所有缩放尺寸由倍率派生
const ROW_BASE_HEIGHT = 42; // 列表行高
const ROW_EXTRA = 6; // 列表虚拟项纵向间距（4px gap + 2px 冗余）
const LIST_FONT_BASE = 13;
const ROW_THUMB_W_BASE = 30;
const ROW_THUMB_H_BASE = 38;
const GRID_BASE_COL_WIDTH = 150; // 网格基准列宽（决定列数）
const GRID_THUMB_BASE_HEIGHT = 132; // 网格基准缩略图高
const GRID_CAPTION_HEIGHT = 40; // 网格卡片说明区高度（不随缩放变化）
const GRID_CARD_EXTRA = 12; // 卡片边框 2 + 虚拟项底部间距 10
const GRID_FONT_BASE = 11;

/** 列表文件名字号随档位分级放大，避免直接相乘导致过大。 */
function listFontSize(zoom: number): number {
  if (zoom <= 0.8) return 12;
  if (zoom <= 1) return LIST_FONT_BASE;
  if (zoom <= 1.25) return 14;
  return 15;
}

/** 网格文件名字号随档位分级放大。 */
function gridFontSize(zoom: number): number {
  if (zoom <= 0.8) return 10;
  if (zoom <= 1) return GRID_FONT_BASE;
  if (zoom <= 1.25) return 12;
  if (zoom <= 1.5) return 13;
  return 14;
}

/** 行内重命名状态：Enter/失焦保存、Esc 取消，自动聚焦并全选文件名主体。 */
function useInlineRename(filename: string, onRename: (stem: string) => void) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);
  const { stem, ext } = splitFilename(filename);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [editing]);

  const start = () => {
    doneRef.current = false;
    setDraft(stem);
    setEditing(true);
  };

  const commit = () => {
    if (doneRef.current) return;
    doneRef.current = true;
    setEditing(false);
    let next = draft.trim();
    // 用户若顺手敲了扩展名，自动去掉，避免出现 "xxx.jpg.jpg"
    if (ext && next.toLowerCase().endsWith(ext.toLowerCase())) {
      next = next.slice(0, next.length - ext.length).trim();
    }
    if (!next || next === stem) return;
    onRename(next);
  };

  const cancel = () => {
    doneRef.current = true;
    setEditing(false);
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

  return {
    editing,
    draft,
    setDraft,
    inputRef,
    ext,
    start,
    commit,
    cancel,
    onKeyDown,
  };
}

/**
 * 本地图片缩略图：不再直接加载原图，而是通过后端生成的 512px JPEG 缩略图
 * （应用缓存目录，asset:// 读取）。未就绪时显示占位底色，就绪后淡入；
 * 失败占位。memo 化避免滚动 / 父组件重渲染带来的无谓刷新。
 */
const Thumb = memo(function Thumb({
  page,
  className,
}: {
  page: PageImage;
  className: string;
}) {
  const thumbKeyStr = cropKey(page.crop);
  const src = useThumbnailSrc(page.path, page.crop);
  const [broken, setBroken] = useState(false);
  const rootRef = useRef<HTMLElement | null>(null);

  // 页面被重命名（path 变化）或裁剪变化时重置失败状态，重新尝试对应缩略图
  useEffect(() => {
    setBroken(false);
  }, [page.path, thumbKeyStr]);

  // 占位期间若进入视口（含滚动过去），把该页排到预热队列最前
  useEffect(() => {
    if (src || broken) return;
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          prioritizeThumbnail(page.path, page.crop);
          io.disconnect();
        }
      },
      { rootMargin: "200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [src, broken, page.path, thumbKeyStr]);

  if (broken) {
    return (
      <div
        ref={(el) => {
          rootRef.current = el;
        }}
        className={`${className} thumb-broken`}
      >
        🖼
      </div>
    );
  }
  if (!src) {
    return (
      <div
        ref={(el) => {
          rootRef.current = el;
        }}
        className={`${className} thumb-placeholder`}
        aria-hidden="true"
      />
    );
  }
  return (
    <img
      className={`${className} thumb-img`}
      src={src}
      alt={page.filename}
      decoding="async"
      draggable={false}
      onError={() => setBroken(true)}
    />
  );
});

/** 拖拽把手 + 上下箭头。 */
function MoveControls({
  index,
  total,
  onMove,
}: {
  index: number;
  total: number;
  onMove: (index: number, dir: -1 | 1) => void;
}) {
  const t = useT();
  return (
    <span className="move-controls">
      <button
        className="arrow"
        disabled={index === 0}
        onClick={() => onMove(index, -1)}
        title={t("上移")}
      >
        ↑
      </button>
      <button
        className="arrow"
        disabled={index === total - 1}
        onClick={() => onMove(index, 1)}
        title={t("下移")}
      >
        ↓
      </button>
    </span>
  );
}

/** 列表行（memo：滚动重渲染时仅新进入视口的项需要渲染）。 */
const SortableRow = memo(function SortableRow({
  page,
  index,
  total,
  onMove,
  onRemove,
  onRename,
  onPreview,
  top,
  full = false,
  chapterName,
  chapterColor = 0,
  selectMode = false,
  selected = false,
  onSelect,
}: {
  page: PageImage;
  index: number;
  total: number;
  onMove: (index: number, dir: -1 | 1) => void;
  onRemove: (index: number) => void;
  onRename: (index: number, newStem: string) => void;
  onPreview: (index: number) => void;
  top: number;
  /** 全量渲染模式：正常文档流布局，不使用绝对定位 */
  full?: boolean;
  /** 所属话名称（无则不显示徽标） */
  chapterName?: string;
  /** 所属话颜色档位 0..5 */
  chapterColor?: number;
  selectMode?: boolean;
  selected?: boolean;
  onSelect?: (index: number, shiftKey: boolean) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.path,
    disabled: selectMode,
  });
  const t = useT();
  const rn = useInlineRename(page.filename, (stem) => onRename(index, stem));

  const handleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!selectMode || !onSelect) return;
    const target = e.target as HTMLElement;
    // 按钮、输入框与拖拽把柄不触发选择
    if (target.closest("button, input, .grip, .rename-wrap")) return;
    onSelect(index, e.shiftKey);
  };

  return (
    <div
      className={full ? "full-item" : "virtual-item"}
      data-page-index={full ? index : undefined}
      style={full ? undefined : { transform: `translateY(${top}px)` }}
    >
      <div
        ref={setNodeRef}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        className={`page-row${isDragging ? " dragging" : ""}${selectMode ? " selectable" : ""}${selected ? " selected" : ""}`}
        onClick={handleClick}
      >
        {selectMode && (
          <span className="row-check" aria-hidden="true">
            {selected ? "✓" : ""}
          </span>
        )}
        <span className="grip" {...attributes} {...listeners} title={t("拖拽排序")}>
          ⠿
        </span>
        <span className="idx">{String(index + 1).padStart(3, "0")}</span>
        <span
          className="row-thumb-wrap"
          onDoubleClick={() => {
            if (!selectMode) onPreview(index);
          }}
          title={t("双击查看大图")}
        >
          <Thumb page={page} className="row-thumb" />
        </span>
        {rn.editing ? (
          <span className="rename-wrap">
            <input
              ref={rn.inputRef}
              className="rename-input"
              value={rn.draft}
              onChange={(e) => rn.setDraft(e.target.value)}
              onBlur={rn.commit}
              onKeyDown={rn.onKeyDown}
              aria-label={t("重命名第 {{n}} 页", { n: index + 1 })}
            />
            {rn.ext && <span className="rename-ext">{rn.ext}</span>}
          </span>
        ) : (
          <span
            className="fname"
            title={page.path}
            onDoubleClick={selectMode ? undefined : rn.start}
          >
            {page.filename}
          </span>
        )}
        {chapterName && (
          <span
            className={`chapter-badge ch-${chapterColor}`}
            title={t("所属：{{name}}", { name: chapterName })}
          >
            {chapterName}
          </span>
        )}
        <MoveControls index={index} total={total} onMove={onMove} />
        <button
          className="row-edit"
          onClick={rn.start}
          data-tip={t("重命名")}
          aria-label={t("重命名第 {{n}} 页：{{filename}}", {
            n: index + 1,
            filename: page.filename,
          })}
        >
          <PencilIcon size={13} />
        </button>
        <button
          className="row-del"
          onClick={() => onRemove(index)}
          data-tip={t("删除")}
          aria-label={t("删除第 {{n}} 页：{{filename}}", {
            n: index + 1,
            filename: page.filename,
          })}
        >
          <TrashIcon size={13} />
        </button>
      </div>
    </div>
  );
});

/** 网格卡片（memo 同列表行）。 */
const SortableCard = memo(function SortableCard({
  page,
  index,
  total,
  onMove,
  onRemove,
  onRename,
  onPreview,
  top,
  left,
  width,
  full = false,
  chapterName,
  chapterColor = 0,
  selectMode = false,
  selected = false,
  onSelect,
}: {
  page: PageImage;
  index: number;
  total: number;
  onMove: (index: number, dir: -1 | 1) => void;
  onRemove: (index: number) => void;
  onRename: (index: number, newStem: string) => void;
  onPreview: (index: number) => void;
  top: number;
  left: string;
  width: string;
  /** 全量渲染模式：由 CSS Grid 排列，不使用绝对定位 */
  full?: boolean;
  /** 所属话名称（无则不显示徽标） */
  chapterName?: string;
  /** 所属话颜色档位 0..5 */
  chapterColor?: number;
  selectMode?: boolean;
  selected?: boolean;
  onSelect?: (index: number, shiftKey: boolean) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.path,
    disabled: selectMode,
  });
  const t = useT();
  const rn = useInlineRename(page.filename, (stem) => onRename(index, stem));

  const handleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!selectMode || !onSelect) return;
    const target = e.target as HTMLElement;
    if (target.closest("button, input, .rename-wrap")) return;
    onSelect(index, e.shiftKey);
  };

  return (
    <div
      className={full ? "full-item" : "virtual-item"}
      data-page-index={full ? index : undefined}
      style={full ? undefined : { transform: `translateY(${top}px)`, left, width }}
    >
      <div
        ref={setNodeRef}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        className={`page-card${isDragging ? " dragging" : ""}${selectMode ? " selectable" : ""}${selected ? " selected" : ""}`}
        onClick={handleClick}
      >
        <div
          className="card-thumb-wrap"
          {...attributes}
          {...listeners}
          onDoubleClick={() => {
            if (!selectMode) onPreview(index);
          }}
          title={t("双击查看大图")}
        >
          <Thumb page={page} className="card-thumb" />
          {selectMode ? (
            <span className="card-check" aria-hidden="true">
              {selected ? "✓" : ""}
            </span>
          ) : (
            <span className="card-idx">{String(index + 1).padStart(3, "0")}</span>
          )}
          {chapterName && (
            <span
              className={`chapter-badge over card-chapter-badge ch-${chapterColor}`}
              title={t("所属：{{name}}", { name: chapterName })}
            >
              {chapterName}
            </span>
          )}
        </div>
        <button
          className="card-edit"
          onClick={rn.start}
          data-tip={t("重命名")}
          aria-label={t("重命名第 {{n}} 页：{{filename}}", {
            n: index + 1,
            filename: page.filename,
          })}
        >
          <PencilIcon size={12} />
        </button>
        <button
          className="card-del"
          onClick={() => onRemove(index)}
          data-tip={t("删除")}
          aria-label={t("删除第 {{n}} 页：{{filename}}", {
            n: index + 1,
            filename: page.filename,
          })}
        >
          <TrashIcon size={12} />
        </button>
        <div className="card-caption">
          {rn.editing ? (
            <span className="rename-wrap">
              <input
                ref={rn.inputRef}
                className="rename-input"
                value={rn.draft}
                onChange={(e) => rn.setDraft(e.target.value)}
                onBlur={rn.commit}
                onKeyDown={rn.onKeyDown}
                aria-label={t("重命名第 {{n}} 页", { n: index + 1 })}
              />
              {rn.ext && <span className="rename-ext">{rn.ext}</span>}
            </span>
          ) : (
            <span
              className="card-fname"
              title={page.filename}
              onDoubleClick={selectMode ? undefined : rn.start}
            >
              {page.filename}
            </span>
          )}
          {!rn.editing && <MoveControls index={index} total={total} onMove={onMove} />}
        </div>
      </div>
    </div>
  );
});

/** 图片页序：列表 / 网格双视图，虚拟滚动 + 拖拽 + 箭头微调 + 行内重命名 + 删除单页 + 缩放 + 分话选择。 */
export default function PageList({
  pages,
  onReorder,
  onRemove,
  onRename,
  viewMode,
  renderLimit,
  zoom,
  onZoomStep,
  chapterBadges,
  selectMode = false,
  selectedPaths,
  onSelectionChange,
  onCrop,
}: PageListProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(4);
  // 图片查看器当前页码（null = 未打开）
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  // Shift 连选的起点（整本页序下标）；退出选择模式时重置
  const selectAnchorRef = useRef<number | null>(null);

  useEffect(() => {
    if (!selectMode) selectAnchorRef.current = null;
  }, [selectMode]);

  const selected = selectedPaths ?? EMPTY_SELECTION;

  // 选择模式点击：普通点击切换单页选中并记录起点；Shift 点击把起点到当前页整段加入已选。
  const handleSelect = useCallback(
    (index: number, shiftKey: boolean) => {
      if (!selectMode || !onSelectionChange) return;
      const next = new Set(selected);
      if (shiftKey && selectAnchorRef.current !== null) {
        const anchor = selectAnchorRef.current;
        const from = Math.max(0, Math.min(anchor, index));
        const to = Math.min(pages.length - 1, Math.max(anchor, index));
        for (let i = from; i <= to; i++) next.add(pages[i].path);
      } else {
        const path = pages[index]?.path;
        if (!path) return;
        if (next.has(path)) next.delete(path);
        else next.add(path);
        selectAnchorRef.current = index;
      }
      onSelectionChange(next);
    },
    [selectMode, selected, pages, onSelectionChange],
  );
  // 稳定的回调包装：行 / 卡片 memo 不会因选择集合变化而全部重渲染
  const handleSelectRef = useRef(handleSelect);
  handleSelectRef.current = handleSelect;
  const stableSelect = useCallback((index: number, shiftKey: boolean) => {
    handleSelectRef.current(index, shiftKey);
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const isGrid = viewMode === "grid";
  // 页数不超过设置上限时全量渲染（配合缩略图全量预热，导入后直接可浏览）；
  // 超过上限自动回退虚拟滚动，避免超长列表卡顿。
  const fullRender = isFullRender(pages.length, renderLimit);

  // 由缩放倍率派生的尺寸（px）
  const gridThumbH = Math.round(GRID_THUMB_BASE_HEIGHT * zoom);
  const gridCardHeight = gridThumbH + GRID_CAPTION_HEIGHT + GRID_CARD_EXTRA;
  const gridFont = gridFontSize(zoom);
  const rowHeight = Math.round(ROW_BASE_HEIGHT * zoom);
  const listItemHeight = rowHeight + ROW_EXTRA;
  const rowThumbW = Math.round(ROW_THUMB_W_BASE * zoom);
  const rowThumbH = Math.round(ROW_THUMB_H_BASE * zoom);
  const rowFont = listFontSize(zoom);
  const itemSize = isGrid ? gridCardHeight : listItemHeight;

  // 网格列数：按容器宽度与目标列宽自适应（目标列宽随缩放变化）。
  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    const target = Math.max(60, GRID_BASE_COL_WIDTH * zoom);
    const update = () => setColumns(Math.max(1, Math.floor(el.clientWidth / target)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode, zoom]);

  const virtualizer = useVirtualizer({
    count: pages.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => itemSize,
    lanes: isGrid ? columns : 1,
    overscan: 6,
    enabled: !fullRender,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const colWidth = `${100 / columns}%`;

  // 全量渲染时列表行间距为 4px（行高 + 4），虚拟滚动估算值多留 2px 余量
  const scrollPitch = fullRender && !isGrid ? rowHeight + 4 : itemSize;
  // 当前滚动位置对应的最新布局（供 onScroll 把 scrollTop 换算成首个可见页）
  const layoutRef = useRef({ itemSize: scrollPitch, columns, isGrid });
  layoutRef.current = { itemSize: scrollPitch, columns, isGrid };
  // 缩放/切换视图前记录的首个可见页下标，用于缩放后保持滚动锚点
  const firstVisibleRef = useRef(0);
  const prevLayoutRef = useRef({ itemSize, columns, isGrid, fullRender });

  const handleScroll = () => {
    const el = parentRef.current;
    if (!el) return;
    const { itemSize: size, columns: cols, isGrid: grid } = layoutRef.current;
    const rowIdx = Math.floor(el.scrollTop / size);
    firstVisibleRef.current = grid ? rowIdx * cols : rowIdx;
  };

  // 缩放倍率、列数、视图或渲染模式变化后：measure 重算虚拟列表，并把之前的首个可见页滚回视野顶部。
  useEffect(() => {
    const prev = prevLayoutRef.current;
    prevLayoutRef.current = { itemSize, columns, isGrid, fullRender };
    if (
      prev.itemSize === itemSize &&
      prev.columns === columns &&
      prev.isGrid === isGrid &&
      prev.fullRender === fullRender
    ) {
      return;
    }
    if (!fullRender) virtualizer.measure();
    const anchor = Math.min(firstVisibleRef.current, Math.max(0, pages.length - 1));
    const raf = requestAnimationFrame(() => {
      const el = parentRef.current;
      if (!el) return;
      if (anchor > 0) {
        if (fullRender) {
          // 全量渲染：直接定位到目标页元素
          const target = el.querySelector<HTMLElement>(`[data-page-index="${anchor}"]`);
          if (target) el.scrollTop = target.offsetTop;
        } else {
          virtualizer.scrollToIndex(anchor, { align: "start" });
        }
      } else {
        el.scrollTop = 0;
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [itemSize, columns, isGrid, fullRender, virtualizer, pages.length]);

  // Ctrl/⌘ + 滚轮（含触控板双指捏合产生的 ctrl+wheel）缩放；普通滚轮保持滚动。
  const onZoomStepRef = useRef(onZoomStep);
  onZoomStepRef.current = onZoomStep;
  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    let accum = 0;
    let lastStep = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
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
      onZoomStepRef.current(dir);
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

  // CSS 自定义属性（尺寸由缩放档位在 JS 中算好后注入，样式表用 var() 读取）
  const zoomStyleVars = (
    isGrid
      ? {
          "--card-thumb-h": `${gridThumbH}px`,
          "--card-font": `${gridFont}px`,
          "--grid-cols": String(columns),
        }
      : {
          "--row-h": `${rowHeight}px`,
          "--row-thumb-w": `${rowThumbW}px`,
          "--row-thumb-h": `${rowThumbH}px`,
          "--row-font": `${rowFont}px`,
        }
  ) as unknown as CSSProperties;

  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = pages.findIndex((p) => p.path === active.id);
    const newIndex = pages.findIndex((p) => p.path === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(pages, oldIndex, newIndex));
  };

  const onMove = useCallback(
    (index: number, dir: -1 | 1) => {
      const target = index + dir;
      if (target < 0 || target >= pages.length) return;
      onReorder(arrayMove(pages, index, target));
    },
    [pages, onReorder],
  );

  // dnd-kit 的 items 只在页序真正变化时重建，避免每次滚动都刷新排序上下文
  const itemIds = useMemo(() => pages.map((p) => p.path), [pages]);

  const strategy = useMemo(() => (isGrid ? rectSortingStrategy : verticalListSortingStrategy), [isGrid]);

  /** 查看器内删除当前页：删除后自动停在原位（即原下一张），删最后一张则回退到上一张。 */
  const handleViewerRemove = (idx: number) => {
    const remaining = pages.length - 1;
    onRemove(idx);
    if (remaining <= 0) {
      setPreviewIndex(null);
    } else {
      setPreviewIndex(Math.min(idx, remaining - 1));
    }
  };

  const viewerIndex =
    previewIndex === null ? null : Math.min(previewIndex, Math.max(0, pages.length - 1));

  return (
    <>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={itemIds} strategy={strategy}>
          <div
            ref={parentRef}
            className={`page-scroll ${isGrid ? "grid" : "list"}`}
            style={zoomStyleVars}
            onScroll={handleScroll}
          >
            {fullRender ? (
              <div className={`page-full ${isGrid ? "grid" : "list"}`}>
                {pages.map((page, index) => {
                  const badge = chapterBadges?.get(page.path);
                  const isSelected = selected.has(page.path);
                  return isGrid ? (
                    <SortableCard
                      key={page.path}
                      page={page}
                      index={index}
                      total={pages.length}
                      onMove={onMove}
                      onRemove={onRemove}
                      onRename={onRename}
                      onPreview={setPreviewIndex}
                      top={0}
                      left="0"
                      width="100%"
                      full
                      chapterName={badge?.name}
                      chapterColor={badge?.color}
                      selectMode={selectMode}
                      selected={isSelected}
                      onSelect={stableSelect}
                    />
                  ) : (
                    <SortableRow
                      key={page.path}
                      page={page}
                      index={index}
                      total={pages.length}
                      onMove={onMove}
                      onRemove={onRemove}
                      onRename={onRename}
                      onPreview={setPreviewIndex}
                      top={0}
                      full
                      chapterName={badge?.name}
                      chapterColor={badge?.color}
                      selectMode={selectMode}
                      selected={isSelected}
                      onSelect={stableSelect}
                    />
                  );
                })}
              </div>
            ) : (
              <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
                {virtualItems.map((vi) => {
                  const page = pages[vi.index];
                  const badge = chapterBadges?.get(page.path);
                  const isSelected = selected.has(page.path);
                  return isGrid ? (
                    <SortableCard
                      key={page.path}
                      page={page}
                      index={vi.index}
                      total={pages.length}
                      onMove={onMove}
                      onRemove={onRemove}
                      onRename={onRename}
                      onPreview={setPreviewIndex}
                      top={vi.start}
                      left={vi.lane !== undefined ? `${vi.lane * (100 / columns)}%` : "0"}
                      width={colWidth}
                      chapterName={badge?.name}
                      chapterColor={badge?.color}
                      selectMode={selectMode}
                      selected={isSelected}
                      onSelect={stableSelect}
                    />
                  ) : (
                    <SortableRow
                      key={page.path}
                      page={page}
                      index={vi.index}
                      total={pages.length}
                      onMove={onMove}
                      onRemove={onRemove}
                      onRename={onRename}
                      onPreview={setPreviewIndex}
                      top={vi.start}
                      chapterName={badge?.name}
                      chapterColor={badge?.color}
                      selectMode={selectMode}
                      selected={isSelected}
                      onSelect={stableSelect}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </SortableContext>
      </DndContext>

      {viewerIndex !== null && pages.length > 0 && (
        <ImageViewer
          pages={pages}
          index={viewerIndex}
          onIndexChange={setPreviewIndex}
          onClose={() => setPreviewIndex(null)}
          onRemove={handleViewerRemove}
          onCrop={onCrop}
          chapterName={chapterBadges?.get(pages[viewerIndex].path)?.name}
          selectedCount={selectedPaths?.size ?? 0}
        />
      )}
    </>
  );
}
