import { beforeEach, describe, expect, it } from "vitest";
import { setLanguagePref } from "@/i18n";
import {
  addChapter,
  buildChapterTask,
  buildUnassignedTask,
  chapterFileStem,
  chapterNumberFromName,
  chapterRangeLabel,
  countUsableChapters,
  defaultChapterName,
  hasUsableChapters,
  movePagesBetweenChapters,
  movePagesNearTarget,
  parseChapterNumber,
  renameChapter,
  renumberAutoChapters,
  reorderChapters,
  reorderGroupPages,
  planTaskExport,
  removePathsFromChapters,
  renamePathInChapters,
  selectionChapterImpact,
  toChineseNumber,
  unassignedFileStem,
  unassignedPages,
} from "./chapters";
import type { Chapter, ComicTask, PageImage } from "@/types";

// 该文件遗留断言基于中文界面文案；英文行为在 src/i18n/i18n.test.ts 中单独覆盖。
beforeEach(() => {
  setLanguagePref("zh");
});

function pages(n: number): PageImage[] {
  return Array.from({ length: n }, (_, i) => ({
    path: `/comic/${String(i + 1).padStart(3, "0")}.jpg`,
    filename: `${String(i + 1).padStart(3, "0")}.jpg`,
  }));
}

function task(chapterList: Chapter[] = []): ComicTask {
  return {
    id: "t1",
    title: "海贼王",
    author: "尾田",
    series: "OnePiece",
    volume: "1",
    readingDirection: "RightToLeft",
    pages: pages(6),
    sourceDir: null,
    chapters: chapterList,
  };
}

describe("中文数字与默认话名", () => {
  it("数字转中文数字", () => {
    expect(toChineseNumber(1)).toBe("一");
    expect(toChineseNumber(9)).toBe("九");
    expect(toChineseNumber(10)).toBe("十");
    expect(toChineseNumber(11)).toBe("十一");
    expect(toChineseNumber(20)).toBe("二十");
    expect(toChineseNumber(21)).toBe("二十一");
    expect(toChineseNumber(99)).toBe("九十九");
    expect(toChineseNumber(100)).toBe("100");
  });

  it("解析第 X 话序号", () => {
    expect(parseChapterNumber("一")).toBe(1);
    expect(parseChapterNumber("十")).toBe(10);
    expect(parseChapterNumber("十二")).toBe(12);
    expect(parseChapterNumber("二十三")).toBe(23);
    expect(parseChapterNumber("7")).toBe(7);
    expect(parseChapterNumber("零")).toBeNull();
    expect(chapterNumberFromName("第 12 话")).toBe(12);
    expect(chapterNumberFromName("第一话")).toBe(1);
    expect(chapterNumberFromName("序章")).toBeNull();
  });

  it("默认话名递增：无话为第一话，已有话取最大序号 + 1", () => {
    expect(defaultChapterName([])).toBe("第一话");
    expect(defaultChapterName([{ name: "第一话" }, { name: "第二话" }])).toBe("第三话");
    expect(defaultChapterName([{ name: "第一话" }, { name: "第五话" }])).toBe("第六话");
    expect(defaultChapterName([{ name: "序章" }])).toBe("第二话");
  });
});

describe("话归属操作", () => {
  it("创建话会从原话移出选中页并清理空话", () => {
    const before: Chapter[] = [
      { id: "a", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
      { id: "b", name: "第二话", paths: ["/comic/003.jpg"] },
    ];
    const after = addChapter(
      before,
      { id: "new", name: " 新的一话 ", paths: ["/comic/002.jpg", "/comic/003.jpg"] },
      pages(6),
    );
    // 原第一话只剩 001，第二话被移空后删除，新话按整本页序排列
    expect(after).toEqual([
      { id: "a", name: "第一话", paths: ["/comic/001.jpg"] },
      { id: "new", name: "新的一话", paths: ["/comic/002.jpg", "/comic/003.jpg"] },
    ]);
  });

  it("同一页不会出现在两个话中", () => {
    const after = addChapter(
      [{ id: "a", name: "第一话", paths: ["/comic/001.jpg"] }],
      { id: "b", name: "第二话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
      pages(6),
    );
    const all = after.flatMap((c) => c.paths);
    expect(new Set(all).size).toBe(all.length);
  });

  it("删除页会从话中移除并清理空话", () => {
    const before: Chapter[] = [
      { id: "a", name: "第一话", paths: ["/comic/001.jpg"] },
      { id: "b", name: "第二话", paths: ["/comic/002.jpg", "/comic/003.jpg"] },
    ];
    expect(removePathsFromChapters(before, ["/comic/001.jpg", "/comic/002.jpg"])).toEqual([
      { id: "b", name: "第二话", paths: ["/comic/003.jpg"] },
    ]);
    // 未命中任何话时返回原引用
    expect(removePathsFromChapters(before, ["/comic/999.jpg"])).toBe(before);
  });

  it("重命名页会同步替换话中的路径", () => {
    const before: Chapter[] = [{ id: "a", name: "第一话", paths: ["/comic/001.jpg"] }];
    expect(renamePathInChapters(before, "/comic/001.jpg", "/comic/renamed.jpg")).toEqual([
      { id: "a", name: "第一话", paths: ["/comic/renamed.jpg"] },
    ]);
    expect(renamePathInChapters(before, "/other.jpg", "/x.jpg")).toBe(before);
  });
});

describe("话内页面顺序、范围与导出", () => {
  it("话内页面按整本页序过滤，未分组页排除在外", () => {
    const t = task([
      { id: "a", name: "第一话", paths: ["/comic/004.jpg", "/comic/002.jpg"] },
    ]);
    const sub = buildChapterTask(t, t.chapters[0]);
    expect(sub?.pages.map((p) => p.filename)).toEqual(["002.jpg", "004.jpg"]);
    expect(sub?.title).toBe("海贼王-第一话");
    expect(sub?.author).toBe("尾田");
    expect(unassignedPages(t.pages, t.chapters).map((p) => p.filename)).toEqual([
      "001.jpg",
      "003.jpg",
      "005.jpg",
      "006.jpg",
    ]);
  });

  it("页码范围标签区分连续、单页与不连续", () => {
    const ps = pages(6);
    expect(chapterRangeLabel(ps, { paths: ["/comic/002.jpg"] })).toBe("第 2 页");
    expect(
      chapterRangeLabel(ps, { paths: ["/comic/002.jpg", "/comic/003.jpg", "/comic/004.jpg"] }),
    ).toBe("第 2–4 页");
    expect(chapterRangeLabel(ps, { paths: ["/comic/002.jpg", "/comic/005.jpg"] })).toBe(
      "共 2 页（不连续）",
    );
    expect(chapterRangeLabel(ps, { paths: [] })).toBe("0 页");
  });

  it("空话不生成导出任务", () => {
    expect(buildChapterTask(task(), { id: "x", name: "空话", paths: [] })).toBeNull();
    expect(
      buildChapterTask(task(), { id: "x", name: "空话", paths: ["/missing.jpg"] }),
    ).toBeNull();
  });

  it("导出文件主干为 书名-话名 并清洗非法字符", () => {
    expect(chapterFileStem("海贼王", "第一话")).toBe("海贼王-第一话");
    expect(chapterFileStem("A/B", "第1话:序")).toBe("A_B-第1话_序");
  });

  it("未分组页另存任务：标题为 书名-未分组，无未分组页返回 null", () => {
    const t = task([
      { id: "a", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
    ]);
    const extra = buildUnassignedTask(t);
    expect(extra?.title).toBe("海贼王-未分组");
    expect(extra?.pages.map((p) => p.filename)).toEqual([
      "003.jpg",
      "004.jpg",
      "005.jpg",
      "006.jpg",
    ]);
    expect(unassignedFileStem("A/B")).toBe("A_B-未分组");

    const full = task([{ id: "a", name: "第一话", paths: pages(6).map((p) => p.path) }]);
    expect(buildUnassignedTask(full)).toBeNull();
  });

  it("导出规划：未分话整本、已分话按话拆分、可选附带未分组另存", () => {
    const plain = task();
    const plainPlan = planTaskExport(plain, false);
    expect(plainPlan).toEqual({
      whole: true,
      drafts: [plain],
      chapterCount: 0,
      unassignedPages: 0,
    });

    const split = task([
      { id: "a", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
      { id: "b", name: "第二话", paths: ["/comic/003.jpg"] },
    ]);
    const onlyChapters = planTaskExport(split, false);
    expect(onlyChapters.whole).toBe(false);
    expect(onlyChapters.chapterCount).toBe(2);
    expect(onlyChapters.unassignedPages).toBe(3);
    expect(onlyChapters.drafts.map((t) => t.title)).toEqual(["海贼王-第一话", "海贼王-第二话"]);

    const withUnassigned = planTaskExport(split, true);
    expect(withUnassigned.chapterCount).toBe(2);
    expect(withUnassigned.unassignedPages).toBe(3);
    expect(withUnassigned.drafts.map((t) => t.title)).toEqual([
      "海贼王-第一话",
      "海贼王-第二话",
      "海贼王-未分组",
    ]);
    expect(withUnassigned.drafts[2].pages).toHaveLength(3);
  });

  it("全部分话时导出规划不带未分组任务", () => {
    const all = task([
      { id: "a", name: "第一话", paths: pages(6).map((p) => p.path) },
    ]);
    const plan = planTaskExport(all, true);
    expect(plan.unassignedPages).toBe(0);
    expect(plan.drafts.map((t) => t.title)).toEqual(["海贼王-第一话"]);
  });

  it("选择影响：统计从各话移出的页数与被移空的话", () => {
    const chapters: Chapter[] = [
      { id: "a", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
      { id: "b", name: "第二话", paths: ["/comic/003.jpg", "/comic/004.jpg"] },
      { id: "c", name: "第三话", paths: ["/comic/005.jpg"] },
    ];
    expect(selectionChapterImpact(chapters, [])).toEqual([]);
    expect(
      selectionChapterImpact(chapters, ["/comic/001.jpg", "/comic/002.jpg", "/comic/003.jpg"]),
    ).toEqual([
      { name: "第一话", moved: 2, emptied: true },
      { name: "第二话", moved: 1, emptied: false },
    ]);
  });
});

describe("分话拖拽归属移动", () => {
  const ps = pages(6);
  const before = (): Chapter[] => [
    { id: "a", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
    { id: "b", name: "第二话", paths: ["/comic/003.jpg", "/comic/004.jpg"] },
  ];

  it("移入其他话：从原话移出并按整本页序加入目标话", () => {
    const result = movePagesBetweenChapters(before(), ps, ["/comic/002.jpg"], {
      type: "chapter",
      id: "b",
    });
    expect(result.movedPaths).toEqual(["/comic/002.jpg"]);
    expect(result.removed).toEqual([]);
    expect(result.targetName).toBe("第二话");
    expect(result.chapters).toEqual([
      { id: "a", name: "第一话", paths: ["/comic/001.jpg"] },
      { id: "b", name: "第二话", paths: ["/comic/002.jpg", "/comic/003.jpg", "/comic/004.jpg"] },
    ]);
  });

  it("未分组页移入话：按整本页序插入目标话", () => {
    const result = movePagesBetweenChapters(before(), ps, ["/comic/006.jpg"], {
      type: "chapter",
      id: "b",
    });
    expect(result.movedPaths).toEqual(["/comic/006.jpg"]);
    expect(result.chapters).toEqual([
      { id: "a", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
      { id: "b", name: "第二话", paths: ["/comic/003.jpg", "/comic/004.jpg", "/comic/006.jpg"] },
    ]);
  });

  it("移出到未分组：从所有话移除，原话被移空自动删除并记录位置", () => {
    const chapters: Chapter[] = [
      { id: "a", name: "第一话", paths: ["/comic/001.jpg"] },
      { id: "b", name: "第二话", paths: ["/comic/003.jpg", "/comic/004.jpg"] },
      { id: "c", name: "第三话", paths: ["/comic/005.jpg"] },
    ];
    const result = movePagesBetweenChapters(
      chapters,
      ps,
      ["/comic/001.jpg", "/comic/003.jpg", "/comic/006.jpg"],
      { type: "unassigned" },
    );
    expect(result.movedPaths).toEqual(["/comic/001.jpg", "/comic/003.jpg"]);
    expect(result.targetName).toBeNull();
    expect(result.removed).toEqual([{ chapter: chapters[0], index: 0 }]);
    expect(result.chapters).toEqual([
      { id: "b", name: "第二话", paths: ["/comic/004.jpg"] },
      { id: "c", name: "第三话", paths: ["/comic/005.jpg"] },
    ]);
  });

  it("无实际变化时返回原数组引用", () => {
    const chapters = before();
    const sameTarget = movePagesBetweenChapters(chapters, ps, ["/comic/003.jpg"], {
      type: "chapter",
      id: "b",
    });
    expect(sameTarget.chapters).toBe(chapters);
    expect(sameTarget.movedPaths).toEqual([]);
    expect(sameTarget.targetName).toBe("第二话");

    const alreadyUnassigned = movePagesBetweenChapters(
      chapters,
      ps,
      ["/comic/005.jpg", "/comic/006.jpg"],
      { type: "unassigned" },
    );
    expect(alreadyUnassigned.chapters).toBe(chapters);
    expect(alreadyUnassigned.movedPaths).toEqual([]);
  });

  it("忽略不存在的目标话与不在页序中的路径", () => {
    const chapters = before();
    const missing = movePagesBetweenChapters(chapters, ps, ["/comic/001.jpg"], {
      type: "chapter",
      id: "missing",
    });
    expect(missing.chapters).toBe(chapters);
    expect(missing.movedPaths).toEqual([]);
    expect(missing.targetName).toBeNull();

    const unknownPath = movePagesBetweenChapters(chapters, ps, ["/comic/999.jpg"], {
      type: "chapter",
      id: "b",
    });
    expect(unknownPath.chapters).toBe(chapters);
    expect(unknownPath.movedPaths).toEqual([]);
  });

  it("同时移动多页并合并去重", () => {
    const result = movePagesBetweenChapters(
      before(),
      ps,
      ["/comic/002.jpg", "/comic/002.jpg", "/comic/001.jpg", "/comic/005.jpg"],
      { type: "chapter", id: "b" },
    );
    expect(result.movedPaths).toEqual([
      "/comic/001.jpg",
      "/comic/002.jpg",
      "/comic/005.jpg",
    ]);
    expect(result.removed.map((r) => r.chapter.name)).toEqual(["第一话"]);
    expect(result.removed[0].index).toBe(0);
    expect(result.chapters).toEqual([
      {
        id: "b",
        name: "第二话",
        paths: [
          "/comic/001.jpg",
          "/comic/002.jpg",
          "/comic/003.jpg",
          "/comic/004.jpg",
          "/comic/005.jpg",
        ],
      },
    ]);
  });
});

describe("分话视图组内拖拽排序与跨话插入", () => {
  const p = (n: number) => `/comic/${String(n).padStart(3, "0")}.jpg`;
  const pathsOf = (list: PageImage[]) => list.map((x) => x.path);

  it("组内排序只重排该组占据的槽位，不影响其他组页面位置", () => {
    const list = pages(5); // 001..005
    // 组 A 占 001,003,004（在整本页序中不连续）
    const members = [p(1), p(3), p(4)];
    // 把 004 拖到 003 上（arrayMove 语义：插入到 003 当前展示下标 1）
    const next = reorderGroupPages(list, members, [p(4)], p(3));
    expect(next && pathsOf(next)).toEqual([p(1), p(2), p(4), p(3), p(5)]);
    // 其他组页面（002、005）保持原下标
    expect(next![1].path).toBe(p(2));
    expect(next![4].path).toBe(p(5));

    // 把 001 拖到 004 上（展示下标 2）：组内变为 003,004,001
    const next2 = reorderGroupPages(list, members, [p(1)], p(4));
    expect(next2 && pathsOf(next2)).toEqual([p(3), p(2), p(4), p(1), p(5)]);
  });

  it("组内排序边界：拖到自身、非组内页或目标在移动集合中均返回 null", () => {
    const list = pages(4);
    const members = [p(1), p(2)];
    expect(reorderGroupPages(list, members, [p(2)], p(2))).toBeNull();
    expect(reorderGroupPages(list, members, [p(2)], p(3))).toBeNull();
    expect(reorderGroupPages(list, members, [p(2), p(1)], p(1))).toBeNull();
    expect(reorderGroupPages(list, members, [p(3)], p(1))).toBeNull();
    // 反向拖到前一个页面上：arrayMove 语义，被拖页占据目标位置
    expect(pathsOf(reorderGroupPages(list, members, [p(2)], p(1))!)).toEqual([
      p(2),
      p(1),
      p(3),
      p(4),
    ]);
  });

  it("多选整组排序保持被拖页面的相对顺序，其他组的槽位不变", () => {
    const list = pages(5);
    const members = [p(1), p(2), p(4)];
    // 拖 001、004 这个块到 002 的位置（展示下标 1）：剩余 [002]，插入到下标 1 → 002,001,004
    // 该组占据整本页序的槽位 0/1/3，槽位 2 的 003 保持不动
    const next = reorderGroupPages(list, members, [p(4), p(1)], p(2));
    expect(next && pathsOf(next)).toEqual([p(2), p(1), p(3), p(4), p(5)]);
  });

  it("跨话插入按 before / after 把页面块放到目标页旁边，其他页面顺序不变", () => {
    const list = pages(4);
    expect(pathsOf(movePagesNearTarget(list, [p(1)], p(3), "before")!)).toEqual([
      p(2),
      p(1),
      p(3),
      p(4),
    ]);
    expect(pathsOf(movePagesNearTarget(list, [p(1)], p(3), "after")!)).toEqual([
      p(2),
      p(3),
      p(1),
      p(4),
    ]);
    expect(pathsOf(movePagesNearTarget(list, [p(1), p(2)], p(4), "after")!)).toEqual([
      p(3),
      p(4),
      p(1),
      p(2),
    ]);
  });

  it("跨话插入边界：目标在移动集合中、无变化或不存在时返回 null", () => {
    const list = pages(3);
    expect(movePagesNearTarget(list, [p(1)], p(1), "before")).toBeNull();
    expect(movePagesNearTarget(list, [p(2)], p(1), "after")).toBeNull();
    expect(movePagesNearTarget(list, [p(1)], p(9), "before")).toBeNull();
    expect(movePagesNearTarget(list, [p(9)], p(1), "before")).toBeNull();
  });
});

describe("空话（0 页话）的保留与导出边界", () => {
  const p = (n: number) => `/comic/${String(n).padStart(3, "0")}.jpg`;
  const empty: Chapter = { id: "ch_e", name: "第一话", paths: [] };

  it("addChapter 新建话或移页时保留已有空话", () => {
    const withEmpty: Chapter[] = [
      empty,
      { id: "ch_1", name: "第二话", paths: [p(1)] },
    ];
    // 新建话取走 001：第二话被移空移除，但空话保留
    const after = addChapter(
      withEmpty,
      { id: "ch_2", name: "第三话", paths: [p(1), p(2)] },
      pages(3),
    );
    expect(after.map((c) => c.id)).toEqual(["ch_e", "ch_2"]);
    expect(after[0].paths).toEqual([]);
  });

  it("removePathsFromChapters 删除页面时不会连带移除空话", () => {
    const chapters: Chapter[] = [
      empty,
      { id: "ch_1", name: "第二话", paths: [p(1), p(2)] },
    ];
    const next = removePathsFromChapters(chapters, [p(1), p(2)]);
    expect(next).toEqual([empty]);
    // 没有实际变化时保持原引用
    expect(removePathsFromChapters(chapters, [p(9)])).toBe(chapters);
  });

  it("movePagesBetweenChapters 移出页面不波及空话，空话可作为目标移入", () => {
    const chapters: Chapter[] = [
      empty,
      { id: "ch_1", name: "第二话", paths: [p(1), p(2)] },
    ];
    const ps = pages(3);
    const toUnassigned = movePagesBetweenChapters(chapters, ps, [p(1), p(2)], {
      type: "unassigned",
    });
    expect(toUnassigned.chapters).toEqual([empty]);
    expect(toUnassigned.removed.map((r) => r.chapter.id)).toEqual(["ch_1"]);

    const intoEmpty = movePagesBetweenChapters(chapters, ps, [p(2)], {
      type: "chapter",
      id: "ch_e",
    });
    expect(intoEmpty.chapters.find((c) => c.id === "ch_e")?.paths).toEqual([p(2)]);
    expect(intoEmpty.movedPaths).toEqual([p(2)]);
    expect(intoEmpty.removed).toEqual([]);
    expect(intoEmpty.chapters.find((c) => c.id === "ch_1")?.paths).toEqual([p(1)]);
  });

  it("导出规划跳过空话；仅有空话时回退整本并标记为无可用话", () => {
    const onlyEmpty = task([{ id: "e", name: "第一话", paths: [] }]);
    const plan = planTaskExport(onlyEmpty, false);
    expect(plan.whole).toBe(true);
    expect(plan.chapterCount).toBe(0);
    expect(plan.drafts.map((t) => t.id)).toEqual(["t1"]);
    expect(hasUsableChapters(onlyEmpty.chapters)).toBe(false);
    expect(countUsableChapters(onlyEmpty.chapters)).toBe(0);

    const mixed = task([
      { id: "e", name: "第一话", paths: [] },
      { id: "a", name: "第二话", paths: [p(1)] },
      { id: "b", name: "第三话", paths: [p(2)] },
    ]);
    const mixedPlan = planTaskExport(mixed, false);
    expect(mixedPlan.whole).toBe(false);
    expect(mixedPlan.chapterCount).toBe(2);
    expect(mixedPlan.drafts.map((t) => t.title)).toEqual(["海贼王-第二话", "海贼王-第三话"]);
    expect(mixedPlan.unassignedPages).toBe(4);
    expect(hasUsableChapters(mixed.chapters)).toBe(true);
    expect(countUsableChapters(mixed.chapters)).toBe(2);
  });
});

describe("话排序与默认名自动重编号", () => {
  const auto = (id: string, name: string, paths: string[] = []): Chapter => ({
    id,
    name,
    paths,
    autoName: true,
  });
  const custom = (id: string, name: string, paths: string[] = []): Chapter => ({
    id,
    name,
    paths,
  });

  it("仅 autoName 为 true 的话按出现顺序从 1 编号，自定义话不占号也不改名", () => {
    // 用户示例：排序后 [第二话, 第一话] → [第一话, 第二话]
    const swapped = [auto("a", "第二话"), auto("b", "第一话")];
    const r1 = renumberAutoChapters(swapped);
    expect(r1.chapters.map((c) => c.name)).toEqual(["第一话", "第二话"]);
    expect(r1.renamedCount).toBe(2);
    // 排序后 [第二话, xxx, 第一话] → [第一话, xxx, 第二话]
    const withCustom = [auto("a", "第二话"), custom("x", "xxx"), auto("b", "第一话")];
    const r2 = renumberAutoChapters(withCustom);
    expect(r2.chapters.map((c) => c.name)).toEqual(["第一话", "xxx", "第二话"]);
    expect(r2.renamedCount).toBe(2);
    expect(r2.chapters[1]).toBe(withCustom[1]);
  });

  it("开头有自定义话时默认话仍从第一话开始编号", () => {
    const list = [custom("x", "序章"), auto("a", "第三话"), auto("b", "第二话")];
    expect(renumberAutoChapters(list).chapters.map((c) => c.name)).toEqual([
      "序章",
      "第一话",
      "第二话",
    ]);
  });

  it("未标记 autoName 的话不参与自动重编号（即使名称形如第X话）", () => {
    const list = [custom("a", "第二话"), custom("b", "第一话")];
    const r = renumberAutoChapters(list);
    expect(r.chapters).toBe(list);
    expect(r.renamedCount).toBe(0);
  });

  it("编号已符合顺序时返回原数组引用且不计数", () => {
    const list = [auto("a", "第一话"), custom("x", "xxx"), auto("b", "第二话")];
    const r = renumberAutoChapters(list);
    expect(r.chapters).toBe(list);
    expect(r.renamedCount).toBe(0);
  });

  it("自动重命名使用当前界面语言模板", () => {
    setLanguagePref("en");
    const list = [auto("a", "Chapter 2"), auto("b", "Chapter 1")];
    const r = renumberAutoChapters(list);
    expect(r.chapters.map((c) => c.name)).toEqual(["Chapter 1", "Chapter 2"]);
  });

  it("手动重命名 clear autoName，之后不再参与自动重编号", () => {
    const list = [auto("a", "第一话"), auto("b", "第二话")];
    const renamed = renameChapter(list, "b", "番外");
    expect(renamed.find((c) => c.id === "b")?.autoName).toBe(false);
    // 排序后：番外 保持自定义，第一话 参与自动编号
    const reordered = reorderChapters(renamed, "b", "a")!;
    const r = renumberAutoChapters(reordered);
    expect(r.chapters.map((c) => c.name)).toEqual(["番外", "第一话"]);
    expect(r.renamedCount).toBe(0);
  });

  it("reorderChapters 按 arrayMove 语义移动且不改动页归属", () => {
    const list = [
      { id: "a", name: "第一话", paths: ["p1"], autoName: true },
      { id: "b", name: "第二话", paths: ["p2"], autoName: true },
      { id: "c", name: "第三话", paths: ["p3"], autoName: true },
    ];
    const moved = reorderChapters(list, "a", "c")!;
    expect(moved.map((c) => c.id)).toEqual(["b", "c", "a"]);
    expect(moved.find((c) => c.id === "a")?.paths).toEqual(["p1"]);
    expect(list.map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(reorderChapters(list, "b", "b")).toBeNull();
    expect(reorderChapters(list, "missing", "a")).toBeNull();
    const back = reorderChapters(moved, "a", "b")!;
    expect(back.map((c) => c.id)).toEqual(["a", "b", "c"]);
  });
});
