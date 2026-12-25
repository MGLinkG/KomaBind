/**
 * 分话视图图片选择逻辑（纯函数，便于行为级测试）。
 *
 * 交互约定：
 * - 普通单击：切换勾选（未选加入、已选取消），因此「全选」后可逐张取消；
 * - Ctrl/⌘ 单击：清空后仅选当前页（快速单选替换）；
 * - Shift 单击：把连选锚点到当前页的整段加入已选，不清空已有选择。
 */

export interface ChapterSelectionArgs {
  /** 当前已选页面路径 */
  selected: ReadonlySet<string>;
  /** 分话视图显示顺序（各话内按整本页序，最后是未分组） */
  displayOrder: readonly string[];
  /** 被点击的页面路径 */
  path: string;
  /** Shift 连选 */
  shiftKey: boolean;
  /** Ctrl/⌘ 单选替换 */
  exclusiveKey: boolean;
  /** 连选锚点在 displayOrder 中的下标，null 表示尚未设置 */
  anchor: number | null;
}

/** 计算一次点击后的新选择集合与新锚点。 */
export function nextChapterSelection({
  selected,
  displayOrder,
  path,
  shiftKey,
  exclusiveKey,
  anchor,
}: ChapterSelectionArgs): { next: Set<string>; nextAnchor: number | null } {
  const clickedIndex = displayOrder.indexOf(path);
  if (clickedIndex < 0) return { next: new Set(selected), nextAnchor: anchor };

  const next = new Set(selected);
  if (shiftKey && anchor !== null) {
    const anchorIndex = Math.min(Math.max(anchor, 0), displayOrder.length - 1);
    const from = Math.min(anchorIndex, clickedIndex);
    const to = Math.max(anchorIndex, clickedIndex);
    for (let i = from; i <= to; i++) next.add(displayOrder[i]);
    return { next, nextAnchor: anchor };
  }
  if (exclusiveKey) {
    next.clear();
    next.add(path);
    return { next, nextAnchor: clickedIndex };
  }
  if (next.has(path)) next.delete(path);
  else next.add(path);
  return { next, nextAnchor: clickedIndex };
}

/** 反转全部页面的勾选状态（全选后可一键清空，未选时可一键全选）。 */
export function invertChapterSelection(
  selected: ReadonlySet<string>,
  allPaths: readonly string[],
): Set<string> {
  const next = new Set<string>();
  for (const path of allPaths) {
    if (!selected.has(path)) next.add(path);
  }
  return next;
}

/** 按话全选 / 取消本话已选：只增减本话路径，不影响其他话与未分组的勾选。 */
export function toggleChapterGroupSelection(
  selected: ReadonlySet<string>,
  groupPaths: readonly string[],
  shouldSelect: boolean,
): Set<string> {
  const next = new Set(selected);
  for (const path of groupPaths) {
    if (shouldSelect) next.add(path);
    else next.delete(path);
  }
  return next;
}
