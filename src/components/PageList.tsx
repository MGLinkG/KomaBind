import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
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
import { PencilIcon, TrashIcon } from "./Icons";
import { splitFilename } from "@/lib/filename";
import type { PageImage } from "@/types";

export type PageViewMode = "list" | "grid";

interface PageListProps {
  pages: PageImage[];
  onReorder: (pages: PageImage[]) => void;
  onRemove: (index: number) => void;
  onRename: (index: number, newStem: string) => void;
  viewMode: PageViewMode;
}

const ROW_HEIGHT = 48; // 列表行高（42 + 边框 + 间距）
const GRID_CARD_HEIGHT = 184; // 网格卡片高（132 图 + 40 说明 + 边框 + 间距）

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

/** 本地图片缩略图：convertFileSrc → asset://，懒加载 + 失败占位。 */
function Thumb({ page, className }: { page: PageImage; className: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) {
    return <div className={`${className} thumb-broken`}>🖼</div>;
  }
  return (
    <img
      className={className}
      src={convertFileSrc(page.path)}
      alt={page.filename}
      loading="lazy"
      decoding="async"
      onError={() => setBroken(true)}
    />
  );
}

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
  return (
    <span className="move-controls">
      <button className="arrow" disabled={index === 0} onClick={() => onMove(index, -1)} title="上移">
        ↑
      </button>
      <button
        className="arrow"
        disabled={index === total - 1}
        onClick={() => onMove(index, 1)}
        title="下移"
      >
        ↓
      </button>
    </span>
  );
}

/** 列表行。 */
function SortableRow({
  page,
  index,
  total,
  onMove,
  onRemove,
  onRename,
  onPreview,
  top,
}: {
  page: PageImage;
  index: number;
  total: number;
  onMove: (index: number, dir: -1 | 1) => void;
  onRemove: (index: number) => void;
  onRename: (index: number, newStem: string) => void;
  onPreview: (index: number) => void;
  top: number;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.path,
  });
  const rn = useInlineRename(page.filename, (stem) => onRename(index, stem));

  return (
    <div className="virtual-item" style={{ transform: `translateY(${top}px)` }}>
      <div
        ref={setNodeRef}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        className={`page-row ${isDragging ? "dragging" : ""}`}
      >
        <span className="grip" {...attributes} {...listeners} title="拖拽排序">
          ⠿
        </span>
        <span className="idx">{String(index + 1).padStart(3, "0")}</span>
        <span
          className="row-thumb-wrap"
          onDoubleClick={() => onPreview(index)}
          title="双击查看大图"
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
              aria-label={`重命名第 ${index + 1} 页`}
            />
            {rn.ext && <span className="rename-ext">{rn.ext}</span>}
          </span>
        ) : (
          <span className="fname" title={page.path} onDoubleClick={rn.start}>
            {page.filename}
          </span>
        )}
        <MoveControls index={index} total={total} onMove={onMove} />
        <button
          className="row-edit"
          onClick={rn.start}
          data-tip="重命名"
          aria-label={`重命名第 ${index + 1} 页：${page.filename}`}
        >
          <PencilIcon size={13} />
        </button>
        <button
          className="row-del"
          onClick={() => onRemove(index)}
          data-tip="删除"
          aria-label={`删除第 ${index + 1} 页：${page.filename}`}
        >
          <TrashIcon size={13} />
        </button>
      </div>
    </div>
  );
}

/** 网格卡片。 */
function SortableCard({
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
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.path,
  });
  const rn = useInlineRename(page.filename, (stem) => onRename(index, stem));

  return (
    <div className="virtual-item" style={{ transform: `translateY(${top}px)`, left, width }}>
      <div
        ref={setNodeRef}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        className={`page-card ${isDragging ? "dragging" : ""}`}
      >
        <div
          className="card-thumb-wrap"
          {...attributes}
          {...listeners}
          onDoubleClick={() => onPreview(index)}
          title="双击查看大图"
        >
          <Thumb page={page} className="card-thumb" />
          <span className="card-idx">{String(index + 1).padStart(3, "0")}</span>
        </div>
        <button
          className="card-edit"
          onClick={rn.start}
          data-tip="重命名"
          aria-label={`重命名第 ${index + 1} 页：${page.filename}`}
        >
          <PencilIcon size={12} />
        </button>
        <button
          className="card-del"
          onClick={() => onRemove(index)}
          data-tip="删除"
          aria-label={`删除第 ${index + 1} 页：${page.filename}`}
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
                aria-label={`重命名第 ${index + 1} 页`}
              />
              {rn.ext && <span className="rename-ext">{rn.ext}</span>}
            </span>
          ) : (
            <span className="card-fname" title={page.filename} onDoubleClick={rn.start}>
              {page.filename}
            </span>
          )}
          {!rn.editing && <MoveControls index={index} total={total} onMove={onMove} />}
        </div>
      </div>
    </div>
  );
}

/** 图片页序：列表 / 网格双视图，虚拟滚动 + 拖拽 + 箭头微调 + 行内重命名 + 删除单页。 */
export default function PageList({
  pages,
  onReorder,
  onRemove,
  onRename,
  viewMode,
}: PageListProps) {
  const parentRef = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(4);
  // 图片查看器当前页码（null = 未打开）
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  // 网格列数：按容器宽度自适应（每列约 150px）。
  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    const update = () => setColumns(Math.max(2, Math.floor(el.clientWidth / 150)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

  const isGrid = viewMode === "grid";
  const virtualizer = useVirtualizer({
    count: pages.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => (isGrid ? GRID_CARD_HEIGHT : ROW_HEIGHT),
    lanes: isGrid ? columns : 1,
    overscan: 6,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const colWidth = `${100 / columns}%`;

  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = pages.findIndex((p) => p.path === active.id);
    const newIndex = pages.findIndex((p) => p.path === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(arrayMove(pages, oldIndex, newIndex));
  };

  const onMove = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= pages.length) return;
    onReorder(arrayMove(pages, index, target));
  };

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
        <SortableContext items={pages.map((p) => p.path)} strategy={strategy}>
          <div ref={parentRef} className={`page-scroll ${isGrid ? "grid" : "list"}`}>
            <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
              {virtualItems.map((vi) => {
                const page = pages[vi.index];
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
                  />
                );
              })}
            </div>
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
        />
      )}
    </>
  );
}
