import { describe, expect, it } from "vitest";
import type { PageImage } from "@/types";
import {
  applyCropToPages,
  applyRatio,
  aspectRatioOf,
  clampPixelRect,
  cropKey,
  formatPixelSize,
  hasActiveCrop,
  isFullPixelRect,
  isGifPath,
  movePixelRect,
  normalizeCrop,
  pixelRectForCrop,
  resizePixelRect,
  type PixelRect,
} from "./crop";

const IMG_W = 800;
const IMG_H = 600;

describe("裁剪纯函数", () => {
  it("归一化与像素矩形互转，并限制在边界内", () => {
    const crop = { x: 0.25, y: 0.5, width: 0.5, height: 0.25 };
    const px = pixelRectForCrop(crop, IMG_W, IMG_H);
    expect(px).toEqual({ x: 200, y: 300, w: 400, h: 150 });
    expect(normalizeCrop(px, IMG_W, IMG_H)).toEqual(crop);

    // 越界矩形夹紧后不超出边界
    const clamped = clampPixelRect({ x: -50, y: 580, w: 900, h: 2 }, IMG_W, IMG_H);
    expect(clamped.x).toBe(0);
    expect(clamped.w).toBe(IMG_W);
    expect(clamped.h).toBeGreaterThanOrEqual(32);
    expect(clamped.y + clamped.h).toBeLessThanOrEqual(IMG_H);
  });

  it("整幅选中视为未裁剪，有效裁剪返回 true", () => {
    const full = normalizeCrop({ x: 0, y: 0, w: IMG_W, h: IMG_H }, IMG_W, IMG_H);
    expect(hasActiveCrop(full)).toBe(false);
    expect(hasActiveCrop(null)).toBe(false);
    expect(hasActiveCrop(normalizeCrop({ x: 10, y: 10, w: 300, h: 300 }, IMG_W, IMG_H))).toBe(true);
    expect(isFullPixelRect({ x: 0, y: 0, w: IMG_W, h: IMG_H }, IMG_W, IMG_H)).toBe(true);
    expect(isFullPixelRect({ x: 1, y: 0, w: IMG_W - 1, h: IMG_H }, IMG_W, IMG_H)).toBe(false);
  });

  it("移动裁剪框不越界且大小不变", () => {
    const rect: PixelRect = { x: 100, y: 100, w: 200, h: 150 };
    expect(movePixelRect(rect, 30, -20, IMG_W, IMG_H)).toEqual({ x: 130, y: 80, w: 200, h: 150 });
    expect(movePixelRect(rect, -999, 999, IMG_W, IMG_H)).toEqual({ x: 0, y: 450, w: 200, h: 150 });
  });

  it("自由比例拖动边与角", () => {
    const rect: PixelRect = { x: 100, y: 100, w: 200, h: 150 };
    // 右边向东扩 50，左边不动
    expect(resizePixelRect(rect, "e", 50, 0, IMG_W, IMG_H, null)).toEqual({ x: 100, y: 100, w: 250, h: 150 });
    // 左上角向左上扩
    expect(resizePixelRect(rect, "nw", -30, -20, IMG_W, IMG_H, null)).toEqual({ x: 70, y: 80, w: 230, h: 170 });
    // 缩到最小尺寸后不再变小
    const tiny = resizePixelRect(rect, "se", -999, -999, IMG_W, IMG_H, null);
    expect(tiny.w).toBe(32);
    expect(tiny.h).toBe(32);
    expect(tiny.x).toBe(100);
    expect(tiny.y).toBe(100);
  });

  it("锁定 1:1 后角手柄与边手柄都保持正方形", () => {
    const rect: PixelRect = { x: 100, y: 100, w: 200, h: 150 };
    const se = resizePixelRect(rect, "se", 60, 10, IMG_W, IMG_H, 1);
    expect(se.w).toBe(se.h);
    expect(se.x).toBe(100);
    expect(se.y).toBe(100);
    expect(se.w).toBeGreaterThan(200);

    const e = resizePixelRect(rect, "e", 50, 0, IMG_W, IMG_H, 1);
    expect(e.w).toBe(e.h);
    expect(e.w).toBe(250);
    expect(e.x).toBe(100);
    // 垂直方向居中
    expect(e.y + e.h / 2).toBeCloseTo(100 + 150 / 2, 0);

    const nw = resizePixelRect(rect, "nw", -40, -10, IMG_W, IMG_H, 1);
    expect(nw.w).toBe(nw.h);
    expect(nw.x + nw.w).toBe(300);
    expect(nw.y + nw.h).toBe(250);
  });

  it("比例锁定时不超出图片边界", () => {
    const rect: PixelRect = { x: 500, y: 400, w: 250, h: 150 };
    const se = resizePixelRect(rect, "se", 400, 400, IMG_W, IMG_H, 3 / 4);
    expect(se.x + se.w).toBeLessThanOrEqual(IMG_W);
    expect(se.y + se.h).toBeLessThanOrEqual(IMG_H);
    expect(se.w / se.h).toBeCloseTo(3 / 4, 1);
    expect(aspectRatioOf("3:4")).toBeCloseTo(0.75);
    expect(aspectRatioOf("free")).toBeNull();
  });

  it("切换比例以中心为基准调整且保持边界内", () => {
    const rect: PixelRect = { x: 200, y: 150, w: 300, h: 200 };
    const square = applyRatio(rect, 1, IMG_W, IMG_H);
    expect(square.w).toBe(square.h);
    expect(square.x + square.w / 2).toBeCloseTo(350, 0);
    expect(square.y + square.h / 2).toBeCloseTo(250, 0);
    // 极端位置不会越界
    const edge = applyRatio({ x: 650, y: 500, w: 100, h: 80 }, 2 / 3, IMG_W, IMG_H);
    expect(edge.x).toBeGreaterThanOrEqual(0);
    expect(edge.y).toBeGreaterThanOrEqual(0);
    expect(edge.x + edge.w).toBeLessThanOrEqual(IMG_W);
    expect(edge.y + edge.h).toBeLessThanOrEqual(IMG_H);
    // 自由比例只夹紧
    expect(applyRatio(rect, null, IMG_W, IMG_H)).toEqual(rect);
  });

  it("裁剪签名与辅助函数", () => {
    const crop = { x: 0.25, y: 0.5, width: 0.5, height: 0.25 };
    expect(cropKey(crop)).toBe("0.250000,0.500000,0.500000,0.250000");
    expect(cropKey(null)).toBe("");
    expect(cropKey(undefined)).toBe("");
    expect(cropKey({ ...crop, x: 0.25001 })).not.toBe(cropKey(crop));
    expect(formatPixelSize({ x: 0, y: 0, w: 100.4, h: 49.6 })).toBe("100 × 50");
    expect(isGifPath("/a/b.GIF")).toBe(true);
    expect(isGifPath("/a/b.jpg")).toBe(false);
  });

  it("批量应用裁剪：同比例写入、去重跳过、GIF 跳过、恢复原图", () => {
    const pages: PageImage[] = [
      { path: "/c/1.jpg", filename: "1.jpg", crop: { x: 0, y: 0, width: 1, height: 1 } },
      { path: "/c/2.png", filename: "2.png" },
      { path: "/c/3.gif", filename: "3.gif" },
      { path: "/c/4.jpg", filename: "4.jpg" },
    ];
    const crop = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
    const r1 = applyCropToPages(pages, ["/c/1.jpg", "/c/2.png", "/c/3.gif"], crop);
    expect(r1.applied).toBe(2);
    expect(r1.skipped).toBe(1);
    expect(r1.pages[0].crop).toEqual(crop);
    expect(r1.pages[1].crop).toEqual(crop);
    // 未在目标集合内的页保持原引用
    expect(r1.pages[3]).toBe(pages[3]);
    expect(r1.pages[2]).toBe(pages[2]);
    // 原数组未被修改
    expect(pages[1].crop).toBeUndefined();

    // 再次应用相同裁剪：无变化
    const r2 = applyCropToPages(r1.pages, ["/c/1.jpg", "/c/2.png"], crop);
    expect(r2.applied).toBe(0);
    expect(r2.skipped).toBe(0);

    // 传 null 恢复原图并移除 crop 字段
    const r3 = applyCropToPages(r1.pages, ["/c/1.jpg"], null);
    expect(r3.applied).toBe(1);
    expect("crop" in r3.pages[0]).toBe(false);
    expect(r3.pages[1].crop).toEqual(crop);
  });
});
