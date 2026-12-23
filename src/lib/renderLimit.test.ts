import { describe, expect, it } from "vitest";
import {
  DEFAULT_RENDER_LIMIT,
  isFullRender,
  sanitizeRenderLimit,
} from "./renderLimit";

describe("全量渲染上限偏好", () => {
  it("清洗非法值回退默认 300 页", () => {
    expect(DEFAULT_RENDER_LIMIT).toBe(300);
    expect(sanitizeRenderLimit(undefined)).toBe(300);
    expect(sanitizeRenderLimit("bad")).toBe(300);
    expect(sanitizeRenderLimit(-5)).toBe(300);
    expect(sanitizeRenderLimit(5)).toBe(300);
    expect(sanitizeRenderLimit(999999)).toBe(300);
  });

  it("接受 0（不限）与合法页数", () => {
    expect(sanitizeRenderLimit(0)).toBe(0);
    expect(sanitizeRenderLimit(100)).toBe(100);
    expect(sanitizeRenderLimit(300)).toBe(300);
    expect(sanitizeRenderLimit(120.4)).toBe(120);
  });

  it("页数不超过上限走全量渲染，超过或为 0（不限）走对应分支", () => {
    expect(isFullRender(0, 300)).toBe(true);
    expect(isFullRender(300, 300)).toBe(true);
    expect(isFullRender(301, 300)).toBe(false);
    expect(isFullRender(5000, 0)).toBe(true);
  });
});
