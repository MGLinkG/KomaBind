import { describe, expect, it } from "vitest";
import {
  chapterCollapseAvailability,
  setAllChaptersCollapsed,
} from "./chapterCollapse";

const CHAPTERS = [{ id: "ch1" }, { id: "ch2" }, { id: "ch3" }];

describe("分话视图批量收起 / 展开", () => {
  it("没有话时收起与展开均不可用", () => {
    const state = chapterCollapseAvailability([], new Set());
    expect(state).toEqual({
      allCollapsed: false,
      canCollapseAll: false,
      canExpandAll: false,
    });
  });

  it("全部展开时仅「全部收起」可用", () => {
    expect(chapterCollapseAvailability(CHAPTERS, new Set())).toEqual({
      allCollapsed: false,
      canCollapseAll: true,
      canExpandAll: false,
    });
  });

  it("全部折叠时仅「全部展开」可用", () => {
    expect(
      chapterCollapseAvailability(CHAPTERS, new Set(["ch1", "ch2", "ch3"])),
    ).toEqual({
      allCollapsed: true,
      canCollapseAll: false,
      canExpandAll: true,
    });
  });

  it("部分折叠时「全部收起」与「全部展开」均可用", () => {
    expect(chapterCollapseAvailability(CHAPTERS, new Set(["ch2"]))).toEqual({
      allCollapsed: false,
      canCollapseAll: true,
      canExpandAll: true,
    });
  });

  it("一键收起 / 展开返回新集合且不修改原集合、保留集合内其他 id", () => {
    const initial = new Set(["ch1", "unassigned-extra"]);
    const collapsed = setAllChaptersCollapsed(CHAPTERS, initial, true);
    expect([...collapsed].sort()).toEqual([
      "ch1",
      "ch2",
      "ch3",
      "unassigned-extra",
    ]);
    expect([...initial]).toEqual(["ch1", "unassigned-extra"]);

    const expanded = setAllChaptersCollapsed(CHAPTERS, collapsed, false);
    expect([...expanded]).toEqual(["unassigned-extra"]);
    expect(collapsed.size).toBe(4);
  });

  it("全部展开对已全展开的集合仍是幂等的新集合", () => {
    const initial = new Set<string>();
    const next = setAllChaptersCollapsed(CHAPTERS, initial, false);
    expect(next.size).toBe(0);
    expect(next).not.toBe(initial);
  });
});
