import { describe, expect, it } from "vitest";
import {
  availableMoveTargets,
  hasChapterOwnership,
  resolveContextPaths,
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

  it("选择模式下右键未勾选页：仅操作该页，不动已有勾选", () => {
    expect(resolveContextPaths("d", true, new Set(["a", "b"]), ORDER)).toEqual([
      "d",
    ]);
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
