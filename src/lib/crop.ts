import type { CropRect, PageImage } from "@/types";

/** 裁剪后最小边长（像素）；与后端 MIN_CROP_PX 保持一致。 */
export const MIN_CROP_PX = 32;

/** 裁剪作用范围。 */
export type CropScope = "page" | "chapter" | "all" | "selected";

/** 裁剪框手柄位置。 */
export type CropHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** 像素矩形（相对已摆正的原图像素坐标）。 */
export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type CropAspectId = "free" | "1:1" | "3:4" | "4:3" | "2:3";

export const CROP_ASPECTS: { id: CropAspectId; label: string; ratio: number | null }[] = [
  { id: "free", label: "自由", ratio: null },
  { id: "1:1", label: "1:1", ratio: 1 },
  { id: "3:4", label: "3:4", ratio: 3 / 4 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
  { id: "2:3", label: "2:3", ratio: 2 / 3 },
];

export function aspectRatioOf(id: CropAspectId): number | null {
  return CROP_ASPECTS.find((a) => a.id === id)?.ratio ?? null;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** 是否 GIF（动图裁剪会丢帧，暂不支持）。 */
export function isGifPath(path: string): boolean {
  return /\.gif$/i.test(path);
}

/** 把像素矩形夹紧到图片范围内并保证最小尺寸（图片本身更小时以图片为限）。 */
export function clampPixelRect(
  rect: PixelRect,
  imgW: number,
  imgH: number,
  minPx = MIN_CROP_PX,
): PixelRect {
  const minW = Math.min(minPx, imgW);
  const minH = Math.min(minPx, imgH);
  const w = clamp(Math.round(rect.w), minW, Math.max(minW, imgW));
  const h = clamp(Math.round(rect.h), minH, Math.max(minH, imgH));
  const x = clamp(Math.round(rect.x), 0, Math.max(0, imgW - w));
  const y = clamp(Math.round(rect.y), 0, Math.max(0, imgH - h));
  return { x, y, w, h };
}

/** 归一化裁剪区域 → 像素矩形（向下取整起点、四舍五入宽高，夹紧边界）。 */
export function pixelRectForCrop(crop: CropRect, imgW: number, imgH: number): PixelRect {
  const x = clamp(Math.floor(crop.x * imgW), 0, Math.max(0, imgW - 1));
  const y = clamp(Math.floor(crop.y * imgH), 0, Math.max(0, imgH - 1));
  const maxW = imgW - x;
  const maxH = imgH - y;
  const w = clamp(Math.round(crop.width * imgW), 1, Math.max(1, maxW));
  const h = clamp(Math.round(crop.height * imgH), 1, Math.max(1, maxH));
  return { x, y, w, h };
}

/** 像素矩形 → 归一化裁剪区域（保留 6 位小数，保证 x + width ≤ 1）。 */
export function normalizeCrop(rect: PixelRect, imgW: number, imgH: number): CropRect {
  const r = clampPixelRect(rect, imgW, imgH);
  const x = round6(clamp(r.x / imgW, 0, 1));
  const y = round6(clamp(r.y / imgH, 0, 1));
  const width = Math.min(round6(clamp(r.w / imgW, 0, 1)), round6(1 - x));
  const height = Math.min(round6(clamp(r.h / imgH, 0, 1)), round6(1 - y));
  return { x, y, width, height };
}

/** 裁剪区域是否实际生效（非空且未覆盖整幅）。 */
export function hasActiveCrop(crop?: CropRect | null): crop is CropRect {
  if (!crop) return false;
  const eps = 1e-4;
  return !(crop.x <= eps && crop.y <= eps && crop.width >= 1 - eps && crop.height >= 1 - eps);
}

/** 由像素矩形判断是否覆盖整幅（用于把「整幅」视为取消裁剪）。 */
export function isFullPixelRect(rect: PixelRect, imgW: number, imgH: number): boolean {
  return rect.x <= 0 && rect.y <= 0 && rect.w >= imgW && rect.h >= imgH;
}

/** 缩略图缓存/请求身份用的裁剪签名（无裁剪时返回空串）。 */
export function cropKey(crop?: CropRect | null): string {
  if (!crop) return "";
  return [crop.x, crop.y, crop.width, crop.height].map((n) => n.toFixed(6)).join(",");
}

/** 平移裁剪框（保持大小，不超出图片）。 */
export function movePixelRect(
  rect: PixelRect,
  dx: number,
  dy: number,
  imgW: number,
  imgH: number,
): PixelRect {
  const base = clampPixelRect(rect, imgW, imgH);
  const x = clamp(Math.round(base.x + dx), 0, Math.max(0, imgW - base.w));
  const y = clamp(Math.round(base.y + dy), 0, Math.max(0, imgH - base.h));
  return { x, y, w: base.w, h: base.h };
}

/** 按锁定比例修正最小宽高，保证宽高都不小于 minPx。 */
function minSizeForRatio(ratio: number | null, minPx: number): { minW: number; minH: number } {
  if (ratio === null) return { minW: minPx, minH: minPx };
  const minW = ratio >= 1 ? minPx * ratio : minPx;
  return { minW, minH: minW / ratio };
}

/**
 * 拖动 8 个手柄之一调整裁剪框。
 * - ratio 为 null：自由比例；
 * - ratio 非空：保持 宽/高 = ratio，角手柄锚定对角、边手柄锚定对边并居中扩展。
 */
export function resizePixelRect(
  rect: PixelRect,
  handle: CropHandle,
  dx: number,
  dy: number,
  imgW: number,
  imgH: number,
  ratio: number | null,
  minPx = MIN_CROP_PX,
): PixelRect {
  const base = clampPixelRect(rect, imgW, imgH, minPx);
  const left0 = base.x;
  const top0 = base.y;
  const right0 = base.x + base.w;
  const bottom0 = base.y + base.h;

  const hx = handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0;
  const vy = handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0;

  if (ratio === null) {
    let left = left0;
    let right = right0;
    let top = top0;
    let bottom = bottom0;
    const minW = Math.min(minPx, imgW);
    const minH = Math.min(minPx, imgH);
    if (hx < 0) left = clamp(left0 + dx, 0, right0 - minW);
    if (hx > 0) right = clamp(right0 + dx, left0 + minW, imgW);
    if (vy < 0) top = clamp(top0 + dy, 0, bottom0 - minH);
    if (vy > 0) bottom = clamp(bottom0 + dy, top0 + minH, imgH);
    return { x: left, y: top, w: right - left, h: bottom - top };
  }

  let { minW, minH } = minSizeForRatio(ratio, minPx);
  // 图片尺寸不足以容纳最小框时按图片上限回退
  const fitMin = () => {
    minW = Math.min(minW, imgW);
    minH = minW / ratio;
    if (minH > imgH) {
      minH = imgH;
      minW = minH * ratio;
    }
  };
  fitMin();

  if (hx !== 0 && vy !== 0) {
    // 角手柄：锚定对角
    const anchorX = hx > 0 ? left0 : right0;
    const anchorY = vy > 0 ? top0 : bottom0;
    const maxW = hx > 0 ? imgW - anchorX : anchorX;
    const maxH = vy > 0 ? imgH - anchorY : anchorY;
    const wantW = Math.max(minW, base.w + dx * hx);
    const wantH = Math.max(minH, base.h + dy * vy);
    let w = Math.max(wantW, wantH * ratio);
    let h = w / ratio;
    const scale = Math.min(1, maxW / w, maxH / h);
    w *= scale;
    h *= scale;
    if (w < minW || h < minH) {
      w = Math.min(minW, maxW);
      h = Math.min(w / ratio, maxH);
      w = h * ratio;
    }
    const x = hx > 0 ? anchorX : anchorX - w;
    const y = vy > 0 ? anchorY : anchorY - h;
    return clampPixelRect({ x, y, w, h }, imgW, imgH, minPx);
  }

  if (hx !== 0) {
    // 左右边手柄：宽度按比例带动高度，垂直方向保持中心
    const anchorX = hx > 0 ? left0 : right0;
    const maxW = hx > 0 ? imgW - anchorX : anchorX;
    let w = clamp(base.w + dx * hx, minW, Math.max(minW, maxW));
    let h = w / ratio;
    if (h > imgH) {
      h = imgH;
      w = h * ratio;
    }
    if (w > maxW) {
      w = maxW;
      h = w / ratio;
    }
    const centerY = top0 + base.h / 2;
    const y = clamp(centerY - h / 2, 0, Math.max(0, imgH - h));
    const x = hx > 0 ? anchorX : anchorX - w;
    return clampPixelRect({ x, y, w, h }, imgW, imgH, minPx);
  }

  // 上下边手柄：高度按比例带动宽度，水平方向保持中心
  const anchorY = vy > 0 ? top0 : bottom0;
  const maxH = vy > 0 ? imgH - anchorY : anchorY;
  let h = clamp(base.h + dy * vy, minH, Math.max(minH, maxH));
  let w = h * ratio;
  if (w > imgW) {
    w = imgW;
    h = w / ratio;
  }
  if (h > maxH) {
    h = maxH;
    w = h * ratio;
  }
  const centerX = left0 + base.w / 2;
  const x = clamp(centerX - w / 2, 0, Math.max(0, imgW - w));
  const y = vy > 0 ? anchorY : anchorY - h;
  return clampPixelRect({ x, y, w, h }, imgW, imgH, minPx);
}

/** 切换比例锁定时，以当前框中心为基准调整为该比例（ratio 为 null 时仅夹紧）。 */
export function applyRatio(
  rect: PixelRect,
  ratio: number | null,
  imgW: number,
  imgH: number,
  minPx = MIN_CROP_PX,
): PixelRect {
  const base = clampPixelRect(rect, imgW, imgH, minPx);
  if (ratio === null) return base;
  let { minW, minH } = minSizeForRatio(ratio, minPx);
  minW = Math.min(minW, imgW);
  minH = Math.min(minH, imgH);
  minW = Math.max(minW, minH * ratio);
  minH = minW / ratio;

  let w = base.w;
  let h = w / ratio;
  if (h > imgH) {
    h = imgH;
    w = h * ratio;
  }
  if (w < minW) {
    w = minW;
    h = w / ratio;
  }
  if (h > imgH) {
    h = imgH;
    w = h * ratio;
  }
  const cx = base.x + base.w / 2;
  const cy = base.y + base.h / 2;
  const x = clamp(cx - w / 2, 0, Math.max(0, imgW - w));
  const y = clamp(cy - h / 2, 0, Math.max(0, imgH - h));
  return clampPixelRect({ x, y, w, h }, imgW, imgH, minPx);
}

/** 裁剪框标签：「宽 × 高 px」。 */
export function formatPixelSize(rect: PixelRect): string {
  return `${Math.round(rect.w)} × ${Math.round(rect.h)}`;
}

export interface CropApplyResult {
  pages: PageImage[];
  /** 实际发生变化的页数 */
  applied: number;
  /** 因 GIF 不支持而跳过的页数 */
  skipped: number;
}

/**
 * 把裁剪区域（null = 恢复原图）应用到指定页面集合，返回新页面数组与统计。
 * 仅生成新的 PageImage 对象（不改原对象）；无变化页保持原引用；GIF 自动跳过。
 */
export function applyCropToPages(
  pages: PageImage[],
  paths: Iterable<string>,
  crop: CropRect | null,
): CropApplyResult {
  const target = new Set(paths);
  const nextKey = cropKey(crop);
  let applied = 0;
  let skipped = 0;
  const next = pages.map((p) => {
    if (!target.has(p.path)) return p;
    if (isGifPath(p.path)) {
      skipped += 1;
      return p;
    }
    if (cropKey(p.crop) === nextKey) return p;
    applied += 1;
    if (crop) return { ...p, crop };
    const { crop: _removed, ...rest } = p;
    return rest;
  });
  return { pages: next, applied, skipped };
}
