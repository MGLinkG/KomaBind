import { describe, expect, it } from "vitest";
import type { ComicTask, PageImage } from "@/types";
import {
  addPageDeletion,
  addTaskDeletion,
  entriesOfGroup,
  groupRecycleEntries,
  newRecycleId,
  recycleItemCount,
  recyclePageCount,
  removeRecycleEntries,
  restoreInsertIndex,
  restoreRecycleEntries,
  UNASSIGNED_SECTION_KEY,
  type RecycleEntry,
  type RecyclePageEntry,
  type RecycleTaskMeta,
} from "./recycleBin";

function page(n: number): PageImage {
  return { path: `/comic/${String(n).padStart(3, "0")}.jpg`, filename: `${String(n).padStart(3, "0")}.jpg` };
}

function makeTask(over: Partial<ComicTask> = {}): ComicTask {
  return {
    id: "t1",
    title: "测试漫画",
    author: "作者",
    series: "系列",
    volume: "1",
    readingDirection: "RightToLeft",
    pages: [page(1), page(2), page(3), page(4)],
    sourceDir: "/comic",
    chapters: [],
    ...over,
  };
}

function metaOf(task: ComicTask, taskIndex = 0): RecycleTaskMeta {
  return {
    id: task.id,
    title: task.title,
    author: task.author,
    series: task.series,
    volume: task.volume,
    readingDirection: task.readingDirection,
    sourceDir: task.sourceDir,
    taskIndex,
  };
}

function pageEntry(over: Partial<RecyclePageEntry> = {}): RecyclePageEntry {
  const task = makeTask();
  return {
    kind: "page",
    id: "rb-page-1",
    deletedAt: 100,
    task: metaOf(task),
    page: task.pages[1],
    index: 1,
    prevPath: task.pages[0].path,
    nextPath: task.pages[2].path,
    chapter: null,
    ...over,
  };
}

function pathsOf(task: ComicTask): string[] {
  return task.pages.map((p) => p.filename);
}

describe("回收站：记录写入与去重", () => {
  it("记录单页删除的任务快照、原页位、左右邻居与所属话", () => {
    const task = makeTask({
      chapters: [
        { id: "c1", name: "第一话", paths: [page(1).path, page(2).path] },
        { id: "c2", name: "第二话", paths: [page(3).path, page(4).path] },
      ],
    });
    const entries = addPageDeletion([], {
      task,
      pageIndex: 1,
      taskIndex: 2,
      now: 1234,
      id: "e1",
    });
    expect(entries).toHaveLength(1);
    const e = entries[0] as RecyclePageEntry;
    expect(e.kind).toBe("page");
    expect(e.id).toBe("e1");
    expect(e.deletedAt).toBe(1234);
    expect(e.index).toBe(1);
    expect(e.prevPath).toBe(task.pages[0].path);
    expect(e.nextPath).toBe(task.pages[2].path);
    expect(e.chapter).toEqual({ id: "c1", name: "第一话", index: 0 });
    expect(e.task).toMatchObject({
      id: "t1",
      title: "测试漫画",
      taskIndex: 2,
      readingDirection: "RightToLeft",
    });
    expect(e.page.filename).toBe("002.jpg");
  });

  it("未分组页的记录 chapter 为 null；越界下标忽略", () => {
    const task = makeTask();
    const entries = addPageDeletion([], {
      task,
      pageIndex: 0,
      taskIndex: 0,
      now: 1,
      id: "e1",
    });
    expect((entries[0] as RecyclePageEntry).chapter).toBeNull();
    expect(
      addPageDeletion(entries, { task, pageIndex: 99, taskIndex: 0, now: 2 }),
    ).toBe(entries);
  });

  it("同一任务同一路径只保留最新一条记录，可记录到其他任务", () => {
    const t1 = makeTask();
    const t2 = makeTask({ id: "t2", title: "另一本" });
    let entries = addPageDeletion([], {
      task: t1,
      pageIndex: 1,
      taskIndex: 0,
      now: 10,
      id: "e1",
    });
    entries = addPageDeletion(entries, {
      task: t1,
      pageIndex: 1,
      taskIndex: 0,
      now: 20,
      id: "e2",
    });
    expect(entries.map((e) => e.id)).toEqual(["e2"]);
    expect((entries[0] as RecyclePageEntry).deletedAt).toBe(20);
    entries = addPageDeletion(entries, {
      task: t2,
      pageIndex: 1,
      taskIndex: 1,
      now: 30,
      id: "e3",
    });
    expect(entries.map((e) => e.id).sort()).toEqual(["e2", "e3"]);
  });

  it("整本任务移除保存深拷贝快照并清理快照内页面的旧单页记录", () => {
    const task = makeTask({
      chapters: [{ id: "c1", name: "第一话", paths: [page(2).path] }],
    });
    const removed = addPageDeletion([], {
      task,
      pageIndex: 0,
      taskIndex: 0,
      now: 10,
      id: "old-page",
    });
    const snapshotTask = makeTask({
      pages: [page(2), page(3)],
      chapters: [{ id: "c1", name: "第一话", paths: [page(2).path] }],
    });
    const entries = addTaskDeletion(
      [
        ...removed,
        // 模拟旧记录仍指向快照中存在的页面（应被清理）
        pageEntry({ id: "stale", page: page(2), task: metaOf(snapshotTask) }),
      ],
      { task: snapshotTask, taskIndex: 3, now: 50, id: "whole-1" },
    );
    expect(entries.map((e) => e.id).sort()).toEqual(["old-page", "whole-1"]);
    const whole = entries.find((e) => e.id === "whole-1")!;
    expect(whole.kind).toBe("task");
    if (whole.kind === "task") {
      expect(whole.taskIndex).toBe(3);
      expect(whole.task.pages).toHaveLength(2);
      expect(whole.task.chapters[0].paths).toEqual([page(2).path]);
      // 深拷贝：修改原任务不影响快照
      snapshotTask.pages[0].filename = "changed.jpg";
      snapshotTask.chapters[0].paths.push("/x.jpg");
      expect(whole.task.pages[0].filename).toBe("002.jpg");
      expect(whole.task.chapters[0].paths).toHaveLength(1);
    }
  });

  it("移除条目、计数与分组过滤", () => {
    const task = makeTask();
    let entries = addPageDeletion([], {
      task,
      pageIndex: 0,
      taskIndex: 0,
      now: 1,
      id: "p1",
    });
    entries = addTaskDeletion(entries, {
      task: { ...task, pages: [page(2), page(3), page(4)] },
      taskIndex: 0,
      now: 2,
      id: "t1-rb",
    });
    expect(recycleItemCount(entries)).toBe(2);
    expect(recyclePageCount(entries)).toBe(1 + 3);
    expect(entriesOfGroup(entries, "t1").map((e) => e.id).sort()).toEqual(["p1", "t1-rb"]);
    expect(entriesOfGroup(entries, "nope")).toEqual([]);
    expect(removeRecycleEntries(entries, ["p1"]).map((e) => e.id)).toEqual(["t1-rb"]);
    expect(removeRecycleEntries(entries, ["missing"])).toBe(entries);
  });
});

describe("回收站：自适应两级分组", () => {
  it("按原任务分组；任务仍在时用实时标题与话名，否则用快照名", () => {
    const task = makeTask({
      title: "实时书名",
      chapters: [
        { id: "c1", name: "第一话（新名）", paths: [page(1).path, page(2).path] },
        { id: "c2", name: "第二话", paths: [page(3).path] },
      ],
    });
    const live = { ...task, title: "实时书名" };
    // 同一路径的旧记录已被覆盖，这里用不同页模拟来自不同话的删除
    const entries: RecycleEntry[] = [
      pageEntry({
        id: "p1",
        deletedAt: 10,
        index: 0,
        chapter: { id: "c1", name: "第一话（旧名）", index: 0 },
        task: metaOf({ ...task, title: "旧书名" }),
      }),
      pageEntry({
        id: "p2",
        deletedAt: 20,
        index: 3,
        chapter: null,
        task: metaOf({ ...task, title: "旧书名" }),
      }),
    ];
    const groups = groupRecycleEntries(entries, [live]);
    expect(groups).toHaveLength(1);
    const g = groups[0];
    expect(g.taskId).toBe("t1");
    expect(g.title).toBe("实时书名");
    expect(g.latestDeletedAt).toBe(20);
    expect(g.itemCount).toBe(2);
    expect(g.pageCount).toBe(2);
    expect(g.showSections).toBe(true);
    expect(g.sections.map((s) => s.key)).toEqual(["ch:c1", UNASSIGNED_SECTION_KEY]);
    expect(g.sections[0].name).toBe("第一话（新名）");
    expect(g.sections[1].name).toBeNull();
    // 组内记录按删除时间倒序
    expect(g.pageEntries.map((e) => e.id)).toEqual(["p2", "p1"]);
  });

  it("任务已不存在时回退到删除时快照标题与话名；话次序按原位置、未分组排最后", () => {
    const task = makeTask();
    const entries: RecycleEntry[] = [
      pageEntry({ id: "a", deletedAt: 5, index: 1, chapter: { id: "c2", name: "第二话", index: 1 }, task: metaOf(task) }),
      pageEntry({ id: "b", deletedAt: 6, index: 2, chapter: null, task: metaOf(task) }),
      pageEntry({ id: "c", deletedAt: 7, index: 0, chapter: { id: "c1", name: "第一话", index: 0 }, task: metaOf(task) }),
    ];
    const g = groupRecycleEntries(entries, [])[0];
    expect(g.title).toBe("测试漫画");
    expect(g.sections.map((s) => s.name)).toEqual(["第一话", "第二话", null]);
    expect(g.showSections).toBe(true);
  });

  it("单页记录只来自一个话（或全未分组）时不显示二级小节", () => {
    const task = makeTask();
    const one = groupRecycleEntries(
      [
        pageEntry({ id: "a", chapter: { id: "c1", name: "第一话", index: 0 }, task: metaOf(task) }),
        pageEntry({ id: "b", index: 2, chapter: { id: "c1", name: "第一话", index: 0 }, task: metaOf(task) }),
      ],
      [],
    )[0];
    expect(one.sections).toHaveLength(1);
    expect(one.showSections).toBe(false);

    const none = groupRecycleEntries(
      [
        pageEntry({ id: "a", chapter: null, task: metaOf(task) }),
        pageEntry({ id: "b", index: 2, chapter: null, task: metaOf(task) }),
      ],
      [],
    )[0];
    expect(none.sections).toHaveLength(1);
    expect(none.sections[0].name).toBeNull();
    expect(none.showSections).toBe(false);
  });

  it("整本快照与单页记录同组展示：快照单独存放且按删除时间排列任务组", () => {
    const t1 = makeTask({ id: "t1", title: "书一" });
    const t2 = makeTask({ id: "t2", title: "书二" });
    const entries: RecycleEntry[] = [
      ...addPageDeletion([], { task: t1, pageIndex: 1, taskIndex: 0, now: 100, id: "t1p" }),
      ...addTaskDeletion([], { task: t2, taskIndex: 1, now: 50, id: "t2w" }),
    ];
    const groups = groupRecycleEntries(entries, []);
    expect(groups.map((g) => g.taskId)).toEqual(["t1", "t2"]);
    expect(groups[1].taskEntries).toHaveLength(1);
    expect(groups[1].pageEntries).toHaveLength(0);
    expect(groups[1].pageCount).toBe(4);
    expect(groups[1].showSections).toBe(false);
  });
});

describe("回收站：还原单页", () => {
  it("原任务存在时插回原页位与所属话，并清除记录", () => {
    const task = makeTask({
      pages: [page(1), page(3), page(4)],
      chapters: [{ id: "c1", name: "第一话", paths: [page(1).path, page(3).path, page(4).path] }],
    });
    const entry = pageEntry({
      id: "e1",
      index: 1,
      chapter: { id: "c1", name: "第一话", index: 0 },
    });
    const result = restoreRecycleEntries([task], [entry], ["e1"]);
    expect(result.removedEntryIds).toEqual(["e1"]);
    expect(result.restoredPages).toBe(1);
    expect(result.restoredTasks).toBe(0);
    expect(result.skippedExisting).toEqual([]);
    expect(result.createdTasks).toEqual([]);
    expect(result.targetTaskId).toBe("t1");
    const restored = result.tasks[0];
    expect(pathsOf(restored)).toEqual(["001.jpg", "002.jpg", "003.jpg", "004.jpg"]);
    expect(restored.chapters[0].paths).toContain(page(2).path);
    // 入参不被修改
    expect(task.pages).toHaveLength(3);
  });

  it("原话已删除时按快照重建话并保留原名称与位置", () => {
    const task = makeTask({
      pages: [page(1), page(3), page(4)],
      chapters: [
        { id: "c0", name: "序章", paths: [page(1).path] },
        { id: "c2", name: "第二话", paths: [page(3).path, page(4).path] },
      ],
    });
    const entry = pageEntry({
      id: "e1",
      index: 1,
      chapter: { id: "c1", name: "第一话", index: 1 },
    });
    const result = restoreRecycleEntries([task], [entry], ["e1"]);
    const restored = result.tasks[0];
    expect(restored.chapters.map((c) => c.name)).toEqual(["序章", "第一话", "第二话"]);
    expect(restored.chapters[1].id).toBe("c1");
    expect(restored.chapters[1].paths).toEqual([page(2).path]);
  });

  it("原话仍存在但已改名时保留当前话名，仅补回页面路径", () => {
    const task = makeTask({
      pages: [page(1), page(3), page(4)],
      chapters: [{ id: "c1", name: "新名字", paths: [page(1).path] }],
    });
    const entry = pageEntry({
      id: "e1",
      index: 1,
      chapter: { id: "c1", name: "旧名字", index: 0 },
    });
    const restored = restoreRecycleEntries([task], [entry], ["e1"]).tasks[0];
    expect(restored.chapters[0].name).toBe("新名字");
    expect(restored.chapters[0].paths).toEqual([page(1).path, page(2).path]);
  });

  it("中间页尚未还原时，按左右邻居插回正确相对位置", () => {
    // 原 [1,2,3,4]；2 与 4 已还原前仍在回收站未选，当前任务 [1,3]
    let task = makeTask({ pages: [page(1), page(3)] });
    const e2 = pageEntry({
      id: "e2",
      index: 1,
      prevPath: page(1).path,
      nextPath: page(3).path,
      page: page(2),
    });
    const e4 = pageEntry({
      id: "e4",
      index: 3,
      prevPath: page(3).path,
      nextPath: null,
      page: page(4),
    });
    let result = restoreRecycleEntries([task], [e2, e4], ["e2", "e4"]);
    task = result.tasks[0];
    expect(pathsOf(task)).toEqual(["001.jpg", "002.jpg", "003.jpg", "004.jpg"]);

    // 若先还 4，再删 2 的情况下：当前 [1,3]，只还 4 → 追加末尾；再还 2 → 插到 1 与 3 之间
    result = restoreRecycleEntries([makeTask({ pages: [page(1), page(3)] })], [e4], ["e4"]);
    expect(pathsOf(result.tasks[0])).toEqual(["001.jpg", "003.jpg", "004.jpg"]);
    result = restoreRecycleEntries(result.tasks, [e2], ["e2"]);
    expect(pathsOf(result.tasks[0])).toEqual(["001.jpg", "002.jpg", "003.jpg", "004.jpg"]);
  });

  it("左右邻居都不在时退回原下标（超出当前页数则追加末尾）", () => {
    const task = makeTask({ pages: [page(1)] });
    const entry = pageEntry({
      id: "e1",
      index: 2,
      prevPath: null,
      nextPath: null,
      page: page(9),
    });
    const restored = restoreRecycleEntries([task], [entry], ["e1"]).tasks[0];
    expect(restored.pages.map((p) => p.filename)).toEqual(["001.jpg", "009.jpg"]);
  });

  it("页面已在目标任务中时跳过并清除记录", () => {
    const task = makeTask();
    const entry = pageEntry({ id: "e1", page: page(2) });
    const result = restoreRecycleEntries([task], [entry], ["e1"]);
    expect(result.restoredPages).toBe(0);
    expect(result.skippedExisting).toEqual(["002.jpg"]);
    expect(result.removedEntryIds).toEqual(["e1"]);
    expect(result.tasks[0]).toBe(task);
  });

  it("原任务已不存在时按元数据快照重建任务并插回原页位与原话", () => {
    const meta = metaOf(makeTask(), 1);
    const entry = pageEntry({
      id: "e1",
      task: meta,
      index: 1,
      prevPath: page(1).path,
      nextPath: page(3).path,
      chapter: { id: "c1", name: "第一话", index: 0 },
    });
    const other = makeTask({ id: "other", title: "占位书" });
    const result = restoreRecycleEntries([other], [entry], ["e1"]);
    expect(result.createdTasks).toEqual([
      { id: "t1", title: "测试漫画", reason: "missing" },
    ]);
    expect(result.restoredPages).toBe(1);
    expect(result.targetTaskId).toBe("t1");
    expect(result.tasks.map((t) => t.id)).toEqual(["other", "t1"]);
    const recreated = result.tasks[1];
    expect(recreated).toMatchObject({
      id: "t1",
      title: "测试漫画",
      author: "作者",
      series: "系列",
      volume: "1",
      readingDirection: "RightToLeft",
      sourceDir: "/comic",
    });
    expect(pathsOf(recreated)).toEqual(["002.jpg"]);
    expect(recreated.chapters).toEqual([
      { id: "c1", name: "第一话", paths: [page(2).path] },
    ]);
  });

  it("连续还原同一已消失任务的多页时合并到同一个重建任务，并按原下标依次插入", () => {
    const meta = metaOf(makeTask());
    const e4 = pageEntry({ id: "e4", index: 3, page: page(4), task: meta });
    const e2 = pageEntry({ id: "e2", index: 1, page: page(2), task: meta });
    const first = restoreRecycleEntries([], [e2, e4], ["e2"]);
    expect(first.tasks).toHaveLength(1);
    expect(pathsOf(first.tasks[0])).toEqual(["002.jpg"]);
    const second = restoreRecycleEntries(first.tasks, [e2, e4], ["e4"]);
    expect(second.tasks).toHaveLength(1);
    expect(second.createdTasks).toEqual([]);
    // e4 的邻居 3 不存在、2 的邻居 3 不存在 → 下标 3 超出当前长度，追加到 2 后
    expect(pathsOf(second.tasks[0])).toEqual(["002.jpg", "004.jpg"]);
  });
});

describe("回收站：还原整本任务与分组批量", () => {
  it("整本快照回到原任务队列位置并完整恢复页序、分话（含空话）与元数据", () => {
    const snapshot = makeTask({
      pages: [page(1), page(2), page(3)],
      chapters: [
        { id: "c1", name: "第一话", paths: [page(1).path, page(2).path] },
        { id: "empty", name: "空话", paths: [] },
        { id: "c2", name: "第二话", paths: [page(3).path] },
      ],
    });
    const entries = addTaskDeletion([], {
      task: snapshot,
      taskIndex: 0,
      now: 10,
      id: "w1",
    });
    const existing = makeTask({ id: "t2", title: "占位" });
    const result = restoreRecycleEntries([existing], entries, ["w1"]);
    expect(result.tasks.map((t) => t.id)).toEqual(["t1", "t2"]);
    const restored = result.tasks[0];
    expect(pathsOf(restored)).toEqual(["001.jpg", "002.jpg", "003.jpg"]);
    expect(restored.chapters).toEqual(snapshot.chapters);
    expect(restored.chapters[1].paths).toEqual([]);
    expect(result.restoredTasks).toBe(1);
    expect(result.restoredPages).toBe(3);
    expect(result.removedEntryIds).toEqual(["w1"]);
    expect(result.targetTaskId).toBe("t1");
    expect(result.createdTasks).toEqual([
      { id: "t1", title: "测试漫画", reason: "missing" },
    ]);
    // 快照与原 entries 未被修改
    expect(entries[0].kind === "task" && entries[0].task.pages.length).toBe(3);
  });

  it("整本快照遇到同 id 任务时另建新任务（可注入 id 生成器）", () => {
    const snapshot = makeTask({ title: "书" });
    const entries = addTaskDeletion([], {
      task: snapshot,
      taskIndex: 0,
      now: 10,
      id: "w1",
    });
    const existing = makeTask({ id: "t1", title: "现有的同 id 任务", pages: [page(1)] });
    const ids = ["newid-1", "newid-2"];
    const result = restoreRecycleEntries([existing], entries, ["w1"], {
      newTaskId: () => ids.shift()!,
    });
    expect(result.tasks.map((t) => t.id)).toEqual(["newid-1", "t1"]);
    expect(result.tasks[1].title).toBe("现有的同 id 任务");
    expect(pathsOf(result.tasks[0])).toEqual(["001.jpg", "002.jpg", "003.jpg", "004.jpg"]);
    expect(result.createdTasks).toEqual([{ id: "newid-1", title: "书", reason: "conflict" }]);
    expect(result.targetTaskId).toBe("newid-1");
  });

  it("同组整本快照 + 早先删除的单页一起还原：整本先恢复，单页再插回原位与原话", () => {
    const original = makeTask({
      chapters: [
        { id: "c1", name: "第一话", paths: [page(1).path, page(2).path] },
        { id: "c2", name: "第二话", paths: [page(3).path, page(4).path] },
      ],
    });
    // 1) 删除第 2 页
    let entries = addPageDeletion([], {
      task: original,
      pageIndex: 1,
      taskIndex: 0,
      now: 10,
      id: "p2",
    });
    // 2) 删除整本（此时第 2 页已不在任务里）
    const remaining = makeTask({
      pages: [page(1), page(3), page(4)],
      chapters: [
        { id: "c1", name: "第一话", paths: [page(1).path] },
        { id: "c2", name: "第二话", paths: [page(3).path, page(4).path] },
      ],
    });
    entries = addTaskDeletion(entries, {
      task: remaining,
      taskIndex: 0,
      now: 20,
      id: "w1",
    });
    const result = restoreRecycleEntries([], entries, ["p2", "w1"]);
    expect(result.removedEntryIds.sort()).toEqual(["p2", "w1"]);
    const restored = result.tasks[0];
    expect(pathsOf(restored)).toEqual(["001.jpg", "002.jpg", "003.jpg", "004.jpg"]);
    expect(restored.chapters).toEqual(original.chapters);
    expect(result.restoredTasks).toBe(1);
    expect(result.restoredPages).toBe(4);
  });

  it("整本快照与单页同时选中但刷新顺序不影响结果（先整本后单页）", () => {
    const current = makeTask({
      pages: [page(1), page(3), page(4)],
      chapters: [{ id: "c2", name: "第二话", paths: [page(3).path, page(4).path] }],
    });
    const entries: RecycleEntry[] = [
      pageEntry({
        id: "p2",
        index: 1,
        prevPath: page(1).path,
        nextPath: page(3).path,
        page: page(2),
        chapter: { id: "c1", name: "第一话", index: 0 },
      }),
    ];
    const result = restoreRecycleEntries([current], entries, ["p2"]);
    expect(pathsOf(result.tasks[0])).toEqual(["001.jpg", "002.jpg", "003.jpg", "004.jpg"]);
    expect(result.tasks[0].chapters.map((c) => c.name)).toEqual(["第一话", "第二话"]);
  });

  it("空选择返回原任务数组且不产生变化", () => {
    const tasks = [makeTask()];
    const result = restoreRecycleEntries(tasks, [], ["missing"]);
    expect(result.tasks).toBe(tasks);
    expect(result.removedEntryIds).toEqual([]);
    expect(result.restoredPages).toBe(0);
    expect(result.targetTaskId).toBeNull();
  });
});

describe("回收站：插入位置辅助函数", () => {
  const base = { prevPath: "/a", nextPath: "/c", index: 9 };
  const pages: PageImage[] = [
    { path: "/a", filename: "a.jpg" },
    { path: "/d", filename: "d.jpg" },
  ];
  it("优先插到下一张之前", () => {
    const list = [...pages, { path: "/c", filename: "c.jpg" }];
    expect(restoreInsertIndex(list, base)).toBe(2);
  });
  it("下一张不在时插到上一张之后", () => {
    expect(restoreInsertIndex(pages, base)).toBe(1);
  });
  it("邻居都不在时退回原下标并夹取范围", () => {
    expect(restoreInsertIndex(pages, { prevPath: "/x", nextPath: "/y", index: 1 })).toBe(1);
    expect(restoreInsertIndex(pages, { prevPath: "/x", nextPath: "/y", index: 99 })).toBe(2);
    expect(restoreInsertIndex(pages, { prevPath: "/x", nextPath: "/y", index: -5 })).toBe(0);
  });
});

describe("回收站：id 生成", () => {
  it("按类型生成可区分且不重复的 id", () => {
    const a = newRecycleId("page");
    const b = newRecycleId("task");
    expect(a.startsWith("rb_page_")).toBe(true);
    expect(b.startsWith("rb_task_")).toBe(true);
    expect(a).not.toBe(b);
  });
});

describe("回收站：序号前缀展示与还原", () => {
  it("原话仍在时按当前顺序显示带前缀话名；原话已删则按快照位置显示", () => {
    const task = makeTask({
      chapters: [
        { id: "c1", name: "女仆", paths: [page(1).path], numbered: true },
        { id: "c2", name: "第二话", paths: [page(2).path], numbered: true },
      ],
    });
    const liveGroup = groupRecycleEntries(
      [
        pageEntry({
          id: "a",
          chapter: { id: "c1", name: "旧名", index: 0, numbered: true },
          task: metaOf(task),
        }),
      ],
      [task],
    )[0];
    expect(liveGroup.sections[0].name).toBe("1. 女仆");

    const snapEntries: RecycleEntry[] = [
      pageEntry({
        id: "b",
        index: 1,
        chapter: { id: "c1", name: "女仆", index: 0, numbered: true },
        task: metaOf(task),
      }),
      pageEntry({
        id: "c",
        index: 2,
        chapter: { id: "c2", name: "第二话", index: 1, numbered: true },
        task: metaOf(task),
      }),
    ];
    const snapGroup = groupRecycleEntries(snapEntries, [])[0];
    expect(snapGroup.sections.map((s) => s.name)).toEqual(["1. 女仆", "2. 第二话"]);

    // 未启用前缀时按原名展示
    const plainGroup = groupRecycleEntries(
      [
        pageEntry({
          id: "d",
          index: 1,
          chapter: { id: "c1", name: "女仆", index: 0 },
          task: metaOf(task),
        }),
      ],
      [],
    )[0];
    expect(plainGroup.sections[0].name).toBe("女仆");
  });

  it("删除单页时记录原话编号状态，还原重建的话按当前任务编号状态继承前缀", () => {
    const task = makeTask({
      chapters: [
        { id: "c1", name: "女仆", paths: [page(1).path], numbered: true },
        { id: "c2", name: "第二话", paths: [page(2).path], numbered: true },
      ],
    });
    const entries = addPageDeletion([], {
      task,
      pageIndex: 1,
      taskIndex: 0,
      now: 1,
      id: "e1",
    });
    const entry = entries[0] as RecyclePageEntry;
    expect(entry.chapter).toEqual({
      id: "c2",
      name: "第二话",
      index: 1,
      numbered: true,
    });

    const current = makeTask({
      pages: [page(1), page(3), page(4)],
      chapters: [{ id: "c1", name: "女仆", paths: [page(1).path], numbered: true }],
    });
    const restored = restoreRecycleEntries([current], entries, ["e1"]).tasks[0];
    expect(restored.chapters.map((c) => c.name)).toEqual(["女仆", "第二话"]);
    expect(restored.chapters[1].numbered).toBe(true);

    // 当前任务已移除前缀：重建的话不带编号标记
    const plainCurrent = makeTask({
      pages: [page(1), page(3), page(4)],
      chapters: [{ id: "c1", name: "女仆", paths: [page(1).path] }],
    });
    const restoredPlain = restoreRecycleEntries([plainCurrent], entries, ["e1"]).tasks[0];
    expect(restoredPlain.chapters[1].numbered).toBeUndefined();
  });
});
