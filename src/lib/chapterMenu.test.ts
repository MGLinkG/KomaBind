import { describe, expect, it } from "vitest";
import {
  availableMoveTargets,
  filterChapterTargets,
  hasChapterOwnership,
  resolveContextPaths,
  shouldDismissMenuOnScroll,
} from "./chapterMenu";
import type { Chapter } from "@/types";

const ORDER = ["a", "b", "c", "d"];
const chapters: Chapter[] = [
  { id: "ch1", name: "第一话", paths: ["a"] },
  { id: "ch2", name: "第二话", paths: ["b", "c"] },
  { id: "ch3", name: "第三话", paths: [] },
];
const ownerByPath = new Map<string, string>([
  ["a", "ch1"],
  ["b", "ch2"],
  ["c", "ch2"],
]);

describe("分话右键菜单：操作页面集合", () => {
  it("非选择模式只操作右键命中的单页", () => {
    expect(resolveContextPaths("b", false, new Set(["a", "b"]), ORDER)).toEqual([
      "b",
    ]);
  });

  it("选择模式下右键已勾选页：操作全部已选页并按显示顺序排列", () => {
    expect(
      resolveContextPaths("b", true, new Set(["c", "a", "b"]), ORDER),
    ).toEqual(["a", "b", "c"]);
  });

  it("选择模式下已选集合含不在当前显示的路径时忽略之", () => {
    expect(
      resolveContextPaths("a", true, new Set(["a", "gone"]), ORDER),
    ).toEqual(["a"]);
  });

  it("选择模式下右键未勾选页：仍操作全部已选页（全场景统一），不只动该页", () => {
    expect(resolveContextPaths("d", true, new Set(["a", "b"]), ORDER)).toEqual([
      "a",
      "b",
    ]);
  });

  it("选择模式下右键空白/话头部（无命中页）：仍操作全部已选页", () => {
    expect(resolveContextPaths(null, true, new Set(["c", "a"]), ORDER)).toEqual([
      "a",
      "c",
    ]);
  });

  it("选择集合的页面均已失效时：回退到右键命中的单页，未命中则为空", () => {
    expect(
      resolveContextPaths("d", true, new Set(["gone"]), ORDER),
    ).toEqual(["d"]);
    expect(
      resolveContextPaths(null, true, new Set(["gone"]), ORDER),
    ).toEqual([]);
  });

  it("选择模式下尚无勾选：命中页回退单页，空白/话头部不产生操作页", () => {
    expect(resolveContextPaths("b", true, new Set(), ORDER)).toEqual(["b"]);
    expect(resolveContextPaths(null, true, new Set(), ORDER)).toEqual([]);
  });

  it("非选择模式右键空白/话头部：不产生操作页", () => {
    expect(resolveContextPaths(null, false, new Set(["a"]), ORDER)).toEqual([]);
  });
});

describe("分话右键菜单：可添加的目标话", () => {
  it("列出全部话（含 0 页空话）并保持原顺序", () => {
    expect(availableMoveTargets(chapters, ["d"], ownerByPath).map((c) => c.id)).toEqual([
      "ch1",
      "ch2",
      "ch3",
    ]);
  });

  it("排除操作集合全部页面都已在其中的话", () => {
    expect(availableMoveTargets(chapters, ["b", "c"], ownerByPath).map((c) => c.id)).toEqual([
      "ch1",
      "ch3",
    ]);
  });

  it("仅部分页面已在某话时该话仍可作为目标（其余页可移入）", () => {
    expect(availableMoveTargets(chapters, ["b", "d"], ownerByPath).map((c) => c.id)).toEqual([
      "ch1",
      "ch2",
      "ch3",
    ]);
  });

  it("无操作页面时没有目标", () => {
    expect(availableMoveTargets(chapters, [], ownerByPath)).toEqual([]);
  });
});

describe("分话右键菜单：移出话可用性", () => {
  it("页面在未分组时不可移出", () => {
    expect(hasChapterOwnership(["d"], ownerByPath)).toBe(false);
  });

  it("包含任一已分话页面时可用", () => {
    expect(hasChapterOwnership(["b", "d"], ownerByPath)).toBe(true);
  });
});

describe("右键菜单滚动收起判定", () => {
  const targetInsideMenu = {
    closest: (selector: string) => (selector === ".ctx-menu" ? {} : null),
  };
  const targetOutside = { closest: () => null };

  it("菜单内部滚动（子菜单滚轮与滚动条）不收起菜单", () => {
    expect(shouldDismissMenuOnScroll(targetInsideMenu)).toBe(false);
  });

  it("菜单外部的页面滚动仍收起菜单", () => {
    expect(shouldDismissMenuOnScroll(targetOutside)).toBe(true);
  });

  it("document / window 等无 closest 的滚动目标不收起菜单（WebView 聚焦输入框时的滚动定位）", () => {
    expect(shouldDismissMenuOnScroll(null)).toBe(false);
    expect(shouldDismissMenuOnScroll(undefined)).toBe(false);
    expect(shouldDismissMenuOnScroll({})).toBe(false);
  });
});

describe("「添加到话」搜索筛选", () => {
  const targets = [
    { name: "1、第一话" },
    { name: "2、第二话" },
    { name: "3、日常小剧场" },
    { name: "4、Diary" },
  ];
  const pick = (query: string) =>
    filterChapterTargets(targets, query, (t) => t.name).map((t) => t.name);

  it("空或纯空白关键字返回全部目标并保持原顺序", () => {
    expect(pick("")).toEqual(targets.map((t) => t.name));
    expect(pick("   ")).toEqual(targets.map((t) => t.name));
    expect(pick("")).not.toBe(targets);
  });

  it("按显示话名做子串匹配（中文、序号前缀均可命中）", () => {
    expect(pick("第二")).toEqual(["2、第二话"]);
    expect(pick("日常")).toEqual(["3、日常小剧场"]);
    expect(pick("1、")).toEqual(["1、第一话"]);
  });

  it("忽略首尾空格与拉丁字母大小写", () => {
    expect(pick("  diary  ")).toEqual(["4、Diary"]);
    expect(pick("DIARY")).toEqual(["4、Diary"]);
    expect(pick("  第一  ")).toEqual(["1、第一话"]);
  });

  it("没有匹配时返回空数组", () => {
    expect(pick("不存在的关键字")).toEqual([]);
    expect(pick("5、")).toEqual([]);
  });
});
