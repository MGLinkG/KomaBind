import type { Chapter, ComicTask, PageImage } from "@/types";
import { defaultChapterName, newChapterId } from "./chapters";

/** 追加图片时可按分组新建的话（仅使用路径集合；组名不参与默认话名生成）。 */
export interface AppendChapterGroup {
  paths: string[];
}

/** 一次追加图片的计算结果：页面与话均为新数组（无新页时返回 null，由调用方提示已全部跳过）。 */
export interface AppendImagesPlan {
  pages: PageImage[];
  chapters: Chapter[];
  /** 实际新增页数（去重后） */
  added: number;
  /** 因路径已存在而跳过的页数 */
  skipped: number;
  /** 新建的话数（无新页的组不建话） */
  createdChapters: number;
}

/**
 * 计算向任务追加图片后的新状态：
 * - 按路径去重（已有页 + 本次入参内部重复），保留首次出现顺序；
 * - 新页原始序号接在已有页面之后，页序追加到末尾；
 * - 传入 chapterGroups 时为「仍有新页」的组依次追加默认名话（autoName: true），
 *   全部页都已存在或未传入分组时不改动 chapters（保持原引用，便于撤销时做身份校验）。
 */
export function planAppendImages(
  task: Pick<ComicTask, "pages" | "chapters">,
  incoming: PageImage[],
  chapterGroups: AppendChapterGroup[] = [],
): AppendImagesPlan | null {
  const existing = new Set(task.pages.map((p) => p.path));
  const fresh: PageImage[] = [];
  for (const page of incoming) {
    if (existing.has(page.path)) continue;
    existing.add(page.path);
    fresh.push(page);
  }
  const skipped = incoming.length - fresh.length;
  if (fresh.length === 0) return null;

  const nextOrig =
    task.pages.reduce((max, p) => Math.max(max, p.origIndex ?? -1), -1) + 1;
  const pages: PageImage[] = [
    ...task.pages,
    ...fresh.map((p, i) => ({ ...p, origIndex: nextOrig + i })),
  ];

  let chapters = task.chapters;
  let createdChapters = 0;
  if (chapterGroups.length > 0) {
    const freshSet = new Set(fresh.map((p) => p.path));
    let acc = [...task.chapters];
    for (const group of chapterGroups) {
      const paths: string[] = [];
      const used = new Set<string>();
      for (const path of group.paths) {
        if (!freshSet.has(path) || used.has(path)) continue;
        used.add(path);
        paths.push(path);
      }
      if (paths.length === 0) continue;
      const chapter: Chapter = {
        id: newChapterId(),
        name: defaultChapterName(acc),
        paths,
        autoName: true,
        // 当前任务已启用序号前缀时，新建的话同样继承编号
        ...(acc.some((c) => c.numbered) ? { numbered: true } : {}),
      };
      acc = [...acc, chapter];
      createdChapters += 1;
    }
    if (createdChapters > 0) chapters = acc;
  }

  return {
    pages,
    chapters,
    added: fresh.length,
    skipped,
    createdChapters,
  };
}
