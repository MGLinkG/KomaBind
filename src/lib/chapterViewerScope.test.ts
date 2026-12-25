import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHAPTER_VIEWER_SCOPE,
  sanitizeChapterViewerScope,
} from "./chapterViewerScope";

describe("分话视图大图翻页范围", () => {
  it("默认仅当前组内", () => {
    expect(DEFAULT_CHAPTER_VIEWER_SCOPE).toBe("group");
  });

  it("显式选择整本页序保持不变，缺失或非法值回退默认仅当前组内", () => {
    expect(sanitizeChapterViewerScope("book")).toBe("book");
    expect(sanitizeChapterViewerScope("group")).toBe("group");
    expect(sanitizeChapterViewerScope(undefined)).toBe("group");
    expect(sanitizeChapterViewerScope(null)).toBe("group");
    expect(sanitizeChapterViewerScope("bogus")).toBe("group");
  });
});
