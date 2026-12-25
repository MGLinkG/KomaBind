import { describe, expect, it } from "vitest";
import {
  CHAPTER_ZOOM_LEVELS,
  GRID_ZOOM_LEVELS,
  LIST_ZOOM_LEVELS,
  clampZoomIndex,
  defaultZoomIndex,
  sanitizeZoomIndex,
  zoomLevels,
  zoomPercentLabel,
} from "./zoom";

describe("缩放档位表", () => {
  it("网格与分话 6 档、列表 4 档，且默认 100% 下标正确", () => {
    expect(GRID_ZOOM_LEVELS).toEqual([0.6, 0.8, 1, 1.25, 1.5, 2]);
    expect(LIST_ZOOM_LEVELS).toEqual([0.8, 1, 1.25, 1.5]);
    expect(CHAPTER_ZOOM_LEVELS).toEqual([0.6, 0.8, 1, 1.25, 1.5, 2]);
    expect(defaultZoomIndex("grid")).toBe(2);
    expect(defaultZoomIndex("list")).toBe(1);
    expect(defaultZoomIndex("chapters")).toBe(2);
    expect(zoomLevels("grid")[defaultZoomIndex("grid")]).toBe(1);
    expect(zoomLevels("list")[defaultZoomIndex("list")]).toBe(1);
    expect(zoomLevels("chapters")[defaultZoomIndex("chapters")]).toBe(1);
  });

  it("非法持久化值回退默认档，越界下标被钳制", () => {
    expect(sanitizeZoomIndex("grid", undefined)).toBe(2);
    expect(sanitizeZoomIndex("grid", "abc")).toBe(2);
    expect(sanitizeZoomIndex("grid", 1.5)).toBe(2);
    expect(sanitizeZoomIndex("grid", 99)).toBe(2);
    expect(sanitizeZoomIndex("list", -1)).toBe(1);
    expect(sanitizeZoomIndex("grid", 5)).toBe(5);
    expect(sanitizeZoomIndex("chapters", undefined)).toBe(2);
    expect(sanitizeZoomIndex("chapters", 99)).toBe(2);
    expect(clampZoomIndex("grid", -3)).toBe(0);
    expect(clampZoomIndex("grid", 99)).toBe(GRID_ZOOM_LEVELS.length - 1);
    expect(clampZoomIndex("list", 99)).toBe(LIST_ZOOM_LEVELS.length - 1);
    expect(clampZoomIndex("chapters", 99)).toBe(CHAPTER_ZOOM_LEVELS.length - 1);
  });

  it("百分比文案四舍五入到整数", () => {
    expect(zoomPercentLabel(0.6)).toBe("60%");
    expect(zoomPercentLabel(1)).toBe("100%");
    expect(zoomPercentLabel(1.25)).toBe("125%");
    expect(zoomPercentLabel(2)).toBe("200%");
  });
});
