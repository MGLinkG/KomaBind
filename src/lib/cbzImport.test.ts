import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_CBZ_NUMBERING,
  cbzAppendGroups,
  cbzChaptersFromGroups,
  cbzDefaultTitle,
  cbzNumberPrefix,
  cbzResolvedTitles,
  clampCbzNumbering,
  classifyDropKind,
  summarizeCbzPreviews,
} from "./cbzImport";
import type { CbzPreview } from "./api";
import { setLanguagePref } from "@/i18n";

function preview(patch: Partial<CbzPreview>): CbzPreview {
  return {
    path: "/books/vol1.cbz",
    name: "vol1",
    ok: true,
    error: null,
    pageCount: 10,
    looseCount: 0,
    groups: [],
    title: "vol1",
    hasComicInfo: false,
    ...patch,
  };
}

beforeEach(() => {
  setLanguagePref("zh");
});

describe("拖拽类型判定", () => {
  it("单类分别判定为 folder / images / cbz", () => {
    expect(classifyDropKind({ dirs: ["/a"], images: [], cbz: [] })).toBe("folder");
    expect(classifyDropKind({ dirs: [], images: ["/a/1.jpg"], cbz: [] })).toBe("images");
    expect(classifyDropKind({ dirs: [], images: [], cbz: ["/a/1.cbz"] })).toBe("cbz");
  });

  it("多类混合判定为 mixed，全空判定为 other", () => {
    expect(
      classifyDropKind({ dirs: ["/a"], images: [], cbz: ["/a/1.cbz"] }),
    ).toBe("mixed");
    expect(
      classifyDropKind({ dirs: [], images: ["/a/1.jpg"], cbz: ["/a/1.cbz"] }),
    ).toBe("mixed");
    expect(
      classifyDropKind({ dirs: ["/a"], images: ["/a/1.jpg"], cbz: ["/a/1.cbz"] }),
    ).toBe("mixed");
    expect(classifyDropKind({ dirs: [], images: [], cbz: [] })).toBe("other");
  });
});

describe("CBZ 预览汇总", () => {
  it("只统计可导入本数的页数与分组数，并给出失败本数", () => {
    const s = summarizeCbzPreviews([
      preview({
        pageCount: 12,
        groups: [
          { name: "ch1", count: 6 },
          { name: "ch2", count: 5 },
        ],
      }),
      preview({
        path: "/books/bad.cbz",
        name: "bad",
        ok: false,
        error: "CBZ 已加密，无法导入",
        pageCount: 0,
      }),
      preview({ path: "/books/vol2.cbz", name: "vol2", pageCount: 8 }),
    ]);
    expect(s).toEqual({
      total: 3,
      importable: 2,
      failed: 1,
      pages: 20,
      groups: 2,
    });
  });

  it("全部失败时汇总为 0 页且没有可导入本数", () => {
    const s = summarizeCbzPreviews([
      preview({ ok: false, error: "x", pageCount: 0 }),
    ]);
    expect(s).toEqual({ total: 1, importable: 0, failed: 1, pages: 0, groups: 0 });
  });
});

describe("按子文件夹分组建话", () => {
  it("按当前语言生成默认话名并标记 autoName，跳过空组", () => {
    const chapters = cbzChaptersFromGroups([
      { paths: ["/imp/1.jpg", "/imp/2.jpg"] },
      { paths: [] },
      { paths: ["/imp/3.jpg"] },
    ]);
    expect(chapters).toHaveLength(2);
    expect(chapters[0].name).toBe("第一话");
    expect(chapters[1].name).toBe("第二话");
    expect(chapters.every((c) => c.autoName === true)).toBe(true);
    expect(chapters[0].paths).toEqual(["/imp/1.jpg", "/imp/2.jpg"]);
    expect(chapters[0].id).not.toBe(chapters[1].id);
  });

  it("英文界面默认话名为 Chapter N", () => {
    setLanguagePref("en");
    const chapters = cbzChaptersFromGroups([{ paths: ["/a/1.jpg"] }]);
    expect(chapters[0].name).toBe("Chapter 1");
  });
});

describe("追加时提取分话分组", () => {
  it("忽略失败本与空组，保持本与分组顺序", () => {
    const groups = cbzAppendGroups([
      {
        ok: true,
        groups: [
          { name: "ch1", paths: ["/a/1.jpg"] },
          { name: "empty", paths: [] },
          { name: "ch2", paths: ["/a/2.jpg", "/a/3.jpg"] },
        ],
      },
      { ok: false, groups: [{ name: "x", paths: ["/b/1.jpg"] }] },
      { ok: true, groups: [{ name: "y", paths: ["/c/1.jpg"] }] },
    ]);
    expect(groups).toEqual([
      { paths: ["/a/1.jpg"] },
      { paths: ["/a/2.jpg", "/a/3.jpg"] },
      { paths: ["/c/1.jpg"] },
    ]);
  });
});

describe("CBZ 导入书名与序号", () => {
  it("默认关闭序号；启用后按起始值、补零位数与分隔符生成前缀", () => {
    expect(DEFAULT_CBZ_NUMBERING.enabled).toBe(false);
    expect(cbzNumberPrefix(0, DEFAULT_CBZ_NUMBERING)).toBe("");
    const n = { ...DEFAULT_CBZ_NUMBERING, enabled: true };
    expect(cbzNumberPrefix(0, n)).toBe("01. ");
    expect(cbzNumberPrefix(9, n)).toBe("10. ");
    expect(
      cbzNumberPrefix(0, { ...n, start: 5, pad: 3, separator: " - " }),
    ).toBe("005 - ");
    expect(cbzNumberPrefix(1, { ...n, start: 5, pad: 3, separator: " - " })).toBe(
      "006 - ",
    );
    expect(cbzNumberPrefix(0, { ...n, pad: 0, separator: ". " })).toBe("1. ");
    expect(cbzNumberPrefix(0, { ...n, pad: 2, separator: "_" })).toBe("01_");
  });

  it("起始序号与补零位数夹紧到可用范围，分隔符截断长度", () => {
    expect(
      clampCbzNumbering({
        enabled: true,
        start: -5,
        pad: 99,
        separator: "abcdefgh",
      }),
    ).toEqual({ enabled: true, start: 0, pad: 6, separator: "abcdef" });
    expect(
      clampCbzNumbering({
        enabled: false,
        start: Number.NaN,
        pad: Number.NaN,
        separator: "",
      }),
    ).toEqual({ enabled: false, start: 0, pad: 0, separator: "" });
  });

  it("默认书名优先 ComicInfo Title，空则用文件名", () => {
    expect(cbzDefaultTitle(preview({ title: " 书一 ", name: "vol1" }))).toBe(
      "书一",
    );
    expect(cbzDefaultTitle(preview({ title: "", name: "vol1" }))).toBe("vol1");
    expect(
      cbzDefaultTitle(preview({ title: "", name: "", path: "/b/x.cbz" })),
    ).toBe("/b/x.cbz");
  });

  it("按列表顺序只给成功项加序号，保留手改书名并跳过失败项", () => {
    const previews = [
      preview({ path: "/b/one.cbz", name: "one", title: "One" }),
      preview({ path: "/b/bad.cbz", name: "bad", ok: false, title: "" }),
      preview({ path: "/b/two.cbz", name: "two", title: "Two" }),
      preview({ path: "/b/three.cbz", name: "three", title: "Three" }),
    ];
    const numbering = { ...DEFAULT_CBZ_NUMBERING, enabled: true };
    expect(
      cbzResolvedTitles(previews, { "/b/two.cbz": "  手改  " }, numbering),
    ).toEqual({
      "/b/one.cbz": "01. One",
      "/b/two.cbz": "02. 手改",
      "/b/three.cbz": "03. Three",
    });
  });

  it("手改留空时回退默认书名；关闭序号只保留书名", () => {
    const previews = [
      preview({ path: "/b/one.cbz", name: "one", title: "One" }),
      preview({ path: "/b/two.cbz", name: "two", title: "Two" }),
    ];
    expect(
      cbzResolvedTitles(
        previews,
        { "/b/one.cbz": "   " },
        { ...DEFAULT_CBZ_NUMBERING, enabled: true },
      ),
    ).toEqual({ "/b/one.cbz": "01. One", "/b/two.cbz": "02. Two" });
    expect(
      cbzResolvedTitles(
        previews,
        { "/b/one.cbz": " 新名 " },
        { ...DEFAULT_CBZ_NUMBERING, enabled: false },
      ),
    ).toEqual({ "/b/one.cbz": "新名", "/b/two.cbz": "Two" });
  });
});
