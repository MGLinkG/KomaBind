// ===== 图片整理区缩放档位：列表与网格各自独立 =====

export type ZoomView = "list" | "grid" | "chapters";

/**
 * 网格缩放档位（相对基准列宽 150px、缩略图高 132px 等比缩放）：
 * 60% → 90px 列宽 / 79px 缩略图；200% → 300px 列宽 / 264px 缩略图。
 */
export const GRID_ZOOM_LEVELS = [0.6, 0.8, 1, 1.25, 1.5, 2] as const;

/**
 * 列表缩放档位（相对基准行高 42px、缩略图 30×38、文件名 13px）：
 * 80% → 34px 行高 / 24×30 缩略图；150% → 63px 行高 / 45×57 缩略图。
 */
export const LIST_ZOOM_LEVELS = [0.8, 1, 1.25, 1.5] as const;

/**
 * 分话视图缩放档位（沿用网格 6 档，相对基准列宽 96px 等比缩放）：
 * 60% → 最小约 60px 列宽；200% → 192px 列宽。
 */
export const CHAPTER_ZOOM_LEVELS = [0.6, 0.8, 1, 1.25, 1.5, 2] as const;

export function zoomLevels(view: ZoomView): readonly number[] {
  if (view === "grid") return GRID_ZOOM_LEVELS;
  if (view === "chapters") return CHAPTER_ZOOM_LEVELS;
  return LIST_ZOOM_LEVELS;
}

/** 1×（100%）在档位表中的下标 */
export function defaultZoomIndex(view: ZoomView): number {
  const idx = zoomLevels(view).indexOf(1);
  return idx < 0 ? 0 : idx;
}

/** 把持久化/外部传入的值收敛为合法档位下标；非法值回退到默认 100%。 */
export function sanitizeZoomIndex(view: ZoomView, value: unknown): number {
  const max = zoomLevels(view).length - 1;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) {
    return defaultZoomIndex(view);
  }
  return value;
}

export function clampZoomIndex(view: ZoomView, index: number): number {
  const max = zoomLevels(view).length - 1;
  return Math.max(0, Math.min(max, index));
}

/** 档位缩放值 → 界面显示的百分比文案（0.8 → "80%"）。 */
export function zoomPercentLabel(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}
