import type { Chapter, ComicTask, PageImage, ReadingDirection } from "@/types";
import { chapterDisplayName, withChapterNumberPrefix } from "./chapters";

/** 页面被移除时的原任务元数据快照：原任务不存在时用于按原设置重建任务。 */
export interface RecycleTaskMeta {
  id: string;
  title: string;
  author: string;
  series: string;
  volume: string;
  readingDirection: ReadingDirection;
  sourceDir: string | null;
  /** 从 CBZ 导入时的原 CBZ 路径（重建时保留「覆盖原 CBZ」能力） */
  sourceCbz?: string;
  /** 删除时该任务在任务队列中的位置（重建时尽量回到原位置） */
  taskIndex: number;
}

/** 页面被移除时所在话的快照；未分组页为 null。 */
export interface RecycleChapterRef {
  id: string;
  name: string;
  /** 是否为系统默认名（重建原话时保留自动命名标记） */
  autoName?: boolean;
  /** 删除时是否启用序号前缀（原话已不存在时用于回收站展示名） */
  numbered?: boolean;
  /** 删除时该话在任务分话列表中的位置（重建时尽量回到原位置，也用于展示序号前缀） */
  index: number;
}

/** 单页移除记录：保留原任务元数据、页面本身、原页位与左右邻居路径。 */
export interface RecyclePageEntry {
  kind: "page";
  id: string;
  deletedAt: number;
  task: RecycleTaskMeta;
  page: PageImage;
  /** 删除时在任务整本页序中的 0 起下标（邻居缺失时的兜底插入位置，也用于展示原页码） */
  index: number;
  /** 删除时的上一页路径：还原时若它仍在任务中则插到它后面 */
  prevPath: string | null;
  /** 删除时的下一页路径：还原时若它仍在任务中则插到它前面 */
  nextPath: string | null;
  chapter: RecycleChapterRef | null;
}

/** 整本任务移除记录：保存完整快照（页序、分话含空话、元数据）。 */
export interface RecycleTaskEntry {
  kind: "task";
  id: string;
  deletedAt: number;
  task: ComicTask;
  /** 删除时该任务在任务队列中的位置 */
  taskIndex: number;
}

export type RecycleEntry = RecyclePageEntry | RecycleTaskEntry;

/** 未分组小节的固定 key 与排序值（始终排在已分话小节之后）。 */
export const UNASSIGNED_SECTION_KEY = "unassigned";
const UNASSIGNED_ORDER = Number.MAX_SAFE_INTEGER;

/** 生成回收站条目的唯一 id。 */
export function newRecycleId(kind: "page" | "task" = "page"): string {
  return `rb_${kind}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

function taskMetaOf(task: ComicTask, taskIndex: number): RecycleTaskMeta {
  return {
    id: task.id,
    title: task.title,
    author: task.author,
    series: task.series,
    volume: task.volume,
    readingDirection: task.readingDirection,
    sourceDir: task.sourceDir,
    ...(task.sourceCbz ? { sourceCbz: task.sourceCbz } : {}),
    taskIndex,
  };
}

function clonePage(page: PageImage): PageImage {
  return page.crop ? { ...page, crop: { ...page.crop } } : { ...page };
}

function cloneTask(task: ComicTask): ComicTask {
  return {
    ...task,
    pages: task.pages.map(clonePage),
    chapters: task.chapters.map((c) => ({ ...c, paths: [...c.paths] })),
  };
}

export interface AddPageDeletionInput {
  task: ComicTask;
  /** 删除前该页在任务整本页序中的下标 */
  pageIndex: number;
  /** 删除前该任务在任务队列中的位置 */
  taskIndex: number;
  now: number;
  id?: string;
}

/**
 * 记录一次单页移除：保存页面、原页位、左右邻居与所属话快照。
 * 同一任务中同一路径只保留最新一条记录（避免重复项与过期位置）。
 */
export function addPageDeletion(
  entries: RecycleEntry[],
  input: AddPageDeletionInput,
): RecycleEntry[] {
  const { task, pageIndex, taskIndex, now } = input;
  const page = task.pages[pageIndex];
  if (!page) return entries;
  const chapterIndex = task.chapters.findIndex((c) => c.paths.includes(page.path));
  const chapter =
    chapterIndex >= 0
      ? {
          id: task.chapters[chapterIndex].id,
          name: task.chapters[chapterIndex].name,
          ...(task.chapters[chapterIndex].autoName ? { autoName: true } : {}),
          ...(task.chapters[chapterIndex].numbered ? { numbered: true } : {}),
          index: chapterIndex,
        }
      : null;
  const id = input.id ?? newRecycleId("page");
  const entry: RecyclePageEntry = {
    kind: "page",
    id,
    deletedAt: now,
    task: taskMetaOf(task, taskIndex),
    page: clonePage(page),
    index: pageIndex,
    prevPath: task.pages[pageIndex - 1]?.path ?? null,
    nextPath: task.pages[pageIndex + 1]?.path ?? null,
    chapter,
  };
  const rest = entries.filter(
    (e) =>
      e.id !== id &&
      !(e.kind === "page" && e.task.id === task.id && e.page.path === page.path),
  );
  return [entry, ...rest];
}

export interface AddTaskDeletionInput {
  task: ComicTask;
  /** 删除前该任务在任务队列中的位置 */
  taskIndex: number;
  now: number;
  id?: string;
}

/**
 * 记录一次整本任务移除：保存完整任务快照（页序、分话与 0 页空话、元数据）。
 * 同一任务只保留一条整本快照；快照中仍包含的页面的旧单页记录会一并清理。
 */
export function addTaskDeletion(
  entries: RecycleEntry[],
  input: AddTaskDeletionInput,
): RecycleEntry[] {
  const { task, taskIndex, now } = input;
  const id = input.id ?? newRecycleId("task");
  const snapshot = cloneTask(task);
  const snapshotPaths = new Set(snapshot.pages.map((p) => p.path));
  const entry: RecycleTaskEntry = {
    kind: "task",
    id,
    deletedAt: now,
    task: snapshot,
    taskIndex,
  };
  const rest = entries.filter((e) => {
    if (e.id === id) return false;
    if (e.kind === "task" && e.task.id === task.id) return false;
    if (
      e.kind === "page" &&
      e.task.id === task.id &&
      snapshotPaths.has(e.page.path)
    ) {
      return false;
    }
    return true;
  });
  return [entry, ...rest];
}

/** 按 id 移除回收站记录（彻底删除 / 清空 / 撤销联动）。 */
export function removeRecycleEntries(
  entries: RecycleEntry[],
  ids: Iterable<string>,
): RecycleEntry[] {
  const set = new Set(ids);
  if (set.size === 0) return entries;
  const next = entries.filter((e) => !set.has(e.id));
  return next.length === entries.length ? entries : next;
}

/** 回收站记录条数（侧栏角标与汇总使用）。 */
export function recycleItemCount(entries: RecycleEntry[]): number {
  return entries.length;
}

/** 回收站中待恢复的页面总数（整本快照按页数计）。 */
export function recyclePageCount(entries: RecycleEntry[]): number {
  return entries.reduce(
    (n, e) => n + (e.kind === "task" ? e.task.pages.length : 1),
    0,
  );
}

/** 某个任务分组下的全部回收站记录（整本快照与单页记录共用任务 id）。 */
export function entriesOfGroup(
  entries: RecycleEntry[],
  taskId: string,
): RecycleEntry[] {
  return entries.filter((e) => e.task.id === taskId);
}

/** 回收站内任务分组下的单页小节（按原话划分；未分组单独一节并排在最后）。 */
export interface RecycleChapterSection {
  /** `ch:<话 id>` 或 `unassigned` */
  key: string;
  chapterId: string | null;
  /** 话名；未分组为 null。原话尚在任务中时取当前话名，否则取删除时快照名 */
  name: string | null;
  /** 排序用原话位置 */
  order: number;
  entries: RecyclePageEntry[];
}

/** 回收站内的任务分组：一级始终按原任务折叠，组内按原话自适应分小节。 */
export interface RecycleTaskGroup {
  taskId: string;
  /** 任务名：任务仍在用当前名，否则用删除时快照名 */
  title: string;
  /** 最近一次删除的时间 */
  latestDeletedAt: number;
  /** 记录条数（单页 + 整本快照） */
  itemCount: number;
  /** 待恢复页数（单页按 1 页、整本按快照页数） */
  pageCount: number;
  taskEntries: RecycleTaskEntry[];
  pageEntries: RecyclePageEntry[];
  /** 单页记录按原话划分的小节（无单页记录时为空） */
  sections: RecycleChapterSection[];
  /** 单页记录跨 2 个及以上小节（含未分组）时才显示二级小节标题 */
  showSections: boolean;
}

function sectionOrderOf(
  entry: RecyclePageEntry,
  liveTask: ComicTask | undefined,
): number {
  if (!entry.chapter) return UNASSIGNED_ORDER;
  if (liveTask) {
    const i = liveTask.chapters.findIndex((c) => c.id === entry.chapter!.id);
    if (i >= 0) return i;
  }
  return entry.chapter.index;
}

function sectionNameOf(
  entry: RecyclePageEntry,
  liveTask: ComicTask | undefined,
): string | null {
  if (!entry.chapter) return null;
  const live = liveTask?.chapters.find((c) => c.id === entry.chapter!.id);
  if (live && liveTask) return chapterDisplayName(liveTask.chapters, live);
  // 原话已不存在：按删除时的位置与编号状态还原展示名
  return withChapterNumberPrefix(
    entry.chapter.index,
    entry.chapter.name,
    entry.chapter.numbered,
  );
}

/**
 * 将回收站记录按原任务分组（供弹窗渲染）：
 * - 一级始终按原任务分组，组内整本任务快照置顶、单页记录按原话分小节；
 * - 任务仍在队列中时标题与话名取实时值，否则取删除时快照；
 * - 分组按最近删除时间倒序，组内记录按删除时间倒序；
 * - 仅有单页记录来自 2 个及以上原话（含未分组）时 showSections 为 true。
 */
export function groupRecycleEntries(
  entries: RecycleEntry[],
  liveTasks: ComicTask[],
): RecycleTaskGroup[] {
  const liveById = new Map(liveTasks.map((t) => [t.id, t]));
  const byTask = new Map<
    string,
    { taskEntries: RecycleTaskEntry[]; pageEntries: RecyclePageEntry[] }
  >();
  for (const e of entries) {
    const taskId = e.kind === "task" ? e.task.id : e.task.id;
    let bucket = byTask.get(taskId);
    if (!bucket) {
      bucket = { taskEntries: [], pageEntries: [] };
      byTask.set(taskId, bucket);
    }
    if (e.kind === "task") bucket.taskEntries.push(e);
    else bucket.pageEntries.push(e);
  }

  const groups: RecycleTaskGroup[] = [];
  for (const [taskId, bucket] of byTask) {
    const live = liveById.get(taskId);
    const taskEntries = [...bucket.taskEntries].sort(
      (a, b) => b.deletedAt - a.deletedAt || a.id.localeCompare(b.id),
    );
    const pageEntries = [...bucket.pageEntries].sort(
      (a, b) =>
        b.deletedAt - a.deletedAt || a.index - b.index || a.id.localeCompare(b.id),
    );
    const title =
      live?.title ||
      taskEntries[0]?.task.title ||
      pageEntries[0]?.task.title ||
      "";

    const sectionMap = new Map<string, RecycleChapterSection>();
    for (const entry of pageEntries) {
      const key = entry.chapter
        ? `ch:${entry.chapter.id}`
        : UNASSIGNED_SECTION_KEY;
      let section = sectionMap.get(key);
      if (!section) {
        section = {
          key,
          chapterId: entry.chapter?.id ?? null,
          name: sectionNameOf(entry, live),
          order: sectionOrderOf(entry, live),
          entries: [],
        };
        sectionMap.set(key, section);
      }
      section.entries.push(entry);
    }
    const sections = [...sectionMap.values()].sort(
      (a, b) => a.order - b.order || a.key.localeCompare(b.key),
    );

    const all = [...taskEntries, ...pageEntries];
    const latestDeletedAt = all.reduce((m, e) => Math.max(m, e.deletedAt), 0);
    const pageCount = taskEntries.reduce(
      (n, e) => n + e.task.pages.length,
      pageEntries.length,
    );
    groups.push({
      taskId,
      title,
      latestDeletedAt,
      itemCount: all.length,
      pageCount,
      taskEntries,
      pageEntries,
      sections,
      showSections: sections.length > 1,
    });
  }
  groups.sort(
    (a, b) => b.latestDeletedAt - a.latestDeletedAt || a.taskId.localeCompare(b.taskId),
  );
  return groups;
}

/** 重建任务时的新任务 id（整本快照还原遇到同 id 任务冲突时使用）。 */
export type NewTaskIdFactory = () => string;

export interface RestoreRecycleOptions {
  /** 还原整本快照遇到同 id 任务时生成新 id；默认用随机 id */
  newTaskId?: NewTaskIdFactory;
}

export interface CreatedTaskInfo {
  id: string;
  title: string;
  /** missing = 原任务已不存在而重建；conflict = 整本快照 id 与现有任务冲突而另建 */
  reason: "missing" | "conflict";
}

export interface RestoreRecycleResult {
  tasks: ComicTask[];
  /** 应被移出回收站的记录 id（被还原的条目；含因页面已在任务中而跳过的条目） */
  removedEntryIds: string[];
  /** 还原的整本任务数（含冲突另建） */
  restoredTasks: number;
  /** 还原的页面总数（单页还原 + 整本快照页数） */
  restoredPages: number;
  /** 因页面已在目标任务中而跳过的文件名（条目仍会从回收站清除） */
  skippedExisting: string[];
  /** 本次还原新建的任务（原任务缺失重建或冲突另建） */
  createdTasks: CreatedTaskInfo[];
  /** 最后受影响的目标任务 id，供界面自动切换选中 */
  targetTaskId: string | null;
}

function insertTaskAt(tasks: ComicTask[], task: ComicTask, index: number): ComicTask[] {
  const at = Math.min(Math.max(0, index), tasks.length);
  return [...tasks.slice(0, at), task, ...tasks.slice(at)];
}

function taskFromMeta(meta: RecycleTaskMeta): ComicTask {
  return {
    id: meta.id,
    title: meta.title,
    author: meta.author,
    series: meta.series,
    volume: meta.volume,
    readingDirection: meta.readingDirection,
    sourceDir: meta.sourceDir,
    ...(meta.sourceCbz ? { sourceCbz: meta.sourceCbz } : {}),
    pages: [],
    chapters: [],
  };
}

/**
 * 还原页面的插入下标：优先插回删除时的下一页之前，其次上一页之后，
 * 两者都不在了再退回原下标（夹在当前页数内）。这样即使中间还有未还原的页面，
 * 多次还原也能保持原有相对页序。
 */
export function restoreInsertIndex(
  pages: PageImage[],
  entry: Pick<RecyclePageEntry, "prevPath" | "nextPath" | "index">,
): number {
  if (entry.nextPath) {
    const i = pages.findIndex((p) => p.path === entry.nextPath);
    if (i >= 0) return i;
  }
  if (entry.prevPath) {
    const i = pages.findIndex((p) => p.path === entry.prevPath);
    if (i >= 0) return i + 1;
  }
  return Math.min(Math.max(0, entry.index), pages.length);
}

function attachPageToChapter(
  chapters: Chapter[],
  page: PageImage,
  snap: RecycleChapterRef | null,
): Chapter[] {
  if (!snap) return chapters;
  const existingIndex = chapters.findIndex((c) => c.id === snap.id);
  if (existingIndex >= 0) {
    const existing = chapters[existingIndex];
    if (existing.paths.includes(page.path)) return chapters;
    return chapters.map((c, i) =>
      i === existingIndex ? { ...c, paths: [...c.paths, page.path] } : c,
    );
  }
  const created: Chapter = {
    id: snap.id,
    name: snap.name,
    paths: [page.path],
    ...(snap.autoName ? { autoName: true } : {}),
    // 还原时按当前任务的编号状态继承前缀，避免已移除前缀后又单独出现带前缀的话
    ...(chapters.some((c) => c.numbered) ? { numbered: true } : {}),
  };
  const at = Math.min(Math.max(0, snap.index), chapters.length);
  return [...chapters.slice(0, at), created, ...chapters.slice(at)];
}

/**
 * 还原回收站记录（纯函数，不修改入参）：
 * 1. 先还原选中的整本任务快照（回到原任务队列位置）；若同 id 任务已存在则另建新任务并记录冲突；
 * 2. 再按原任务分组还原单页记录：原任务存在则插回原页位与原话；不存在则用元数据快照重建任务；
 *    若页面已在目标任务中则跳过并提示（条目仍被清除）；
 * 3. 同一任务的多条单页记录按原下标升序依次插入，并结合左右邻居路径尽量回到原位；
 * 4. 所有被选中的有效条目都从回收站移除。
 */
export function restoreRecycleEntries(
  tasks: ComicTask[],
  entries: RecycleEntry[],
  ids: Iterable<string>,
  opts: RestoreRecycleOptions = {},
): RestoreRecycleResult {
  const idSet = new Set(ids);
  const selected = entries.filter((e) => idSet.has(e.id));
  const removedEntryIds = selected.map((e) => e.id);
  const skippedExisting: string[] = [];
  const createdTasks: CreatedTaskInfo[] = [];
  let restoredTasks = 0;
  let restoredPages = 0;
  let targetTaskId: string | null = null;
  if (selected.length === 0) {
    return {
      tasks,
      removedEntryIds,
      restoredTasks,
      restoredPages,
      skippedExisting,
      createdTasks,
      targetTaskId,
    };
  }

  let nextTasks = tasks.slice();
  const newTaskId: NewTaskIdFactory =
    opts.newTaskId ?? (() => newRecycleId("task"));
  /** 整本快照因 id 冲突另建时，把同批单页记录重定向到新任务 */
  const remapTaskId = new Map<string, string>();

  const taskSelections = selected
    .filter((e): e is RecycleTaskEntry => e.kind === "task")
    .sort(
      (a, b) =>
        a.taskIndex - b.taskIndex ||
        a.deletedAt - b.deletedAt ||
        a.id.localeCompare(b.id),
    );

  for (const te of taskSelections) {
    const snapshot = cloneTask(te.task);
    const conflict = nextTasks.some((t) => t.id === snapshot.id);
    let id = snapshot.id;
    if (conflict) {
      id = newTaskId();
      while (nextTasks.some((t) => t.id === id)) id = newTaskId();
      remapTaskId.set(snapshot.id, id);
    }
    const restored: ComicTask = { ...snapshot, id };
    nextTasks = insertTaskAt(nextTasks, restored, te.taskIndex);
    restoredTasks += 1;
    restoredPages += restored.pages.length;
    createdTasks.push({
      id,
      title: restored.title,
      reason: conflict ? "conflict" : "missing",
    });
    targetTaskId = id;
  }

  const pagesByTask = new Map<string, RecyclePageEntry[]>();
  for (const e of selected) {
    if (e.kind !== "page") continue;
    const list = pagesByTask.get(e.task.id) ?? [];
    list.push(e);
    pagesByTask.set(e.task.id, list);
  }
  const taskGroups = [...pagesByTask.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  );

  for (const [originTaskId, groupEntries] of taskGroups) {
    const sorted = [...groupEntries].sort(
      (a, b) =>
        a.index - b.index ||
        a.deletedAt - b.deletedAt ||
        a.id.localeCompare(b.id),
    );
    const actualTaskId = remapTaskId.get(originTaskId) ?? originTaskId;
    let taskIndex = nextTasks.findIndex((t) => t.id === actualTaskId);
    if (taskIndex < 0) {
      // 原任务已不存在：用最近一次删除时的元数据快照重建
      const latest = sorted.reduce((a, b) => (b.deletedAt > a.deletedAt ? b : a));
      const meta = latest.task;
      const recreated = taskFromMeta(meta);
      nextTasks = insertTaskAt(nextTasks, recreated, meta.taskIndex);
      taskIndex = nextTasks.findIndex((t) => t.id === recreated.id);
      createdTasks.push({
        id: recreated.id,
        title: recreated.title,
        reason: "missing",
      });
    }

    for (const entry of sorted) {
      const task = nextTasks[taskIndex];
      if (task.pages.some((p) => p.path === entry.page.path)) {
        skippedExisting.push(entry.page.filename);
        continue;
      }
      const page = clonePage(entry.page);
      const at = restoreInsertIndex(task.pages, entry);
      const pages = [...task.pages.slice(0, at), page, ...task.pages.slice(at)];
      const chapters = attachPageToChapter(task.chapters, page, entry.chapter);
      nextTasks[taskIndex] = { ...task, pages, chapters };
      restoredPages += 1;
      targetTaskId = task.id;
    }
  }

  return {
    tasks: nextTasks,
    removedEntryIds,
    restoredTasks,
    restoredPages,
    skippedExisting,
    createdTasks,
    targetTaskId,
  };
}
