import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
} from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  TrashIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./Icons";
import type { PageImage } from "@/types";

interface ImageViewerProps {
  pages: PageImage[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onRemove: (index: number) => void;
}

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.25;

interface Size {
  w: number;
  h: number;
}

/** 夹紧平移范围：图片超出画布的部分才允许拖动，避免拖飞。 */
function clampPan(
  x: number,
  y: number,
  zoom: number,
  dims: Size,
  canvas: Size,
): [number, number] {
  const maxX = Math.max(0, (dims.w * zoom - canvas.w) / 2);
  const maxY = Math.max(0, (dims.h * zoom - canvas.h) / 2);
  return [
    Math.max(-maxX, Math.min(maxX, x)),
    Math.max(-maxY, Math.min(maxY, y)),
  ];
}

/**
 * 全屏遮罩图片查看器：
 * 默认适应窗口；支持滚轮/按钮缩放、放大后拖拽平移、1:1 与适应切换、
 * 上/下一张（按钮与 ← →）、Esc 关闭、以及删除当前页（可撤销）。
 */
export default function ImageViewer({
  pages,
  index,
  onIndexChange,
  onClose,
  onRemove,
}: ImageViewerProps) {
  const page = pages[index];
  const pagePath = page?.path ?? "";

  const overlayRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState<Size>({ w: 0, h: 0 });
  // 记录已加载成功的图片路径与自然尺寸（切换页面时自动失效 → 重新显示加载中）
  const [loaded, setLoaded] = useState<{ path: string; dims: Size } | null>(null);
  const [failedPath, setFailedPath] = useState<string | null>(null);
  // zoom === null 表示「适应窗口」（跟随画布计算）；数字为绝对缩放（1 = 原始大小）
  const [zoom, setZoom] = useState<number | null>(null);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef<{
    x: number;
    y: number;
    tx: number;
    ty: number;
    id: number;
  } | null>(null);
  const movedRef = useRef(false);

  const dims = loaded && loaded.path === pagePath ? loaded.dims : null;
  const error = failedPath === pagePath;
  const loading = !error && !dims;

  // 适应窗口比例：小图不放大（最多 100%），大图等比缩小
  const fitScale = useMemo(() => {
    if (!dims || canvasSize.w <= 0 || canvasSize.h <= 0) return 1;
    return Math.min(canvasSize.w / dims.w, canvasSize.h / dims.h, 1);
  }, [dims, canvasSize]);
  const effectiveZoom = zoom ?? fitScale;

  // 切换页面时重置缩放、平移和拖拽状态
  useEffect(() => {
    setZoom(null);
    setTx(0);
    setTy(0);
    setDragging(false);
    dragRef.current = null;
    movedRef.current = false;
  }, [pagePath]);

  // 监听画布尺寸
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const measure = () => setCanvasSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 打开时聚焦遮罩，便于键盘操作
  useEffect(() => {
    overlayRef.current?.focus();
  }, []);

  const canPan =
    !!dims &&
    (dims.w * effectiveZoom > canvasSize.w + 1 ||
      dims.h * effectiveZoom > canvasSize.h + 1);

  /** 以画布内某点（cx, cy，相对画布中心）为锚点缩放，并夹紧平移。 */
  const applyZoom = (rawZoom: number, cx = 0, cy = 0) => {
    if (!dims || canvasSize.w <= 0 || canvasSize.h <= 0) return;
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, rawZoom));
    const ratio = z / effectiveZoom;
    const ntx = cx - (cx - tx) * ratio;
    const nty = cy - (cy - ty) * ratio;
    setZoom(z);
    const [nx, ny] = clampPan(ntx, nty, z, dims, canvasSize);
    setTx(nx);
    setTy(ny);
  };

  const zoomIn = () => applyZoom(effectiveZoom * ZOOM_STEP);
  const zoomOut = () => applyZoom(effectiveZoom / ZOOM_STEP);

  const fitToWindow = () => {
    setZoom(null);
    setTx(0);
    setTy(0);
  };

  const actualSize = () => {
    if (!dims) return;
    applyZoom(1);
  };

  // 用 ref 持有最新回调与状态，事件监听器只在挂载时绑定一次（避免每次渲染重绑）
  const keyRef = useRef({
    index,
    count: pages.length,
    onClose,
    onIndexChange,
    zoomIn,
    zoomOut,
    fitToWindow,
    actualSize,
  });
  keyRef.current = {
    index,
    count: pages.length,
    onClose,
    onIndexChange,
    zoomIn,
    zoomOut,
    fitToWindow,
    actualSize,
  };
  const wheelRef = useRef({ dims, effectiveZoom, applyZoom });
  wheelRef.current = { dims, effectiveZoom, applyZoom };

  // 键盘：Esc 关闭、←/→ 切页、+/- 缩放、0 适应、1 实际大小
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = keyRef.current;
      if (e.key === "Escape") {
        e.preventDefault();
        a.onClose();
      } else if (e.key === "ArrowLeft") {
        if (a.index > 0) {
          e.preventDefault();
          a.onIndexChange(a.index - 1);
        }
      } else if (e.key === "ArrowRight") {
        if (a.index < a.count - 1) {
          e.preventDefault();
          a.onIndexChange(a.index + 1);
        }
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        a.zoomIn();
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        a.zoomOut();
      } else if (e.key === "0") {
        e.preventDefault();
        a.fitToWindow();
      } else if (e.key === "1") {
        e.preventDefault();
        a.actualSize();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 滚轮缩放（以鼠标位置为锚点）；native 监听以便 preventDefault
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const w = wheelRef.current;
      if (!w.dims) return;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left - rect.width / 2;
      const cy = e.clientY - rect.top - rect.height / 2;
      w.applyZoom(w.effectiveZoom * factor, cx, cy);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const onImgLoad = (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setFailedPath(null);
      setLoaded({
        path: pagePath,
        dims: { w: img.naturalWidth, h: img.naturalHeight },
      });
    } else {
      setFailedPath(pagePath);
    }
  };

  const onImgError = () => setFailedPath(pagePath);

  // 拖拽平移（仅放大超出画布时启用）
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    movedRef.current = false;
    if (!canPan) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      tx,
      ty,
      id: e.pointerId,
    };
    setDragging(true);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || !dims) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) movedRef.current = true;
    const [nx, ny] = clampPan(d.tx + dx, d.ty + dy, effectiveZoom, dims, canvasSize);
    setTx(nx);
    setTy(ny);
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (d && e.currentTarget.hasPointerCapture(d.id)) {
      e.currentTarget.releasePointerCapture(d.id);
    }
    dragRef.current = null;
    setDragging(false);
  };

  /** 点击画布空白处关闭（拖动平移后不触发）。 */
  const onCanvasClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && !movedRef.current) onClose();
    movedRef.current = false;
  };

  if (!page) return null;

  const zoomPct = Math.round(effectiveZoom * 100);

  return (
    <div
      ref={overlayRef}
      className="viewer-overlay"
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="图片查看器"
    >
      <div className="viewer-backdrop" onClick={onClose} />

      <div
        ref={canvasRef}
        className={`viewer-canvas ${canPan ? "can-pan" : ""} ${dragging ? "dragging" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={onCanvasClick}
      >
        {loading && <div className="viewer-status">加载中…</div>}
        {error ? (
          <div className="viewer-error">
            <div className="ve-icon" aria-hidden="true">
              !
            </div>
            <div>无法加载图片</div>
            <div className="ve-name">{page.filename}</div>
          </div>
        ) : (
          <img
            key={page.path}
            className="viewer-img"
            src={convertFileSrc(page.path)}
            alt={page.filename}
            draggable={false}
            onLoad={onImgLoad}
            onError={onImgError}
            style={
              dims
                ? {
                    width: dims.w,
                    height: dims.h,
                    transform: `translate(-50%, -50%) translate(${tx}px, ${ty}px) scale(${effectiveZoom})`,
                  }
                : { opacity: 0 }
            }
          />
        )}
      </div>

      {/* 顶部工具栏 */}
      <div className="viewer-top">
        <div className="viewer-toolbar" role="toolbar" aria-label="图片操作">
          <button
            className="viewer-btn"
            onClick={zoomOut}
            disabled={!dims || loading}
            title="缩小（-）"
            aria-label="缩小"
          >
            <ZoomOutIcon size={16} />
          </button>
          <span className="viewer-zoom-label" title="当前缩放比例">
            {zoomPct}%
          </span>
          <button
            className="viewer-btn"
            onClick={zoomIn}
            disabled={!dims || loading}
            title="放大（+）"
            aria-label="放大"
          >
            <ZoomInIcon size={16} />
          </button>
          <span className="viewer-tb-sep" />
          <button
            className={`viewer-btn viewer-text-btn ${zoom === null ? "active" : ""}`}
            onClick={fitToWindow}
            disabled={!dims}
            title="适应窗口（0）"
          >
            适应
          </button>
          <button
            className={`viewer-btn viewer-text-btn ${zoom === 1 ? "active" : ""}`}
            onClick={actualSize}
            disabled={!dims}
            title="原始大小 1:1（1）"
          >
            1:1
          </button>
          <span className="viewer-tb-sep" />
          <button
            className="viewer-btn viewer-danger"
            onClick={() => onRemove(index)}
            title="删除当前页（可在提示条撤销）"
            aria-label="删除当前页"
          >
            <TrashIcon size={15} />
          </button>
          <span className="viewer-tb-sep" />
          <button
            className="viewer-btn"
            onClick={onClose}
            title="关闭（Esc）"
            aria-label="关闭"
          >
            <CloseIcon size={16} />
          </button>
        </div>
      </div>

      {/* 上一张 / 下一张 */}
      <button
        className="viewer-nav prev"
        onClick={() => onIndexChange(index - 1)}
        disabled={index <= 0}
        title="上一张（←）"
        aria-label="上一张"
      >
        <ChevronLeftIcon size={22} />
      </button>
      <button
        className="viewer-nav next"
        onClick={() => onIndexChange(index + 1)}
        disabled={index >= pages.length - 1}
        title="下一张（→）"
        aria-label="下一张"
      >
        <ChevronRightIcon size={22} />
      </button>

      {/* 底部信息条：页码 / 文件名 / 尺寸 / 缩放 */}
      <div className="viewer-info">
        <span className="vi-pages">
          {index + 1} / {pages.length}
        </span>
        <span className="vi-sep">·</span>
        <span className="vi-name" title={page.path}>
          {page.filename}
        </span>
        <span className="vi-sep">·</span>
        <span className="vi-dims">{dims ? `${dims.w} × ${dims.h}` : "…"}</span>
        <span className="vi-sep">·</span>
        <span className="vi-zoom">{zoomPct}%</span>
      </div>
    </div>
  );
}
