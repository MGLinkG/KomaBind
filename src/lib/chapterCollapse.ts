/**
 * 分话视图「全部收起 / 全部展开」的确定性计算（纯函数，便于行为级测试）。
 *
 * 约定：
 * - 仅统计真实的话（chapters），未分组不参与折叠；
 * - 全部收起时把所有话加入折叠集合，全部展开时只移除这些话的 id，
 *   保留集合中可能存在的其他 id，且不修改传入集合。
 */

export interface CollapsibleChapter {
  id: string;
}

export interface ChapterCollapseAvailability {
  /** 存在话且全部处于折叠态 */
  allCollapsed: boolean;
  /** 存在至少一个未折叠的话（「全部收起」菜单项可用） */
  canCollapseAll: boolean;
  /** 存在至少一个已折叠的话（「全部展开」菜单项可用） */
  canExpandAll: boolean;
}

export function chapterCollapseAvailability(
  chapters: readonly CollapsibleChapter[],
  collapsed: ReadonlySet<string>,
): ChapterCollapseAvailability {
  const total = chapters.length;
  if (total === 0) {
    return { allCollapsed: false, canCollapseAll: false, canExpandAll: false };
  }
  let collapsedCount = 0;
  for (const chapter of chapters) {
    if (collapsed.has(chapter.id)) collapsedCount += 1;
  }
  return {
    allCollapsed: collapsedCount === total,
    canCollapseAll: collapsedCount < total,
    canExpandAll: collapsedCount > 0,
  };
}

/** 批量设置所有话的折叠状态，返回新的集合（不修改原集合）。 */
export function setAllChaptersCollapsed(
  chapters: readonly CollapsibleChapter[],
  collapsed: ReadonlySet<string>,
  shouldCollapse: boolean,
): Set<string> {
  const next = new Set(collapsed);
  for (const chapter of chapters) {
    if (shouldCollapse) next.add(chapter.id);
    else next.delete(chapter.id);
  }
  return next;
}
