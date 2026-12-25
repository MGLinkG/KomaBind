import { describe, expect, it } from "vitest";
import {
  invertChapterSelection,
  nextChapterSelection,
  toggleChapterGroupSelection,
} from "./chapterSelection";

const ORDER = ["/c/001.jpg", "/c/002.jpg", "/c/003.jpg", "/c/004.jpg"];
const ALL = new Set(ORDER);

describe("分话视图点击选择", () => {
  it("普通单击切换勾选，可逐张累加多选", () => {
    const first = nextChapterSelection({
      selected: new Set(),
      displayOrder: ORDER,
      path: ORDER[0],
      shiftKey: false,
      exclusiveKey: false,
      anchor: null,
    });
    expect([...first.next]).toEqual([ORDER[0]]);
    expect(first.nextAnchor).toBe(0);

    const second = nextChapterSelection({
      selected: first.next,
      displayOrder: ORDER,
      path: ORDER[2],
      shiftKey: false,
      exclusiveKey: false,
      anchor: first.nextAnchor,
    });
    expect([...second.next]).toEqual([ORDER[0], ORDER[2]]);
    expect(second.nextAnchor).toBe(2);

    const deselected = nextChapterSelection({
      selected: second.next,
      displayOrder: ORDER,
      path: ORDER[0],
      shiftKey: false,
      exclusiveKey: false,
      anchor: second.nextAnchor,
    });
    expect([...deselected.next]).toEqual([ORDER[2]]);
    expect(deselected.nextAnchor).toBe(0);
  });

  it("全选后单击已勾选图片，仅取消该张（其余保持勾选）", () => {
    const result = nextChapterSelection({
      selected: ALL,
      displayOrder: ORDER,
      path: ORDER[1],
      shiftKey: false,
      exclusiveKey: false,
      anchor: 0,
    });
    expect([...result.next]).toEqual([ORDER[0], ORDER[2], ORDER[3]]);
    expect(result.next.size).toBe(ORDER.length - 1);
  });

  it("Ctrl/⌘ 单击清空后仅选当前页（快速单选替换）", () => {
    const result = nextChapterSelection({
      selected: ALL,
      displayOrder: ORDER,
      path: ORDER[3],
      shiftKey: false,
      exclusiveKey: true,
      anchor: 0,
    });
    expect([...result.next]).toEqual([ORDER[3]]);
    expect(result.nextAnchor).toBe(3);
  });

  it("Shift 单击从锚点到当前页加入区间，不清空已有选择且锚点不变", () => {
    const result = nextChapterSelection({
      selected: new Set([ORDER[0]]),
      displayOrder: ORDER,
      path: ORDER[2],
      shiftKey: true,
      exclusiveKey: false,
      anchor: 1,
    });
    expect([...result.next]).toEqual([ORDER[0], ORDER[1], ORDER[2]]);
    expect(result.nextAnchor).toBe(1);
  });

  it("无锚点时 Shift 单击退化为普通切换；未知路径不改变状态", () => {
    const noAnchor = nextChapterSelection({
      selected: new Set(),
      displayOrder: ORDER,
      path: ORDER[1],
      shiftKey: true,
      exclusiveKey: false,
      anchor: null,
    });
    expect([...noAnchor.next]).toEqual([ORDER[1]]);

    const unknown = nextChapterSelection({
      selected: ALL,
      displayOrder: ORDER,
      path: "/c/missing.jpg",
      shiftKey: false,
      exclusiveKey: false,
      anchor: 2,
    });
    expect(unknown.next.size).toBe(ORDER.length);
    expect(unknown.nextAnchor).toBe(2);
  });
});

describe("反选与按话全选/取消", () => {
  it("反选在全部选中、部分选中、全部未选之间正确切换", () => {
    expect(invertChapterSelection(ALL, ORDER).size).toBe(0);
    expect([...invertChapterSelection(new Set(), ORDER)]).toEqual(ORDER);
    expect([...invertChapterSelection(new Set([ORDER[1]]), ORDER)]).toEqual([
      ORDER[0],
      ORDER[2],
      ORDER[3],
    ]);
  });

  it("按话全选/取消只影响本话路径，不影响其他话与未分组", () => {
    const initial = new Set([ORDER[3]]);
    const selected = toggleChapterGroupSelection(initial, ORDER.slice(0, 2), true);
    expect([...selected].sort()).toEqual([ORDER[0], ORDER[1], ORDER[3]].sort());
    expect(initial.size).toBe(1); // 不修改原集合

    const deselected = toggleChapterGroupSelection(selected, ORDER.slice(0, 2), false);
    expect([...deselected]).toEqual([ORDER[3]]);
  });
});
