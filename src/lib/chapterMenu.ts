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

/** 操作集合中是否存在属于某个话的页面（决定「移出话」是否可用）。 */
export function hasChapterOwnership(
  paths: readonly string[],
  ownerByPath: ReadonlyMap<string, string>,
): boolean {
  return paths.some((path) => ownerByPath.has(path));
}
