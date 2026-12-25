import { beforeEach, describe, expect, it } from "vitest";
import { setLanguagePref } from "@/i18n";
import {
  addChapter,
  buildChapterTask,
  buildUnassignedTask,
  chapterDisplayName,
  chapterFileStem,
  chapterNumberFromName,
  chapterNumberPrefix,
  chapterRangeLabel,
  countUsableChapters,
  defaultChapterName,
  hasChapterNumbering,
  hasUsableChapters,
  mergeChapters,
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
  setChapterNumbering,
  sortChaptersByName,
  survivingChapterNamesAfterCreate,
  toChineseNumber,
  unassignedFileStem,
  unassignedPages,
  withChapterNumberPrefix,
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
    expect(chapterNumberFromName("章 3")).toBe(3);
    expect(chapterNumberFromName("12장")).toBe(12);
    expect(chapterNumberFromName("序章")).toBeNull();
  });

  it("默认话名递增：无话为第一话，已有话取最大序号 + 1", () => {
    expect(defaultChapterName([])).toBe("第一话");
    expect(defaultChapterName([{ name: "第一话" }, { name: "第二话" }])).toBe("第三话");
    expect(defaultChapterName([{ name: "第一话" }, { name: "第五话" }])).toBe("第六话");
    expect(defaultChapterName([{ name: "序章" }])).toBe("第一话");
  });

  it("包含自定义名话时按已有最大序号递增，不被话数量多顶一号", () => {
    // 第一话、女仆（自定义名）、第二话：最大序号 2，新建应为第三话而不是第四话
    expect(
      defaultChapterName([
        { name: "第一话" },
        { name: "女仆" },
        { name: "第二话" },
      ]),
    ).toBe("第三话");
    expect(
      defaultChapterName([
        { name: "女仆" },
        { name: "第一话" },
        { name: "第二话" },
      ]),
    ).toBe("第三话");
    // 仅自定义名话时不跳号
    expect(defaultChapterName([{ name: "女仆" }, { name: "番外" }])).toBe("第一话");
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

describe("话序号前缀", () => {
  it("按位置拼接「1. 原名」，未启用时保持原名", () => {
    expect(chapterNumberPrefix(0, true)).toBe("1. ");
    expect(chapterNumberPrefix(9, true)).toBe("10. ");
    expect(chapterNumberPrefix(0, false)).toBe("");
    expect(withChapterNumberPrefix(2, "校园篇", true)).toBe("3. 校园篇");
    expect(withChapterNumberPrefix(2, "校园篇", false)).toBe("校园篇");

    const list: Chapter[] = [
      { id: "a", name: "女仆", paths: [], numbered: true },
      { id: "b", name: "第二话", paths: [] },
      { id: "c", name: "校园篇", paths: [], numbered: true },
    ];
    expect(chapterDisplayName(list, list[0])).toBe("1. 女仆");
    expect(chapterDisplayName(list, list[1])).toBe("第二话");
    expect(chapterDisplayName(list, list[2])).toBe("3. 校园篇");
    // 不在当前列表中（如已删除的话）退回原名
    expect(chapterDisplayName([], list[0])).toBe("女仆");
  });

  it("排序后展示前缀自动跟随新位置，话名不被改动", () => {
    const list: Chapter[] = [
      { id: "a", name: "第二话", paths: ["/comic/001.jpg"], autoName: true, numbered: true },
      { id: "b", name: "序章", paths: ["/comic/002.jpg"], numbered: true },
      { id: "c", name: "第一话", paths: ["/comic/003.jpg"], autoName: true, numbered: true },
    ];
    const moved = reorderChapters(list, "c", "b")!;
    const { chapters: renamed } = renumberAutoChapters(moved);
    expect(renamed.map((c) => c.name)).toEqual(["第一话", "第二话", "序章"]);
    expect(renamed.map((c) => chapterDisplayName(renamed, c))).toEqual([
      "1. 第一话",
      "2. 第二话",
      "3. 序章",
    ]);
    expect(renamed.every((c) => c.numbered === true)).toBe(true);
  });

  it("添加/移除序号前缀作用于全部话（含 0 页空话），不改原名且可撤销", () => {
    const before: Chapter[] = [
      { id: "a", name: "女仆", paths: ["/comic/001.jpg"] },
      { id: "b", name: "空话", paths: [], autoName: true },
    ];
    expect(hasChapterNumbering(before)).toBe(false);
    const added = setChapterNumbering(before, true);
    expect(added.changedCount).toBe(2);
    expect(added.chapters.every((c) => c.numbered === true)).toBe(true);
    expect(added.chapters.map((c) => c.name)).toEqual(["女仆", "空话"]);
    expect(hasChapterNumbering(added.chapters)).toBe(true);
    // 已启用时再次添加返回原引用
    const again = setChapterNumbering(added.chapters, true);
    expect(again.changedCount).toBe(0);
    expect(again.chapters).toBe(added.chapters);

    const removed = setChapterNumbering(added.chapters, false);
    expect(removed.changedCount).toBe(2);
    expect(removed.chapters.every((c) => !("numbered" in c))).toBe(true);
    expect(removed.chapters.map((c) => c.name)).toEqual(["女仆", "空话"]);
    expect(hasChapterNumbering(removed.chapters)).toBe(false);
    // 原数组未被修改
    expect(before.every((c) => !("numbered" in c))).toBe(true);
  });

  it("启用前缀后新建话继承编号；未启用时不带标记", () => {
    const plain: Chapter[] = [{ id: "a", name: "第一话", paths: ["/comic/001.jpg"] }];
    const plainNext = addChapter(plain, {
      id: "n",
      name: "第二话",
      paths: [],
      autoName: true,
    });
    expect(plainNext.find((c) => c.id === "n")?.numbered).toBeUndefined();

    const numbered = setChapterNumbering(plain, true).chapters;
    const next = addChapter(numbered, {
      id: "n",
      name: "第二话",
      paths: [],
      autoName: true,
    });
    const created = next.find((c) => c.id === "n")!;
    expect(created.numbered).toBe(true);
    expect(chapterDisplayName(next, created)).toBe("2. 第二话");
  });

  it("自动重编号与手动改名都保留编号标记", () => {
    const list: Chapter[] = [
      { id: "a", name: "第二话", paths: [], autoName: true, numbered: true },
      { id: "b", name: "第一话", paths: [], autoName: true, numbered: true },
    ];
    const { chapters: renamed } = renumberAutoChapters(list);
    expect(renamed.map((c) => c.numbered)).toEqual([true, true]);
    const manual = renameChapter(renamed, "a", "番外");
    const target = manual.find((c) => c.id === "a")!;
    expect(target.numbered).toBe(true);
    expect(target.autoName).toBe(false);
    expect(chapterDisplayName(manual, target)).toBe("1. 番外");
  });

  it("导出任务标题与选页影响提示使用带前缀展示名", () => {
    const t = task([
      { id: "a", name: "女仆", paths: ["/comic/001.jpg", "/comic/002.jpg"], numbered: true },
      { id: "b", name: "第二话", paths: ["/comic/003.jpg"], numbered: true },
    ]);
    const sub = buildChapterTask(t, t.chapters[1]);
    expect(sub?.title).toBe("海贼王-2. 第二话");
    expect(selectionChapterImpact(t.chapters, ["/comic/002.jpg"])).toEqual([
      { name: "1. 女仆", moved: 1, emptied: false },
    ]);
  });
});

describe("合并话", () => {
  const make = () =>
    task([
      { id: "a", name: "第一话", paths: ["/comic/001.jpg", "/comic/003.jpg"], autoName: true },
      { id: "b", name: "第二话", paths: ["/comic/002.jpg", "/comic/004.jpg"] },
      { id: "c", name: "第三话", paths: ["/comic/005.jpg", "/comic/006.jpg"] },
    ]);

  it("合并后保留目标话位置与名称，页面按整本页序合并，其他被合并话移除", () => {
    const t = make();
    const next = mergeChapters(t.chapters, t.pages, "a", ["b", "c"], "合订");
    expect(next?.map((c) => c.id)).toEqual(["a"]);
    const merged = next![0];
    expect(merged.name).toBe("合订");
    expect(merged.paths).toEqual([
      "/comic/001.jpg",
      "/comic/002.jpg",
      "/comic/003.jpg",
      "/comic/004.jpg",
      "/comic/005.jpg",
      "/comic/006.jpg",
    ]);
    // 合并结果视为自定义话名
    expect(merged.autoName).toBeUndefined();
    // 未分组页与整本页序不变
    expect(unassignedPages(t.pages, next!)).toEqual([]);
  });

  it("目标话在中间时保留原位置，未参与的话顺序不变", () => {
    const t = make();
    const next = mergeChapters(t.chapters, t.pages, "b", ["a"], "第一话");
    expect(next?.map((c) => c.id)).toEqual(["b", "c"]);
    expect(next![0].name).toBe("第一话");
    expect(next![0].paths).toEqual([
      "/comic/001.jpg",
      "/comic/002.jpg",
      "/comic/003.jpg",
      "/comic/004.jpg",
    ]);
  });

  it("继承序号前缀状态，支持空话参与合并", () => {
    const t = task([
      { id: "a", name: "第一话", paths: ["/comic/001.jpg"], numbered: true },
      { id: "b", name: "空话", paths: [] },
    ]);
    const next = mergeChapters(t.chapters, t.pages, "b", ["a"], "空话");
    expect(next?.map((c) => c.id)).toEqual(["b"]);
    expect(next![0].numbered).toBe(true);
    expect(next![0].paths).toEqual(["/comic/001.jpg"]);
    expect(chapterDisplayName(next!, next![0])).toBe("1. 空话");

    const bothEmpty = task([
      { id: "e1", name: "甲", paths: [] },
      { id: "e2", name: "乙", paths: [] },
    ]);
    const mergedEmpty = mergeChapters(bothEmpty.chapters, bothEmpty.pages, "e1", ["e2"], "甲乙");
    expect(mergedEmpty).toHaveLength(1);
    expect(mergedEmpty![0].paths).toEqual([]);
  });

  it("普通合并清除目标话原有的自动命名标记", () => {
    const t = make();
    const next = mergeChapters(t.chapters, t.pages, "a", ["b"], "第一话");
    expect(next![0].autoName).toBeUndefined();
  });

  it("参数无效时返回 null（未选其他话 / 名称为空 / 目标不存在）", () => {
    const t = make();
    expect(mergeChapters(t.chapters, t.pages, "a", [], "合并")).toBeNull();
    expect(mergeChapters(t.chapters, t.pages, "a", ["a"], "合并")).toBeNull();
    expect(mergeChapters(t.chapters, t.pages, "a", ["b"], "   ")).toBeNull();
    expect(mergeChapters(t.chapters, t.pages, "missing", ["a"], "合并")).toBeNull();
  });

  it("新建话前的存活话名排除将被移空的话", () => {
    const t = make();
    expect(survivingChapterNamesAfterCreate(t.chapters, ["/comic/002.jpg", "/comic/004.jpg"]))
      .toEqual(["第一话", "第三话"]);
    expect(survivingChapterNamesAfterCreate(t.chapters, ["/comic/001.jpg"])).toEqual([
      "第一话",
      "第二话",
      "第三话",
    ]);
    const withEmpty = task([
      { id: "a", name: "甲", paths: ["/comic/001.jpg"] },
      { id: "e", name: "空话", paths: [] },
    ]);
    expect(survivingChapterNamesAfterCreate(withEmpty.chapters, ["/comic/001.jpg"])).toEqual([
      "空话",
    ]);
  });
});

describe("按话名整理话顺序（sortChaptersByName）", () => {
  const ch = (
    id: string,
    name: string,
    paths: string[] = [],
    autoName = false,
  ): Chapter => (autoName ? { id, name, paths, autoName: true } : { id, name, paths });

  it("少于 2 个话、顺序无变化或同名时返回 null", () => {
    expect(sortChaptersByName([])).toBeNull();
    expect(sortChaptersByName([ch("a", "甲")])).toBeNull();
    expect(sortChaptersByName([ch("a", "Alpha"), ch("b", "Beta")])).toBeNull();
    expect(sortChaptersByName([ch("a", "同名"), ch("b", "同名")])).toBeNull();
  });

  it("自然正序：数字按大小、忽略大小写与首尾空格，相似前缀相邻且不改页面归属", () => {
    const list = [
      ch("v10", "Vol 10", ["/p/10.jpg"]),
      ch("v2", "vol 2", ["/p/2.jpg"]),
      ch("v1b", "Vol 1  extra", ["/p/1b.jpg"]),
      ch("v1", "  VOL 1 ", ["/p/1.jpg", "/p/1x.jpg"]),
      ch("alpha", "alpha", []),
    ];
    const sorted = sortChaptersByName(list)!;
    expect(sorted.map((c) => c.id)).toEqual(["alpha", "v1", "v1b", "v2", "v10"]);
    // 原数组不被修改，各话页面与默认名标记原样保留
    expect(list.map((c) => c.id)).toEqual(["v10", "v2", "v1b", "v1", "alpha"]);
    expect(sorted.find((c) => c.id === "v1")?.paths).toEqual(["/p/1.jpg", "/p/1x.jpg"]);
    expect(sorted.find((c) => c.id === "v1b")?.paths).toEqual(["/p/1b.jpg"]);
    // 空话（0 页）同样按话名参与排序
    expect(sorted[0].paths).toEqual([]);
  });

  it("倒序与正序相反（含 0 页空话）", () => {
    const list = [
      ch("alpha", "alpha", ["/p/a.jpg"]),
      ch("v2", "Vol 2", []),
      ch("v10", "Vol 10", ["/p/10.jpg"]),
    ];
    expect(sortChaptersByName(list, "desc")!.map((c) => c.id)).toEqual([
      "v10",
      "v2",
      "alpha",
    ]);
  });

  it("默认名话按解析出的序号排序（不受汉字字面顺序影响），并保留 autoName", () => {
    const autos = [
      ch("c3", "第三话", ["/p/3.jpg"], true),
      ch("c1", "第一话", ["/p/1.jpg"], true),
      ch("c10", "第十话", ["/p/10.jpg"], true),
      ch("c2", "第二话", ["/p/2.jpg"], true),
    ];
    const sorted = sortChaptersByName(autos)!;
    expect(sorted.map((c) => c.id)).toEqual(["c1", "c2", "c3", "c10"]);
    expect(sorted.every((c) => c.autoName === true)).toBe(true);
    expect(sortChaptersByName(autos, "desc")!.map((c) => c.id)).toEqual([
      "c10",
      "c3",
      "c2",
      "c1",
    ]);
  });

  it("多语言默认名（Chapter / 章 / N장）按序号排序，与自定义话名混排保持稳定", () => {
    const list = [
      ch("en10", "Chapter 10", [], true),
      ch("custom", "My chapter", ["/p/m.jpg"]),
      ch("en2", "chapter 2", [], true),
      ch("empty", "note", []),
      ch("en1", "Chapter 1", [], true),
    ];
    expect(sortChaptersByName(list)!.map((c) => c.id)).toEqual([
      "en1",
      "en2",
      "en10",
      "custom",
      "empty",
    ]);
    // 日文 / 韩文默认模板各自按序号排序（中文「章 3」与「10장」跨文字排序依系统 locale，不在此断言）
    expect(
      sortChaptersByName([
        ch("ja3", "章 3", [], true),
        ch("ja1", "章 1", [], true),
      ])!.map((c) => c.id),
    ).toEqual(["ja1", "ja3"]);
    expect(
      sortChaptersByName([
        ch("ko10", "10장", [], true),
        ch("ko2", "2장", [], true),
      ])!.map((c) => c.id),
    ).toEqual(["ko2", "ko10"]);
  });

  it("排序后配合 renumberAutoChapters：默认名话按顺序重编号，自定义话名不变不占号", () => {
    const list = [
      ch("c3", "第三话", ["/p/3.jpg"], true),
      ch("custom", "zzz 自定义", ["/p/z.jpg"]),
      ch("c1", "第一话", ["/p/1.jpg"], true),
      ch("c2", "第二话", ["/p/2.jpg"], true),
    ];
    const sorted = sortChaptersByName(list)!;
    // 默认名话之间按序号排序（自定义话与中文的相对位置依系统 locale）
    expect(
      sorted.filter((c) => c.autoName).map((c) => c.id),
    ).toEqual(["c1", "c2", "c3"]);
    const { chapters: renamed } = renumberAutoChapters(sorted);
    // 默认名话按新位置重编号并跳过自定义名话；自定义话名与页面保持原样
    expect(renamed.filter((c) => c.autoName).map((c) => c.name)).toEqual([
      "第一话",
      "第二话",
      "第三话",
    ]);
    expect(renamed.find((c) => c.id === "custom")?.name).toBe("zzz 自定义");
    expect(renamed.find((c) => c.id === "custom")?.paths).toEqual(["/p/z.jpg"]);
    // 把默认名话放到非默认名位置时，重编号按 autoName 出现顺序从 1 计
    const scrambled = [
      { ...ch("c3b", "自定义名", ["/p/3.jpg"], true) },
      ch("c1b", "第九话", [], true),
      ch("c2a", "第十话", [], true),
    ];
    const renumbered = renumberAutoChapters(sortChaptersByName(scrambled)!);
    expect(
      renumbered.chapters.filter((c) => c.autoName).map((c) => c.name),
    ).toEqual(["第一话", "第二话", "第三话"]);
  });
});

describe("分话导出不带书名前缀", () => {
  it("文件名主干可选只用话名并保持非法字符清洗", () => {
    expect(chapterFileStem("海贼王", "第一话", false)).toBe("第一话");
    expect(chapterFileStem("A/B", "第1话:序", false)).toBe("第1话_序");
    // 默认仍带书名，避免影响未开启该选项的导出
    expect(chapterFileStem("海贼王", "第一话")).toBe("海贼王-第一话");
  });

  it("分话导出任务标题（文件与 ComicInfo Title）可只用话名", () => {
    const t = task([
      { id: "a", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
    ]);
    const ch = t.chapters[0];
    expect(buildChapterTask(t, ch, false)?.title).toBe("第一话");
    expect(buildChapterTask(t, ch, true)?.title).toBe("海贼王-第一话");
    expect(buildChapterTask(t, ch)?.title).toBe("海贼王-第一话");
    // 包内页面与元数据保持不变
    const sub = buildChapterTask(t, ch, false);
    expect(sub?.pages.map((p) => p.filename)).toEqual(["001.jpg", "002.jpg"]);
    expect(sub?.author).toBe("尾田");
  });

  it("未分组另存文件名与任务标题也可只用「未分组」", () => {
    const t = task([
      { id: "a", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
    ]);
    expect(unassignedFileStem("海贼王", false)).toBe("未分组");
    expect(unassignedFileStem("A/B", false)).toBe("未分组");
    expect(buildUnassignedTask(t, false)?.title).toBe("未分组");
    expect(buildUnassignedTask(t, true)?.title).toBe("海贼王-未分组");
  });

  it("导出规划开启不带书名时：分话与未分组草稿都不含书名，未分话整本保持原书名", () => {
    const split = task([
      { id: "a", name: "第一话", paths: ["/comic/001.jpg", "/comic/002.jpg"] },
      { id: "b", name: "第二话", paths: ["/comic/003.jpg"] },
    ]);
    const plan = planTaskExport(split, true, false);
    expect(plan.drafts.map((t) => t.title)).toEqual([
      "第一话",
      "第二话",
      "未分组",
    ]);
    expect(plan.chapterCount).toBe(2);
    expect(plan.unassignedPages).toBe(3);
    // 整本任务不因该选项改名
    const plain = task();
    const plainPlan = planTaskExport(plain, true, false);
    expect(plainPlan.whole).toBe(true);
    expect(plainPlan.drafts[0].title).toBe("海贼王");
  });
});

