import { beforeEach, describe, expect, it } from "vitest";
import {
  detectSystemLanguage,
  getLanguage,
  resolveLanguage,
  setLanguagePref,
  translate,
  type TKey,
} from "./index";
import { en } from "./en";
import { defaultChapterName, chapterRangeLabel, unassignedFileStem } from "@/lib/chapters";
import { describeUpdateError } from "@/lib/updater";
import { sanitizeFilename } from "@/lib/filename";

const CJK = /[\u4e00-\u9fff]/;

function placeholders(s: string): string[] {
  return [...s.matchAll(/\{\{([^}]*)\}\}/g)].map((m) => m[1]).sort();
}

beforeEach(() => {
  setLanguagePref("zh");
});

describe("系统语言检测与偏好解析", () => {
  it("中文系统语言 → zh，其他语言 → en", () => {
    expect(detectSystemLanguage(["zh-CN"])).toBe("zh");
    expect(detectSystemLanguage(["zh-Hant-TW"])).toBe("zh");
    expect(detectSystemLanguage(["en-US"])).toBe("en");
    expect(detectSystemLanguage(["ja-JP"])).toBe("en");
    expect(detectSystemLanguage(["fr-FR", "zh-CN"])).toBe("zh");
    expect(detectSystemLanguage(["en-GB", "zh-CN"])).toBe("en");
  });

  it("空语言列表回退中文（无浏览器环境）", () => {
    expect(detectSystemLanguage([])).toBe("zh");
  });

  it("手动偏好优先于系统语言", () => {
    expect(resolveLanguage("zh", ["en-US"])).toBe("zh");
    expect(resolveLanguage("en", ["zh-CN"])).toBe("en");
    expect(resolveLanguage("system", ["zh-CN"])).toBe("zh");
    expect(resolveLanguage("system", ["en-US"])).toBe("en");
  });
});

describe("运行时切换与文案翻译", () => {
  it("英文模式下返回英文并完成变量插值", () => {
    setLanguagePref("en");
    expect(getLanguage()).toBe("en");
    expect(translate("取消")).toBe("Cancel");
    expect(
      translate("已创建「{{title}}」，共 {{n}} 页", { title: "One Piece", n: 12 }),
    ).toBe('Created "One Piece" (12 pages)');
    expect(translate("扫描完成，新增 {{n}} 本", { n: 2 })).toBe(
      "Scan complete: 2 books added",
    );
  });

  it("英文复数：count 决定 _one / _other", () => {
    setLanguagePref("en");
    expect(translate("已选 {{count}} 页", { count: 1 })).toBe("1 page selected");
    expect(translate("已选 {{count}} 页", { count: 5 })).toBe("5 pages selected");
  });

  it("中文作为源语言：缺失英文键时回退中文原文并插值", () => {
    setLanguagePref("zh");
    expect(getLanguage()).toBe("zh");
    expect(translate("取消")).toBe("取消");
    expect(
      translate("已创建「{{title}}」，共 {{n}} 页", { title: "海贼王", n: 12 }),
    ).toBe("已创建「海贼王」，共 12 页");
    // 中文没有复数键时回退基础键
    expect(translate("已选 {{count}} 页", { count: 1 })).toBe("已选 1 页");
    expect(translate("已选 {{count}} 页", { count: 5 })).toBe("已选 5 页");
  });

  it("切换语言后立即影响纯函数与错误文案", () => {
    setLanguagePref("en");
    expect(defaultChapterName([])).toBe("Chapter 1");
    expect(unassignedFileStem("One Piece")).toBe("One Piece-Unassigned");
    expect(describeUpdateError(new Error("boom"))).toBe("Update failed: boom");
    expect(sanitizeFilename("   ")).toBe("Untitled");

    setLanguagePref("zh");
    expect(defaultChapterName([])).toBe("第一话");
    expect(describeUpdateError(new Error("boom"))).toBe("更新失败：boom");
    expect(sanitizeFilename("   ")).toBe("未命名");
  });

  it("页码范围标签随语言切换", () => {
    const pages = [
      { path: "/a/1.jpg", filename: "1.jpg" },
      { path: "/a/2.jpg", filename: "2.jpg" },
      { path: "/a/3.jpg", filename: "3.jpg" },
    ] as never[];
    setLanguagePref("en");
    expect(
      chapterRangeLabel(pages, { paths: ["/a/1.jpg", "/a/3.jpg"] }),
    ).toBe("2 pages total (non-contiguous)");
    expect(
      chapterRangeLabel(pages, { paths: ["/a/2.jpg"] }),
    ).toBe("Page 2");
    expect(
      chapterRangeLabel(pages, { paths: ["/a/1.jpg", "/a/2.jpg"] }),
    ).toBe("Pages 1–2");

    setLanguagePref("zh");
    expect(
      chapterRangeLabel(pages, { paths: ["/a/1.jpg", "/a/3.jpg"] }),
    ).toBe("共 2 页（不连续）");
  });
});

describe("英文词典完整性", () => {
  it("所有译文非空且占位符与键一致（单复数变体各自对齐）", () => {
    for (const [key, value] of Object.entries(en)) {
      expect(value.trim().length, `空译文：${key}`).toBeGreaterThan(0);
      expect(
        placeholders(value),
        `占位符不一致：${key}`,
      ).toEqual(placeholders(key));
    }
  });

  it("除「简体中文」选项名外，英文译文不含中文字符", () => {
    for (const [key, value] of Object.entries(en)) {
      if (key === "简体中文") continue;
      expect(CJK.test(value), `译文仍含中文：${key} → ${value}`).toBe(false);
    }
  });

  it("关键界面键在英文词典中存在", () => {
    const keys: TKey[] = [
      "取消",
      "设置",
      "打包当前为 CBZ",
      "导出全部话（{{n}} 话）",
      "正在检查…",
      "保存并导出 CBZ",
      "裁剪",
      "语言",
      "跟随系统",
    ];
    for (const k of keys) {
      expect(en[k]).toBeTruthy();
    }
  });
});
