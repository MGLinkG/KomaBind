// ===== 列表/网格渲染策略偏好 =====
// 页数不超过上限时，一次性渲染全部页面（配合缩略图全量预热，导入后直接可浏览）；
// 超过上限时自动改为虚拟滚动，只渲染可见区域，避免超长列表卡顿。

export const RENDER_LIMIT_KEY = "komabind.renderLimit";
/** 默认全量渲染上限（页） */
export const DEFAULT_RENDER_LIMIT = 300;
/** 0 表示不设上限（始终全量渲染） */
export const RENDER_LIMIT_OPTIONS: { value: number; label: string }[] = [
  { value: 100, label: "100 页" },
  { value: 300, label: "300 页" },
  { value: 500, label: "500 页" },
  { value: 1000, label: "1000 页" },
  { value: 0, label: "不限" },
];

/** 清洗持久化值：只接受 0（不限）或 20~20000 的整数，其余回退默认值。 */
export function sanitizeRenderLimit(value: unknown): number {
  if (value === 0) return 0;
  if (typeof value === "number" && Number.isFinite(value)) {
    const n = Math.round(value);
    if (n >= 20 && n <= 20000) return n;
  }
  return DEFAULT_RENDER_LIMIT;
}

/** 当前页数是否走全量渲染（不裁剪 DOM）。 */
export function isFullRender(pageCount: number, limit: number): boolean {
  if (limit === 0) return true;
  return pageCount <= limit;
}
