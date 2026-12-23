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
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  CropIcon,
  TrashIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "./Icons";
import { useT } from "@/i18n";
import {
  CROP_ASPECTS,
  MIN_CROP_PX,
  applyRatio,
  aspectRatioOf,
  clampPixelRect,
  formatPixelSize,
  hasActiveCrop,
  isFullPixelRect,
  isGifPath,
  movePixelRect,
  normalizeCrop,
  pixelRectForCrop,
  resizePixelRect,
  type CropAspectId,
  type CropHandle,
  type CropScope,
  type PixelRect,
} from "@/lib/crop";
import type { CropRect, PageImage } from "@/types";

interface ImageViewerProps {
  pages: PageImage[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onRemove: (index: number) => void;
  /** 应用非破坏性裁剪：pages[index] 为当前页，crop 为 null 表示恢复原图，scope 为作用范围 */
  onCrop?: (index: number, crop: CropRect | null, scope: CropScope) => void;
  /** 当前页所属话名（用于批量「应用到本话」选项） */
  chapterName?: string;
  /** 当前已勾选页数（用于批量「应用到已选页面」选项） */
  selectedCount?: number;
  /** 「应用到全部页面」的总页数；缺省取 pages.length（分话视图按组翻页时传整本页数） */
  totalCount?: number;
}

const MIN_ZOOM = 0.05;
const MAX_ZOOM = 8;
const ZOOM_STEP = 1.25;

interface Size {
  w: number;
  h: number;
}

const HANDLES: CropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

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
 * 上/下一张（按钮与 ← →）、Esc 关闭、删除当前页（可撤销），
 * 以及非破坏性裁剪：拖拽手柄 / 移动选区、常用比例锁定、按本页/本话/已选/全部批量同比例应用。
 */
export default function ImageViewer({
  pages,
  index,
  onIndexChange,
  onClose,
  onRemove,
  onCrop,
  chapterName,
  selectedCount = 0,
  totalCount,
}: ImageViewerProps) {
  const t = useT();
  const page = pages[index];
  const pagePath = page?.path ?? "";
  const pageCrop = page?.crop;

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

  // 裁剪模式状态
  const [mode, setMode] = useState<"view" | "crop">("view");
  const [draft, setDraft] = useState<PixelRect | null>(null);
  const [aspectId, setAspectId] = useState<CropAspectId>("free");
  const [scope, setScope] = useState<CropScope>("page");
  const [scopeOpen, setScopeOpen] = useState(false);
  const scopeRef = useRef<HTMLDivElement>(null);
  const [activeHandle, setActiveHandle] = useState<CropHandle | "move" | null>(null);
  const cropDragRef = useRef<{
    pointerId: number;
    handle: CropHandle | "move";
    startX: number;
    startY: number;
    startRect: PixelRect;
  } | null>(null);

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
  const isGif = isGifPath(page?.filename || pagePath);

  // 裁剪应用范围选项：随当前页所属分话与勾选数量动态变化
  const scopeOptions = useMemo(() => {
    const opts: { id: CropScope; label: string }[] = [
      { id: "page", label: t("仅当前页") },
    ];
    if (chapterName) {
      opts.push({
        id: "chapter",
        label: t("本话「{{name}}」", { name: chapterName }),
      });
    }
    if (selectedCount > 0) {
      opts.push({
        id: "selected",
        label: t("已选 {{count}} 页", { count: selectedCount }),
      });
    }
    opts.push({ id: "all", label: t("全部 {{n}} 页", { n: totalCount ?? pages.length }) });
    return opts;
  }, [chapterName, selectedCount, pages.length, totalCount, t]);
  // 已选范围失效时（如切页后不属于某话）回退到「仅当前页」
  const effectiveScope: CropScope = scopeOptions.some((o) => o.id === scope)
    ? scope
    : "page";
  const currentScopeLabel =
    scopeOptions.find((o) => o.id === effectiveScope)?.label ?? t("仅当前页");

  // 已应用的裁剪区域 → 显示像素尺寸（非破坏性裁剪生效时）
  const cropPx = useMemo(
    () => (dims && hasActiveCrop(pageCrop) ? pixelRectForCrop(pageCrop, dims.w, dims.h) : null),
    [dims, pageCrop],
  );
  const viewDims = cropPx ? { w: cropPx.w, h: cropPx.h } : dims;

  // 适应窗口比例：小图不放大（最多 100%），大图等比缩小
  const fitScale = useMemo(() => {
    if (!viewDims || canvasSize.w <= 0 || canvasSize.h <= 0) return 1;
    return Math.min(canvasSize.w / viewDims.w, canvasSize.h / viewDims.h, 1);
  }, [viewDims, canvasSize]);
  const effectiveZoom = zoom ?? fitScale;

  // 裁剪模式下原图整体适应画布的倍率（仅按原图完整尺寸计算）
  const cropFit = useMemo(() => {
    if (!dims || canvasSize.w <= 0 || canvasSize.h <= 0) return 1;
    return Math.min(canvasSize.w / dims.w, canvasSize.h / dims.h, 1);
  }, [dims, canvasSize]);

  // 切换页面时重置缩放、平移、拖拽与裁剪状态
  useEffect(() => {
    setZoom(null);
    setTx(0);
    setTy(0);
    setDragging(false);
    dragRef.current = null;
    movedRef.current = false;
    setMode("view");
    setDraft(null);
    setAspectId("free");
    setScope("page");
    setActiveHandle(null);
    cropDragRef.current = null;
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
    !!viewDims &&
    mode === "view" &&
    (viewDims.w * effectiveZoom > canvasSize.w + 1 ||
      viewDims.h * effectiveZoom > canvasSize.h + 1);

  /** 以画布内某点（cx, cy，相对画布中心）为锚点缩放，并夹紧平移。 */
  const applyZoom = (rawZoom: number, cx = 0, cy = 0) => {
    if (!viewDims || canvasSize.w <= 0 || canvasSize.h <= 0) return;
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, rawZoom));
    const ratio = z / effectiveZoom;
    const ntx = cx - (cx - tx) * ratio;
    const nty = cy - (cy - ty) * ratio;
    setZoom(z);
    const [nx, ny] = clampPan(ntx, nty, z, viewDims, canvasSize);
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
    if (!viewDims) return;
    applyZoom(1);
  };

  /** 进入裁剪模式：初始框 = 已应用裁剪区域（无则整幅） */
  const enterCrop = () => {
    if (!dims || !onCrop || isGif) return;
    const rect =
      hasActiveCrop(pageCrop)
        ? pixelRectForCrop(pageCrop, dims.w, dims.h)
        : { x: 0, y: 0, w: dims.w, h: dims.h };
    setDraft(clampPixelRect(rect, dims.w, dims.h));
    setAspectId("free");
    setScope("page");
    setMode("crop");
    setActiveHandle(null);
    setZoom(null);
    setTx(0);
    setTy(0);
    cropDragRef.current = null;
  };

  const cancelCrop = () => {
    setMode("view");
    setDraft(null);
    setActiveHandle(null);
    cropDragRef.current = null;
  };

  const resetDraft = () => {
    if (!dims) return;
    const rect = hasActiveCrop(pageCrop)
      ? pixelRectForCrop(pageCrop, dims.w, dims.h)
      : { x: 0, y: 0, w: dims.w, h: dims.h };
    setDraft(clampPixelRect(rect, dims.w, dims.h));
    setAspectId("free");
  };

  const selectAspect = (id: CropAspectId) => {
    if (!dims) return;
    setAspectId(id);
    const ratio = aspectRatioOf(id);
    const base = draft ?? { x: 0, y: 0, w: dims.w, h: dims.h };
    setDraft(applyRatio(base, ratio, dims.w, dims.h));
  };

  const applyCrop = () => {
    if (!dims || !draft || !onCrop) return;
    const rect = clampPixelRect(draft, dims.w, dims.h);
    const crop = normalizeCrop(rect, dims.w, dims.h);
    const value = isFullPixelRect(rect, dims.w, dims.h) ? null : crop;
    onCrop(index, value, effectiveScope);
    setScopeOpen(false);
    setMode("view");
    setDraft(null);
    setActiveHandle(null);
    setZoom(null);
    setTx(0);
    setTy(0);
    cropDragRef.current = null;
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
    cropping: mode === "crop",
    cancelCrop,
    applyCrop,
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
    cropping: mode === "crop",
    cancelCrop,
    applyCrop,
  };
  const wheelRef = useRef({ dims: viewDims, effectiveZoom, applyZoom, mode });
  wheelRef.current = { dims: viewDims, effectiveZoom, applyZoom, mode };

  // 键盘：裁剪模式 Esc 取消 / Enter 应用；浏览模式 Esc 关闭、←/→ 切页、+/- 缩放、0 适应、1 实际大小
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = keyRef.current;
      if (a.cropping) {
        if (e.key === "Escape") {
          e.preventDefault();
          a.cancelCrop();
        } else if (e.key === "Enter") {
          e.preventDefault();
          a.applyCrop();
        }
        return;
      }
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

  // 离开裁剪模式时收起范围菜单
  useEffect(() => {
    if (mode !== "crop") setScopeOpen(false);
  }, [mode]);

  // 范围菜单：点击外部关闭；Esc 优先关闭菜单（拦截以免直接退出裁剪）
  useEffect(() => {
    if (!scopeOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (scopeRef.current && !scopeRef.current.contains(e.target as Node)) {
        setScopeOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setScopeOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    window.addEventListener("keydown", onEsc, true);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      window.removeEventListener("keydown", onEsc, true);
    };
  }, [scopeOpen]);

  // 滚轮缩放（以鼠标位置为锚点）；native 监听以便 preventDefault
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const w = wheelRef.current;
      if (!w.dims || w.mode !== "view") return;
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
    if (mode !== "view" || e.button !== 0) return;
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
    if (!d || !viewDims || mode !== "view") return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) movedRef.current = true;
    const [nx, ny] = clampPan(d.tx + dx, d.ty + dy, effectiveZoom, viewDims, canvasSize);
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
    if (mode !== "view") return;
    if (e.target === e.currentTarget && !movedRef.current) onClose();
    movedRef.current = false;
  };

  // ===== 裁剪拖拽交互 =====
  const startCropDrag = (
    e: ReactPointerEvent<HTMLElement>,
    handle: CropHandle | "move",
  ) => {
    if (!dims || !draft || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 某些环境不支持捕获时仍依赖冒泡到裁剪层
    }
    cropDragRef.current = {
      pointerId: e.pointerId,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      startRect: draft,
    };
    setActiveHandle(handle);
  };

  const onCropPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = cropDragRef.current;
    if (!d || !dims) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (d.handle === "move") {
      setDraft(movePixelRect(d.startRect, dx, dy, dims.w, dims.h));
    } else {
      setDraft(
        resizePixelRect(
          d.startRect,
          d.handle,
          dx,
          dy,
          dims.w,
          dims.h,
          aspectRatioOf(aspectId),
          MIN_CROP_PX,
        ),
      );
    }
  };

  const endCropDrag = () => {
    if (!cropDragRef.current) return;
    cropDragRef.current = null;
    setActiveHandle(null);
  };

  if (!page) return null;

  const zoomPct = Math.round(effectiveZoom * 100);
  const displayZoomPct = mode === "crop" ? Math.round(cropFit * 100) : zoomPct;
  const dispW = dims ? dims.w * cropFit : 0;
  const dispH = dims ? dims.h * cropFit : 0;
  const imgLeft = (canvasSize.w - dispW) / 2;
  const imgTop = (canvasSize.h - dispH) / 2;
  const boxLeft = draft ? draft.x * cropFit : 0;
  const boxTop = draft ? draft.y * cropFit : 0;
  const boxW = draft ? draft.w * cropFit : 0;
  const boxH = draft ? draft.h * cropFit : 0;
  const hasCropOption = !!onCrop;
  const canCropNow = hasCropOption && !!dims && !loading && !isGif;

  return (
    <div
      ref={overlayRef}
      className={`viewer-overlay ${mode === "crop" ? "cropping" : ""}`}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t("图片查看器")}
    >
      <div className="viewer-backdrop" onClick={onClose} />

      <div
        ref={canvasRef}
        className={`viewer-canvas ${canPan ? "can-pan" : ""} ${dragging ? "dragging" : ""} ${
          mode === "crop" ? "crop-mode" : ""
        }`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={onCanvasClick}
      >
        {loading && <div className="viewer-status">{t("加载中…")}</div>}
        {error ? (
          <div className="viewer-error">
            <div className="ve-icon" aria-hidden="true">
              !
            </div>
            <div>{t("无法加载图片")}</div>
            <div className="ve-name">{page.filename}</div>
          </div>
        ) : mode === "crop" && dims ? (
          <>
            <img
              key={`crop-${page.path}`}
              className="viewer-img crop-source"
              src={convertFileSrc(page.path)}
              alt={page.filename}
              draggable={false}
              onLoad={onImgLoad}
              onError={onImgError}
              style={{
                width: dims.w,
                height: dims.h,
                transform: `translate(-50%, -50%) scale(${cropFit})`,
              }}
            />
            {draft && (
              <div
                className={`crop-layer ${activeHandle ? `dragging-${activeHandle}` : ""}`}
                style={{ left: imgLeft, top: imgTop, width: dispW, height: dispH }}
                onPointerMove={onCropPointerMove}
                onPointerUp={endCropDrag}
                onPointerCancel={endCropDrag}
              >
                {/* 裁剪框外压暗（四块遮罩，避免 box-shadow 被裁剪层裁掉） */}
                <div
                  className="crop-shade"
                  style={{ left: 0, top: 0, width: "100%", height: boxTop }}
                />
                <div
                  className="crop-shade"
                  style={{ left: 0, top: boxTop + boxH, width: "100%", bottom: 0 }}
                />
                <div
                  className="crop-shade"
                  style={{ left: 0, top: boxTop, width: boxLeft, height: boxH }}
                />
                <div
                  className="crop-shade"
                  style={{ left: boxLeft + boxW, top: boxTop, right: 0, height: boxH }}
                />
                <div
                  className="crop-box"
                  style={{ left: boxLeft, top: boxTop, width: boxW, height: boxH }}
                  onPointerDown={(e) => startCropDrag(e, "move")}
                >
                  <span className="crop-size-label">{formatPixelSize(draft)}</span>
                  {HANDLES.map((h) => (
                    <span
                      key={h}
                      className={`crop-handle h-${h}`}
                      onPointerDown={(e) => startCropDrag(e, h)}
                    />
                  ))}
                </div>
              </div>
            )}
          </>
        ) : cropPx && viewDims ? (
          // 非破坏性裁剪生效：用溢出隐藏容器 + 偏移内图只显示裁剪区域
          <div
            className="viewer-frame"
            style={{
              width: viewDims.w,
              height: viewDims.h,
              transform: `translate(-50%, -50%) translate(${tx}px, ${ty}px) scale(${effectiveZoom})`,
            }}
          >
            <img
              key={page.path}
              className="viewer-img-inner"
              src={convertFileSrc(page.path)}
              alt={page.filename}
              draggable={false}
              onLoad={onImgLoad}
              onError={onImgError}
              style={{
                width: dims!.w,
                height: dims!.h,
                marginLeft: -cropPx.x,
                marginTop: -cropPx.y,
              }}
            />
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

      {/* 顶部工具栏：浏览模式 / 裁剪模式 */}
      <div className="viewer-top">
        {mode === "crop" ? (
          <div
            className="viewer-toolbar crop-toolbar"
            role="toolbar"
            aria-label={t("裁剪操作")}
          >
            <span className="crop-toolbar-title">
              <CropIcon size={14} />
              {t("裁剪")}
            </span>
            <div
              className="crop-ratios"
              role="group"
              aria-label={t("裁剪比例")}
            >
              {CROP_ASPECTS.map((a) => (
                <button
                  key={a.id}
                  className={`viewer-btn viewer-text-btn crop-ratio-btn ${
                    aspectId === a.id ? "active" : ""
                  }`}
                  onClick={() => selectAspect(a.id)}
                  title={
                    a.ratio === null
                      ? t("自由比例")
                      : t("锁定比例 {{label}}", { label: a.label })
                  }
                  aria-pressed={aspectId === a.id}
                >
                  {a.ratio === null ? t("自由") : a.label}
                </button>
              ))}
            </div>
            <span className="viewer-tb-sep" />
            <button
              className="viewer-btn viewer-text-btn"
              onClick={resetDraft}
              title={t("恢复到已应用的裁剪区域")}
            >
              {t("重置")}
            </button>
            <button
              className="viewer-btn viewer-text-btn"
              onClick={cancelCrop}
              title={t("取消本次裁剪（Esc）")}
            >
              {t("取消")}
            </button>
            <span className="viewer-tb-sep" />
            <div className="crop-scope">
              <span className="crop-scope-label">{t("应用到")}</span>
              <div className="crop-scope-menu" ref={scopeRef}>
                <button
                  type="button"
                  className="crop-scope-btn"
                  onClick={() => setScopeOpen((v) => !v)}
                  aria-haspopup="listbox"
                  aria-expanded={scopeOpen}
                  title={t("批量按相同相对区域应用到其他页面")}
                >
                  <span className="crop-scope-btn-label">{currentScopeLabel}</span>
                  <ChevronDownIcon size={12} />
                </button>
                {scopeOpen && (
                  <div
                    className="crop-scope-pop"
                    role="listbox"
                    aria-label={t("裁剪应用范围")}
                  >
                    {scopeOptions.map((o) => {
                      const active = o.id === effectiveScope;
                      return (
                        <button
                          key={o.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          className={`crop-scope-item ${active ? "active" : ""}`}
                          onClick={() => {
                            setScope(o.id);
                            setScopeOpen(false);
                          }}
                        >
                          <span className="crop-scope-item-label">{o.label}</span>
                          {active && <CheckIcon size={13} />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
            <button
              className="crop-apply-btn"
              onClick={applyCrop}
              title={t("应用裁剪（Enter）")}
            >
              {t("应用")}
            </button>
          </div>
        ) : (
          <div
            className="viewer-toolbar"
            role="toolbar"
            aria-label={t("图片操作")}
          >
            <button
              className="viewer-btn"
              onClick={zoomOut}
              disabled={!viewDims || loading}
              title={t("缩小（-）")}
              aria-label={t("缩小")}
            >
              <ZoomOutIcon size={16} />
            </button>
            <span className="viewer-zoom-label" title={t("当前缩放比例")}>
              {zoomPct}%
            </span>
            <button
              className="viewer-btn"
              onClick={zoomIn}
              disabled={!viewDims || loading}
              title={t("放大（+）")}
              aria-label={t("放大")}
            >
              <ZoomInIcon size={16} />
            </button>
            <span className="viewer-tb-sep" />
            <button
              className={`viewer-btn viewer-text-btn ${zoom === null ? "active" : ""}`}
              onClick={fitToWindow}
              disabled={!viewDims}
              title={t("适应窗口（0）")}
            >
              {t("适应")}
            </button>
            <button
              className={`viewer-btn viewer-text-btn ${zoom === 1 ? "active" : ""}`}
              onClick={actualSize}
              disabled={!viewDims}
              title={t("原始大小 1:1（1）")}
            >
              1:1
            </button>
            {hasCropOption && (
              <>
                <span className="viewer-tb-sep" />
                <button
                  className="viewer-btn viewer-crop-btn"
                  onClick={enterCrop}
                  disabled={!canCropNow}
                  title={
                    isGif
                      ? t("GIF 动图暂不支持裁剪")
                      : t("裁剪当前页（非破坏性，不改原图）")
                  }
                  aria-label={t("裁剪当前页")}
                >
                  <CropIcon size={16} />
                </button>
              </>
            )}
            <span className="viewer-tb-sep" />
            <button
              className="viewer-btn viewer-danger"
              onClick={() => onRemove(index)}
              title={t("删除当前页（可在提示条撤销）")}
              aria-label={t("删除当前页")}
            >
              <TrashIcon size={15} />
            </button>
            <span className="viewer-tb-sep" />
            <button
              className="viewer-btn"
              onClick={onClose}
              title={t("关闭（Esc）")}
              aria-label={t("关闭")}
            >
              <CloseIcon size={16} />
            </button>
          </div>
        )}
      </div>

      {/* 上一张 / 下一张（裁剪模式下隐藏，避免误切页丢草稿） */}
      {mode === "view" && (
        <>
          <button
            className="viewer-nav prev"
            onClick={() => onIndexChange(index - 1)}
            disabled={index <= 0}
            title={t("上一张（←）")}
            aria-label={t("上一张")}
          >
            <ChevronLeftIcon size={22} />
          </button>
          <button
            className="viewer-nav next"
            onClick={() => onIndexChange(index + 1)}
            disabled={index >= pages.length - 1}
            title={t("下一张（→）")}
            aria-label={t("下一张")}
          >
            <ChevronRightIcon size={22} />
          </button>
        </>
      )}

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
        <span className="vi-dims">
          {mode === "crop" && draft
            ? formatPixelSize(draft)
            : viewDims
              ? `${viewDims.w} × ${viewDims.h}`
              : "…"}
        </span>
        {mode === "view" && cropPx && (
          <>
            <span className="vi-sep">·</span>
            <span className="vi-crop-tag">{t("已裁剪")}</span>
          </>
        )}
        <span className="vi-sep">·</span>
        <span className="vi-zoom">
          {mode === "crop" ? t("拖动调整选区") : `${displayZoomPct}%`}
        </span>
      </div>
    </div>
  );
}
