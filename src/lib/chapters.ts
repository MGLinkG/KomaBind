import { naturalCompare, sanitizeFilename } from "./filename";
import { getLanguage, translate as tr } from "@/i18n";
import type { Chapter, ComicTask, PageImage } from "@/types";

/** 话徽标可选颜色档数（与 tokens.css 的 --ch-0..--ch-5 对应）。 */
export const CHAPTER_COLORS = 6;

const CN_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

/** 数字转中文数字（1–99；0 或大于 99 时退化为阿拉伯数字）。 */
export function toChineseNumber(n: number): string {
  if (!Number.isInteger(n) || n <= 0 || n > 99) return String(n);
  if (n < 10) return CN_DIGITS[n];
  if (n < 20) return n === 10 ? "十" : `十${CN_DIGITS[n - 10]}`;
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return `${CN_DIGITS[tens]}十${ones ? CN_DIGITS[ones] : ""}`;
}

const CN_VALUE: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

/** 解析中文或阿拉伯数字（1–99）；无法识别返回 null。 */
export function parseChapterNumber(raw: string): number | null {
  const s = raw.trim();
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    return n > 0 ? n : null;
  }
  if (!s) return null;
  if (s.includes("十")) {
    const [a, b] = s.split("十");
    const tens = a === "" ? 1 : CN_VALUE[a];
    const ones = b === "" ? 0 : CN_VALUE[b];
    if (tens === undefined || ones === undefined) return null;
    const n = tens * 10 + ones;
    return n > 0 && n <= 99 ? n : null;
  }
  if (s.length === 1) {
    const n = CN_VALUE[s];
    return n !== undefined && n > 0 ? n : null;
  }
  return null;
}

/** 从话名「第 X 话/話」「第 X 章」「X장」「제 X 화」「Chapter/Chapitre/Kapitel/Capítulo N」中解析序号；不符合格式返回 null。 */
export function chapterNumberFromName(name: string): number | null {
  const s = name.trim();
  const zhLike = s.match(/^第\s*(.+?)\s*[话話]$/);
  if (zhLike) return parseChapterNumber(zhLike[1]);
  // 日语默认模板「章 N」
  const ja = s.match(/^章\s*(\d{1,4})$/);
  if (ja) {
    const n = Number(ja[1]);
    return n > 0 ? n : null;
  }
  // 韩语默认模板「N장」
  const koDefault = s.match(/^(\d{1,4})\s*장$/);
  if (koDefault) {
    const n = Number(koDefault[1]);
    return n > 0 ? n : null;
  }
  const ko = s.match(/^제\s*(\d{1,4})\s*화$/);
  if (ko) {
    const n = Number(ko[1]);
    return n > 0 ? n : null;
  }
  const latin = s.match(/^(?:chapter|chapitre|kapitel|cap[ií]tulo)\s+(\d{1,4})$/i);
  if (latin) {
    const n = Number(latin[1]);
    return n > 0 ? n : null;
  }
  return null;
}

/** 按当前界面语言生成第 n 话的默认话名：中文用中文数字，其他语言取对应词典的「第 {{n}} 话」等模板。 */
export function autoChapterName(n: number): string {
  const lang = getLanguage();
  if (lang === "zh") return `第${toChineseNumber(n)}话`;
  if (lang === "zh-hant") return `第${toChineseNumber(n)}話`;
  return tr("第 {{n}} 话", { n });
}

/** 默认话名：取已有话最大序号 + 1；中文为「第一话…」，其他语言取对应词典的「第 {{n}} 话」等模板。 */
export function defaultChapterName(chapters: Pick<Chapter, "name">[]): string {
  let max = 0;
  for (const c of chapters) {
    const n = chapterNumberFromName(c.name);
    if (n !== null && n > max) max = n;
  }
  // 自定义名不占号：仅按已有可解析的最大序号递增，不再用话数量兜底（否则含自定义话时会多跳号）
  return autoChapterName(max + 1);
}

/** 话名前的序号前缀：`1. `（从 1 起，不补零）；未启用编号时返回空串。 */
export function chapterNumberPrefix(index: number, numbered?: boolean): string {
  return numbered ? `${index + 1}. ` : "";
}

/** 按位置拼接带序号前缀的展示名；未启用编号时原样返回 name。 */
export function withChapterNumberPrefix(
  index: number,
  name: string,
  numbered?: boolean,
): string {
  return `${chapterNumberPrefix(index, numbered)}${name}`;
}

/**
 * 话在当前任务中的展示名：启用序号前缀时按当前列表位置拼成「1. 原名」，
 * 否则返回原名。列表顺序变化后前缀自动更新；话不在列表中时退回原名。
 */
export function chapterDisplayName(
  chapters: readonly Pick<Chapter, "id">[],
  chapter: Pick<Chapter, "id" | "name" | "numbered">,
): string {
  if (!chapter.numbered) return chapter.name;
  const index = chapters.findIndex((c) => c.id === chapter.id);
  return index >= 0 ? withChapterNumberPrefix(index, chapter.name, true) : chapter.name;
}

/** 任务是否已启用话序号前缀（添加/移除统一作用于全部话）。 */
export function hasChapterNumbering(
  chapters: readonly Pick<Chapter, "numbered">[],
): boolean {
  return chapters.some((c) => c.numbered);
}

/** 添加/移除全部话序号前缀的结果。 */
export interface ChapterNumberingResult {
  chapters: Chapter[];
  /** 标记实际发生变化的话数；为 0 时 chapters 返回原数组引用 */
  changedCount: number;
}

/**
 * 为全部话添加或移除序号前缀标记：只改展示前缀、不改 name；
 * 全部话已处于目标状态时返回原数组引用，便于调用方跳过更新与提示。
 */
export function setChapterNumbering(
  chapters: Chapter[],
  enabled: boolean,
): ChapterNumberingResult {
  let changedCount = 0;
  const next = chapters.map((c) => {
    if (enabled) {
      if (c.numbered) return c;
      changedCount += 1;
      return { ...c, numbered: true };
    }
    if (!c.numbered) return c;
    changedCount += 1;
    const { numbered: _omitted, ...rest } = c;
    return rest;
  });
  return changedCount > 0
    ? { chapters: next, changedCount }
    : { chapters, changedCount: 0 };
}

/** 生成话的唯一 id。 */
export function newChapterId(): string {
  return `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** 按整本页序过滤出属于该话的页面（话内顺序 = 整本页序）。 */
export function pagesOfChapter(
  pages: PageImage[],
  chapter: Pick<Chapter, "paths">,
): PageImage[] {
  const set = new Set(chapter.paths);
  return pages.filter((p) => set.has(p.path));
}

/** 不属于任何话的页面（保持整本页序）。 */
export function unassignedPages(pages: PageImage[], chapters: Chapter[]): PageImage[] {
  const assigned = new Set<string>();
  for (const c of chapters) {
    for (const p of c.paths) assigned.add(p);
  }
  return pages.filter((p) => !assigned.has(p.path));
}

/** 话内页在整本页序中的下标（升序）。 */
export function chapterPageIndexes(
  pages: PageImage[],
  chapter: Pick<Chapter, "paths">,
): number[] {
  const set = new Set(chapter.paths);
  const indexes: number[] = [];
  pages.forEach((p, i) => {
    if (set.has(p.path)) indexes.push(i);
  });
  return indexes;
}

/** 页码范围说明：连续多页 → 第 X–Y 页；单页 → 第 X 页；不连续 → 共 N 页（不连续）。 */
export function chapterRangeLabel(
  pages: PageImage[],
  chapter: Pick<Chapter, "paths">,
): string {
  const idx = chapterPageIndexes(pages, chapter);
  if (idx.length === 0) return tr("0 页");
  if (idx.length === 1) return tr("第 {{n}} 页", { n: idx[0] + 1 });
  const first = idx[0];
  const last = idx[idx.length - 1];
  if (last - first + 1 === idx.length) {
    return tr("第 {{a}}–{{b}} 页", { a: first + 1, b: last + 1 });
  }
  return tr("共 {{n}} 页（不连续）", { n: idx.length });
}

/**
 * 新增一话：被选页从其他话中移出（同一页只能属于一个话），被移空的话自动删除。
 * 新话的 paths 自动去重并规范为整本页序（如提供 pages）。
 */
export function addChapter(
  chapters: Chapter[],
  chapter: Chapter,
  pages?: PageImage[],
): Chapter[] {
  const normalizedPaths = pages
    ? pages.filter((p) => chapter.paths.includes(p.path)).map((p) => p.path)
    : Array.from(new Set(chapter.paths));
  const moving = new Set(normalizedPaths);
  const cleaned: Chapter[] = [];
  for (const c of chapters) {
    if (c.id === chapter.id) continue;
    if (c.paths.some((p) => moving.has(p))) {
      // 只有原本有页且被全部移走的话才移除；0 页空话不受影响
      const kept = c.paths.filter((p) => !moving.has(p));
      if (kept.length > 0) cleaned.push({ ...c, paths: kept });
      continue;
    }
    cleaned.push(c);
  }
  // 已启用序号前缀时，新话继承编号状态（保持全部话连续编号）；未启用则不带标记
  const numbered = chapter.numbered ?? chapters.some((c) => c.numbered);
  const next: Chapter = {
    ...chapter,
    name: chapter.name.trim(),
    paths: normalizedPaths,
  };
  if (numbered) next.numbered = true;
  return [...cleaned, next];
}

/** 手动重命名话：改名后视为自定义名（清除自动命名标记），不再参与排序后的自动编号。 */
export function renameChapter(chapters: Chapter[], id: string, name: string): Chapter[] {
  const next = name.trim();
  if (!next) return chapters;
  return chapters.map((c) =>
    c.id === id ? { ...c, name: next, autoName: false } : c,
  );
}

/** 自动重编号结果：renamedCount 为实际改名的话数；无变化时 chapters 返回原数组引用。 */
export interface ChapterRenumberResult {
  chapters: Chapter[];
  renamedCount: number;
}

/**
 * 排序后规范默认话名：
 * - 仅 autoName 为 true 的话（系统生成且未手动改名）参与，按出现顺序从 1 连续编号；
 * - 自定义名话不占号、不改名，默认话编号越过它继续递增；
 * - 使用当前界面语言模板生成默认名；无任何变化时返回原数组引用。
 */
export function renumberAutoChapters(chapters: Chapter[]): ChapterRenumberResult {
  let autoIndex = 0;
  let renamedCount = 0;
  let changed = false;
  const next = chapters.map((c) => {
    if (!c.autoName) return c;
    autoIndex += 1;
    const name = autoChapterName(autoIndex);
    if (name === c.name) return c;
    changed = true;
    renamedCount += 1;
    return { ...c, name };
  });
  return changed ? { chapters: next, renamedCount } : { chapters, renamedCount: 0 };
}

/**
 * 话排序：把 activeId 的话移动到 overId 的位置（与 dnd-kit arrayMove 语义一致）；
 * 仅调整话在列表中的顺序，不改动各话页面与整本页序。无变化返回 null。
 */
export function reorderChapters(
  chapters: Chapter[],
  activeId: string,
  overId: string,
): Chapter[] | null {
  const from = chapters.findIndex((c) => c.id === activeId);
  const to = chapters.findIndex((c) => c.id === overId);
  if (from < 0 || to < 0 || from === to) return null;
  const next = chapters.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/**
 * 话名排序键：可解析为章节序号的名称（如「第一话」「Chapter 10」「章 3」「2장」）把序号补零
 * 写回原模板中，使自然排序按序号大小排列；其他自定义话名原样参与自然排序。
 */
function chapterNameSortKey(name: string): string {
  const trimmed = name.trim();
  const n = chapterNumberFromName(trimmed);
  if (n === null) return trimmed;
  const padded = String(n).padStart(6, "0");
  const zh = trimmed.match(/^(第\s*)(.+?)(\s*[话話])$/);
  if (zh) return `${zh[1]}${padded}${zh[3]}`;
  return trimmed.replace(/\d{1,4}/, padded);
}

/**
 * 按话名整理话顺序（类似按文件名自然排序）：
 * - 按原话名自然排序（数字按数值大小比较、忽略大小写与首尾空格），相似前缀的话相邻；
 * - 默认名话（第一话、第二话、Chapter 2、章 3、2장 等）按解析出的序号排列，
 *   不受汉字 / 文本字面顺序影响；
 * - 0 页空话同样参与按名称排序；仅调整话顺序，不改各话页面与整本页序；
 * - 顺序与当前完全一致时返回 null（调用方据此跳过更新与提示）。
 */
export function sortChaptersByName(
  chapters: Chapter[],
  dir: "asc" | "desc" = "asc",
): Chapter[] | null {
  if (chapters.length < 2) return null;
  const sorted = chapters.slice().sort((a, b) => {
    const cmp = naturalCompare(
      chapterNameSortKey(a.name),
      chapterNameSortKey(b.name),
    );
    return dir === "desc" ? -cmp : cmp;
  });
  if (sorted.every((c, i) => c.id === chapters[i].id)) return null;
  return sorted;
}

/**
 * 合并若干话到目标话：
 * - 结果保留在目标话原位置（id 沿用目标话），其他被合并话移除；
 * - 页面取目标话与各被合并话的并集，统一按整本页序排列（忽略已不在页序中的路径）；
 * - 结果话名使用传入名称（调用方负责重名检查与自动后缀）；
 * - 参与合并的任一方启用了序号前缀时，结果话继承编号状态；合并结果视为自定义话名（清除 autoName）。
 * 目标话不存在、未选择其他话或名称为空时返回 null。
 */
export function mergeChapters(
  chapters: Chapter[],
  pages: PageImage[],
  targetId: string,
  sourceIds: readonly string[],
  name: string,
): Chapter[] | null {
  const target = chapters.find((c) => c.id === targetId);
  const trimmed = name.trim();
  if (!target || !trimmed) return null;
  const sourceSet = new Set(sourceIds.filter((id) => id !== targetId));
  if (sourceSet.size === 0) return null;
  const selected = chapters.filter(
    (c) => c.id === targetId || sourceSet.has(c.id),
  );
  if (selected.length < 2) return null;

  const mergedPathSet = new Set<string>();
  for (const chapter of selected) {
    for (const path of chapter.paths) mergedPathSet.add(path);
  }
  const mergedPaths = pages
    .filter((p) => mergedPathSet.has(p.path))
    .map((p) => p.path);

  const numbered = selected.some((c) => c.numbered);
  const { autoName: _autoName, ...base } = target;
  const merged: Chapter = {
    ...base,
    name: trimmed,
    paths: mergedPaths,
  };
  if (numbered) merged.numbered = true;
  else delete merged.numbered;

  const next: Chapter[] = [];
  for (const chapter of chapters) {
    if (chapter.id === targetId) next.push(merged);
    else if (!sourceSet.has(chapter.id)) next.push(chapter);
  }
  return next;
}

/**
 * 创建新话（从其他话移入 paths）后仍保留的话名列表：
 * 仅用于在新建前检查话名重复；会被移空自动删除的话不参与比较。
 */
export function survivingChapterNamesAfterCreate(
  chapters: Chapter[],
  movingPaths: Iterable<string>,
): string[] {
  const moving = new Set(movingPaths);
  return chapters
    .filter(
      (c) => c.paths.length === 0 || c.paths.some((p) => !moving.has(p)),
    )
    .map((c) => c.name);
}

export function removeChapter(chapters: Chapter[], id: string): Chapter[] {
  return chapters.filter((c) => c.id !== id);
}

/** 从所有话中移除指定页面路径，并清掉被移空的话（用于删除页）。 */
export function removePathsFromChapters(chapters: Chapter[], paths: string[]): Chapter[] {
  if (paths.length === 0) return chapters;
  const removed = new Set(paths);
  let changed = false;
  const next: Chapter[] = [];
  for (const c of chapters) {
    if (c.paths.length === 0) {
      // 0 页空话不因删除其他页被连带移除
      next.push(c);
      continue;
    }
    const kept = c.paths.filter((p) => !removed.has(p));
    if (kept.length === c.paths.length) {
      next.push(c);
      continue;
    }
    changed = true;
    if (kept.length > 0) next.push({ ...c, paths: kept });
  }
  return changed ? next : chapters;
}

/** 重命名页面文件后，同步替换所有话中记录的旧路径。 */
export function renamePathInChapters(
  chapters: Chapter[],
  oldPath: string,
  newPath: string,
): Chapter[] {
  if (oldPath === newPath) return chapters;
  let changed = false;
  const next = chapters.map((c) => {
    if (!c.paths.includes(oldPath)) return c;
    changed = true;
    return { ...c, paths: c.paths.map((p) => (p === oldPath ? newPath : p)) };
  });
  return changed ? next : chapters;
}

/** 话的颜色档位（按话在列表中的次序循环）。 */
export function chapterColorIndex(chapters: Chapter[], id: string): number {
  const i = chapters.findIndex((c) => c.id === id);
  return i < 0 ? 0 : i % CHAPTER_COLORS;
}

/**
 * 分话导出的文件主干：默认 `书名-话名`；includeBookTitle 为 false 时只用 `话名`
 * （非法字符清洗后），用于「不带书名前缀」导出选项。
 */
export function chapterFileStem(
  bookTitle: string,
  chapterName: string,
  includeBookTitle = true,
): string {
  return sanitizeFilename(
    includeBookTitle ? `${bookTitle}-${chapterName}` : chapterName,
  );
}

/**
 * 为某一话构造导出用的虚拟任务：
 * - title = `书名-话名`（同时作为文件名与 ComicInfo 的 Title）；
 *   includeBookTitle 为 false 时只用 `话名`
 * - pages = 该话页面（按整本页序）
 * - 空话返回 null（不导出）
 * 其余元数据（作者/系列/卷号/阅读方向）沿用原任务。
 */
export function buildChapterTask(
  task: ComicTask,
  chapter: Chapter,
  includeBookTitle = true,
): ComicTask | null {
  const pages = pagesOfChapter(task.pages, chapter);
  if (pages.length === 0) return null;
  const displayName = chapterDisplayName(task.chapters, chapter);
  return {
    ...task,
    id: `${task.id}::${chapter.id}`,
    title: includeBookTitle ? `${task.title}-${displayName}` : displayName,
    pages,
    chapters: [],
  };
}

/**
 * 未分组页另存导出的文件名主干：默认 `书名-未分组`；includeBookTitle 为 false 时
 * 只有 `未分组`（标签随界面语言）。
 */
export function unassignedFileStem(
  bookTitle: string,
  includeBookTitle = true,
): string {
  const label = tr("未分组");
  return sanitizeFilename(includeBookTitle ? `${bookTitle}-${label}` : label);
}

/**
 * 为未分组页构造导出用的虚拟任务（title 默认 `书名-未分组`；
 * includeBookTitle 为 false 时只用 `未分组`）；没有未分组页时返回 null。
 */
export function buildUnassignedTask(
  task: ComicTask,
  includeBookTitle = true,
): ComicTask | null {
  const pages = unassignedPages(task.pages, task.chapters);
  if (pages.length === 0) return null;
  const label = tr("未分组");
  return {
    ...task,
    id: `${task.id}::unassigned`,
    title: includeBookTitle ? `${task.title}-${label}` : label,
    pages,
    chapters: [],
  };
}

/** 导出规划：每本任务是整本导出，还是按话拆分（可选附带未分组页）。 */
export interface TaskExportPlan {
  /** 没有分话，整本输出 */
  whole: boolean;
  /** 实际交给打包的虚拟任务（已分话时每话一个，可选附未分组任务） */
  drafts: ComicTask[];
  /** 有效话数（有页面的分话） */
  chapterCount: number;
  /** 未分组页数（无论是否包含在 drafts 中，均为此实际数量） */
  unassignedPages: number;
}

/**
 * 规划单本任务的导出：
 * - 未分话：整本一个任务；
 * - 已分话：每话一个任务；includeUnassigned 为 true 且存在未分组页时，
 *   追加一个未分组任务；
 * - includeBookTitle 为 false 时，分话与未分组任务标题（即文件名）都不带书名前缀。
 */
export function planTaskExport(
  task: ComicTask,
  includeUnassigned: boolean,
  includeBookTitle = true,
): TaskExportPlan {
  const unassigned = unassignedPages(task.pages, task.chapters);
  if (task.chapters.length === 0) {
    return {
      whole: true,
      drafts: [task],
      chapterCount: 0,
      unassignedPages: 0,
    };
  }
  const chapterTasks = task.chapters
    .map((c) => buildChapterTask(task, c, includeBookTitle))
    .filter((t): t is ComicTask => t !== null);
  if (chapterTasks.length === 0) {
    // 分话均为 0 页空话（或异常数据）时回退整本，避免导出空列表
    return {
      whole: true,
      drafts: [task],
      chapterCount: 0,
      unassignedPages: 0,
    };
  }
  const drafts = [...chapterTasks];
  if (includeUnassigned && unassigned.length > 0) {
    const extra = buildUnassignedTask(task, includeBookTitle);
    if (extra) drafts.push(extra);
  }
  return {
    whole: false,
    drafts,
    chapterCount: chapterTasks.length,
    unassignedPages: unassigned.length,
  };
}

/**
 * 是否存在至少一话包含页面。0 页空话不参与按话导出，
 * 判断「整本打包 / 按话导出」与导出按钮禁用状态时应使用本函数而非 chapters.length。
 */
export function hasUsableChapters(chapters: Pick<Chapter, "paths">[]): boolean {
  return chapters.some((c) => c.paths.length > 0);
}

/** 可导出的话数量（跳过 0 页空话）。 */
export function countUsableChapters(chapters: Pick<Chapter, "paths">[]): number {
  return chapters.reduce((n, c) => (c.paths.length > 0 ? n + 1 : n), 0);
}

/** 分话页归属移动的目标：某个已有话，或未分组。 */
export type ChapterMoveTarget =
  | { type: "chapter"; id: string }
  | { type: "unassigned" };

/** 分话页归属移动的结果（用于界面提示与撤销）。 */
export interface ChapterMoveResult {
  /** 移动后的分话列表；无实际变化时返回原数组引用 */
  chapters: Chapter[];
  /** 实际发生归属变化的页面路径（按整本页序） */
  movedPaths: string[];
  /** 因页面被全部移出而自动移除的原话及其原索引（按原顺序） */
  removed: { chapter: Chapter; index: number }[];
  /** 移入的话名；移出到未分组或目标不存在时为 null */
  targetName: string | null;
}

/**
 * 把若干页移动到目标话或未分组：
 * - 已在目标话 / 已是未分组的页面会被忽略（不计入 movedPaths）；
 * - 目标话内页序与整本页序保持一致；
 * - 原话被移空时自动删除，并在 removed 中记录原话与原位置；
 * - 无实际变化时返回原 chapters 引用，便于调用方跳过状态更新与提示。
 */
export function movePagesBetweenChapters(
  chapters: Chapter[],
  pages: PageImage[],
  paths: Iterable<string>,
  target: ChapterMoveTarget,
): ChapterMoveResult {
  const order = new Map<string, number>();
  pages.forEach((p, i) => order.set(p.path, i));

  const wanted = new Set<string>();
  for (const path of paths) {
    if (order.has(path)) wanted.add(path);
  }
  const wantedSorted = [...wanted].sort((a, b) => order.get(a)! - order.get(b)!);

  const targetChapter =
    target.type === "chapter" ? chapters.find((c) => c.id === target.id) : undefined;
  if (target.type === "chapter" && !targetChapter) {
    return { chapters, movedPaths: [], removed: [], targetName: null };
  }
  const targetId = target.type === "chapter" ? target.id : null;

  const owners = new Map<string, string>();
  for (const c of chapters) {
    for (const p of c.paths) owners.set(p, c.id);
  }
  const effective = wantedSorted.filter((p) => (owners.get(p) ?? null) !== targetId);
  const targetName = targetChapter?.name ?? null;
  if (effective.length === 0) {
    return { chapters, movedPaths: [], removed: [], targetName };
  }

  const moving = new Set(effective);
  const removed: { chapter: Chapter; index: number }[] = [];
  const next: Chapter[] = [];
  chapters.forEach((c, index) => {
    if (c.id === targetId) {
      const merged = new Set([...c.paths, ...effective].filter((p) => order.has(p)));
      const nextPaths = [...merged].sort((a, b) => order.get(a)! - order.get(b)!);
      next.push({ ...c, paths: nextPaths });
      return;
    }
    if (c.paths.length === 0) {
      // 空话不参与移出，也不会被当作被移空的话移除
      next.push(c);
      return;
    }
    const kept = c.paths.filter((p) => !moving.has(p));
    if (kept.length === 0) {
      removed.push({ chapter: c, index });
      return;
    }
    next.push(kept.length === c.paths.length ? c : { ...c, paths: kept });
  });

  return { chapters: next, movedPaths: effective, removed, targetName };
}

/** 选中页对已有分话的影响（用于创建话弹窗提示）。 */
export interface ChapterSelectionImpact {
  /** 原话名称 */
  name: string;
  /** 从该话移入新话的页数 */
  moved: number;
  /** 移出后原话是否会被清空 */
  emptied: boolean;
}

/** 计算当前选中的页面会从哪些已有话移出，以及是否会把原话移空。 */
export function selectionChapterImpact(
  chapters: Chapter[],
  selectedPaths: Iterable<string>,
): ChapterSelectionImpact[] {
  const selected = new Set(selectedPaths);
  if (selected.size === 0) return [];
  const impacts: ChapterSelectionImpact[] = [];
  for (const c of chapters) {
    const moved = c.paths.filter((p) => selected.has(p)).length;
    if (moved === 0) continue;
    impacts.push({
      name: chapterDisplayName(chapters, c),
      moved,
      emptied: moved === c.paths.length,
    });
  }
  return impacts;
}

/**
 * 组内拖拽排序：把若干页作为整体移到 targetPath 所在位置。
 * - 仅允许组内页面参与；targetPath 不能在移动集合中；
 * - 只重排该组在整本页序中占据的槽位，其他话/未分组页面的相对位置与下标保持不变；
 * - 位置语义与 dnd-kit 的 arrayMove 一致：目标位置取 targetPath 在该组当前展示顺序中的下标；
 * - 无变化返回 null，便于调用方跳过状态更新。
 */
export function reorderGroupPages(
  pages: PageImage[],
  memberPaths: Iterable<string>,
  movingPaths: Iterable<string>,
  targetPath: string,
): PageImage[] | null {
  const indexOf = new Map<string, number>();
  pages.forEach((p, i) => indexOf.set(p.path, i));

  const memberSet = new Set<string>();
  for (const path of memberPaths) {
    if (indexOf.has(path)) memberSet.add(path);
  }
  if (!memberSet.has(targetPath)) return null;

  const movingSet = new Set<string>();
  for (const path of movingPaths) {
    if (!memberSet.has(path)) continue;
    // 目标页不能同时是被拖动的页面
    if (path === targetPath) return null;
    movingSet.add(path);
  }
  if (movingSet.size === 0) return null;

  const display = pages.filter((p) => memberSet.has(p.path)).map((p) => p.path);
  const targetIndex = display.indexOf(targetPath);
  const remaining = display.filter((p) => !movingSet.has(p));
  const movingOrdered = display.filter((p) => movingSet.has(p));
  const insertAt = Math.min(targetIndex, remaining.length);
  const nextDisplay = [
    ...remaining.slice(0, insertAt),
    ...movingOrdered,
    ...remaining.slice(insertAt),
  ];
  if (nextDisplay.every((p, i) => p === display[i])) return null;

  const pageByPath = new Map(pages.map((p) => [p.path, p]));
  const nextPages = pages.slice();
  let cursor = 0;
  for (let i = 0; i < nextPages.length; i++) {
    if (!memberSet.has(nextPages[i].path)) continue;
    const nextPath = nextDisplay[cursor++];
    nextPages[i] = pageByPath.get(nextPath)!;
  }
  return nextPages;
}

/**
 * 把若干页作为连续块从整本页序中取出，插到 targetPath 之前/之后。
 * 其他页面相对顺序不变；targetPath 不能属于移动集合。无变化返回 null。
 */
export function movePagesNearTarget(
  pages: PageImage[],
  movingPaths: Iterable<string>,
  targetPath: string,
  side: "before" | "after",
): PageImage[] | null {
  const existing = new Set(pages.map((p) => p.path));
  if (!existing.has(targetPath)) return null;
  const movingSet = new Set<string>();
  for (const path of movingPaths) {
    if (!existing.has(path)) continue;
    // 目标页不能同时是被拖动的页面
    if (path === targetPath) return null;
    movingSet.add(path);
  }
  if (movingSet.size === 0) return null;

  const movingPages = pages.filter((p) => movingSet.has(p.path));
  const remaining = pages.filter((p) => !movingSet.has(p.path));
  const targetIndex = remaining.findIndex((p) => p.path === targetPath);
  if (targetIndex < 0) return null;
  const insertAt = side === "before" ? targetIndex : targetIndex + 1;
  const next = [
    ...remaining.slice(0, insertAt),
    ...movingPages,
    ...remaining.slice(insertAt),
  ];
  if (next.every((p, i) => p.path === pages[i].path)) return null;
  return next;
}
