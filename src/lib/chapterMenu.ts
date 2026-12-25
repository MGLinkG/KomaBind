import type { Chapter } from "@/types";

/**
 * 右键菜单操作涉及的目标页面集合（按分话视图显示顺序）：
 * - 选择分话模式下，只要已有勾选，右键任意位置（已选页 / 未选页 / 话头部 / 空白）
 *   均操作全部已选页（可跨多个话）；
 * - 否则只操作右键命中的这一页；命中空白/头部且未在选择勾选时返回空集合。
 */
export function resolveContextPaths(
  pagePath: string | null,
  selecting: boolean,
  selectedPaths: ReadonlySet<string>,
  displayOrder: readonly string[],
): string[] {
  if (selecting && selectedPaths.size > 0) {
    const picked = displayOrder.filter((path) => selectedPaths.has(path));
    // 勾选路径全部已失效（不在当前页面列表）时回退到右键命中的单页
    if (picked.length > 0) return picked;
  }
  return pagePath ? [pagePath] : [];
}

/**
 * 「添加到话」的目标话列表：保持话列表顺序，包含 0 页空话；
 * 排除操作集合全部页面都已在其中的话（移入不会产生任何归属变化）。
 */
export function availableMoveTargets(
  chapters: readonly Chapter[],
  paths: readonly string[],
  ownerByPath: ReadonlyMap<string, string>,
): Chapter[] {
  if (paths.length === 0) return [];
  return chapters.filter(
    (chapter) => !paths.every((path) => ownerByPath.get(path) === chapter.id),
  );
}

/**
 * 「添加到话」搜索筛选：按显示话名（含序号前缀）做忽略大小写、忽略首尾空格的
 * 子串匹配，保持原话顺序；关键字为空（或仅空白）时返回全部目标。
 */
export function filterChapterTargets<T>(
  targets: readonly T[],
  query: string,
  displayName: (target: T) => string,
): T[] {
  const keyword = query.trim().toLowerCase();
  if (!keyword) return [...targets];
  return targets.filter((target) =>
    displayName(target).toLowerCase().includes(keyword),
  );
}

/** 操作集合中是否存在属于某个话的页面（决定「移出话」是否可用）。 */
export function hasChapterOwnership(
  paths: readonly string[],
  ownerByPath: ReadonlyMap<string, string>,
): boolean {
  return paths.some((path) => ownerByPath.has(path));
}

/**
 * 右键菜单滚动时的收起判定：
 * - 菜单内部滚动（包括「添加到话」子菜单自身的滚轮与拖动滚动条）不应收起菜单，
 *   否则长话列表无法滚动选择；
 * - 无 closest 的非元素目标（document / window 等）通常是 WebView 自身为露显聚焦输入框
 *   而做的滚动定位，并非用户在滚动菜单外内容，也不收起；
 * - 仅菜单外真实元素发生滚动时才收起菜单。
 */
export function shouldDismissMenuOnScroll(target: unknown): boolean {
  if (
    target &&
    typeof target === "object" &&
    "closest" in target &&
    typeof (target as { closest?: unknown }).closest === "function"
  ) {
    return (
      (target as { closest: (selector: string) => unknown }).closest(
        ".ctx-menu",
      ) === null
    );
  }
  return false;
}
