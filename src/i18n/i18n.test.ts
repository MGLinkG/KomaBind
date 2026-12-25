import { beforeEach, describe, expect, it } from "vitest";
import {
  DICTIONARIES_BY_LANGUAGE,
  LANGUAGES,
  OTHER_LANGUAGES,
  dateLocale,
  detectSystemLanguage,
  getLanguage,
  resolveLanguage,
  setLanguagePref,
  translate,
  type TKey,
} from "./index";
import { en } from "./en";
import {
  chapterNumberFromName,
  chapterRangeLabel,
  defaultChapterName,
  unassignedFileStem,
} from "@/lib/chapters";
import { describeUpdateError } from "@/lib/updater";
import { sanitizeFilename } from "@/lib/filename";

const CJK = /[\u4e00-\u9fff]/;
const PLURAL_RE = /_(one|other)$/;
/** 允许保留汉字/本族语名称的键（语言选项名本身）。 */
const LABEL_KEYS = new Set(["简体中文"]);
/** 仅允许空词典的源语言。 */
const EMPTY_DICTS: readonly string[] = ["zh"];
/** 无空格分隔词的语言（用于「译文不得残留中文」检查）。 */
const LATIN_LOCALES = ["en", "fr", "de", "es"] as const;

function placeholders(s: string): string[] {
  return [...s.matchAll(/\{\{([^}]*)\}\}/g)].map((m) => m[1]).sort();
}

const BASE_KEYS = Object.keys(en).filter((k) => !PLURAL_RE.test(k));

beforeEach(() => {
  setLanguagePref("zh");
});

describe("系统语言检测与偏好解析", () => {
  it("按系统语言顺序匹配已支持语言（简繁区分）", () => {
    expect(detectSystemLanguage(["zh-CN"])).toBe("zh");
    expect(detectSystemLanguage(["zh-Hans-CN"])).toBe("zh");
    expect(detectSystemLanguage(["zh-SG"])).toBe("zh");
    expect(detectSystemLanguage(["english"])).toBe("en");
    expect(detectSystemLanguage(["zh-TW"])).toBe("zh-hant");
    expect(detectSystemLanguage(["zh-HK"])).toBe("zh-hant");
    expect(detectSystemLanguage(["zh-Hant-TW"])).toBe("zh-hant");
    expect(detectSystemLanguage(["en-US"])).toBe("en");
    expect(detectSystemLanguage(["ja-JP"])).toBe("ja");
    expect(detectSystemLanguage(["ko-KR"])).toBe("ko");
    expect(detectSystemLanguage(["fr-CA"])).toBe("fr");
    expect(detectSystemLanguage(["de-AT"])).toBe("de");
    expect(detectSystemLanguage(["es-MX"])).toBe("es");
    // 列表顺序优先：第一个受支持语言生效
    expect(detectSystemLanguage(["fr-FR", "zh-CN"])).toBe("fr");
    expect(detectSystemLanguage(["ru-RU", "ja-JP"])).toBe("ja");
    expect(detectSystemLanguage(["en-GB", "zh-CN"])).toBe("en");
  });

  it("全部为未支持语言时回退英文；空列表回退中文（无浏览器环境）", () => {
    expect(detectSystemLanguage(["ru-RU", "ar"])).toBe("en");
    expect(detectSystemLanguage([])).toBe("zh");
  });

  it("手动偏好优先于系统语言", () => {
    expect(resolveLanguage("zh", ["en-US"])).toBe("zh");
    expect(resolveLanguage("en", ["zh-CN"])).toBe("en");
    expect(resolveLanguage("ja", ["zh-CN"])).toBe("ja");
    expect(resolveLanguage("system", ["zh-CN"])).toBe("zh");
    expect(resolveLanguage("system", ["en-US"])).toBe("en");
    expect(resolveLanguage("system", ["ko-KR"])).toBe("ko");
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

  it("中文作为源语言：缺失译文时回退中文原文并插值", () => {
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

  it("其他语言：设置后立即生效并完成插值", () => {
    for (const o of OTHER_LANGUAGES) {
      setLanguagePref(o.value);
      expect(getLanguage(), o.value).toBe(o.value);
      const title = translate("设置");
      expect(title, o.value).toBe(
        DICTIONARIES_BY_LANGUAGE[o.value]["设置"],
      );
      if (o.value !== "zh-hant") {
        expect(title, o.value).not.toBe("设置");
      }
      const msg = translate("已创建「{{title}}」，共 {{n}} 页", {
        title: "KomaBind",
        n: 3,
      });
      expect(msg, o.value).toContain("KomaBind");
      expect(msg, o.value).toContain("3");
      expect(msg, o.value).not.toContain("{{");
    }
  });

  it("法语 / 德语 / 西班牙语按 count 使用单复数变体", () => {
    for (const lang of ["fr", "de", "es"] as const) {
      setLanguagePref(lang);
      const dict = DICTIONARIES_BY_LANGUAGE[lang];
      const one = translate("已选 {{count}} 页", { count: 1 });
      const many = translate("已选 {{count}} 页", { count: 5 });
      expect(one, lang).toBe(dict["已选 {{count}} 页_one"]!.replace("{{count}}", "1"));
      expect(many, lang).toBe(dict["已选 {{count}} 页_other"]!.replace("{{count}}", "5"));
      expect(one, lang).not.toBe(many);
    }
  });

  it("日韩 / 繁中无复数区分：count 仍正确插值基础文案", () => {
    for (const lang of ["zh-hant", "ja", "ko"] as const) {
      setLanguagePref(lang);
      const dict = DICTIONARIES_BY_LANGUAGE[lang];
      const one = translate("已选 {{count}} 页", { count: 1 });
      expect(one, lang).toBe(dict["已选 {{count}} 页"]!.replace("{{count}}", "1"));
    }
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

  it("默认话名与话名解析支持各语言的命名格式", () => {
    setLanguagePref("zh-hant");
    expect(defaultChapterName([])).toBe("第一話");
    setLanguagePref("ja");
    expect(defaultChapterName([])).toBe(
      DICTIONARIES_BY_LANGUAGE.ja["第 {{n}} 话"]!.replace("{{n}}", "1"),
    );
    setLanguagePref("ko");
    expect(defaultChapterName([])).toBe(
      DICTIONARIES_BY_LANGUAGE.ko["第 {{n}} 话"]!.replace("{{n}}", "1"),
    );
    setLanguagePref("fr");
    expect(defaultChapterName([])).toBe(
      DICTIONARIES_BY_LANGUAGE.fr["第 {{n}} 话"]!.replace("{{n}}", "1"),
    );
    setLanguagePref("de");
    expect(defaultChapterName([])).toBe(
      DICTIONARIES_BY_LANGUAGE.de["第 {{n}} 话"]!.replace("{{n}}", "1"),
    );
    setLanguagePref("es");
    expect(defaultChapterName([])).toBe(
      DICTIONARIES_BY_LANGUAGE.es["第 {{n}} 话"]!.replace("{{n}}", "1"),
    );

    expect(chapterNumberFromName("第二话")).toBe(2);
    expect(chapterNumberFromName("第3話")).toBe(3);
    expect(chapterNumberFromName("Chapter 4")).toBe(4);
    expect(chapterNumberFromName("Chapitre 5")).toBe(5);
    expect(chapterNumberFromName("Kapitel 6")).toBe(6);
    expect(chapterNumberFromName("Capítulo 7")).toBe(7);
    expect(chapterNumberFromName("제8화")).toBe(8);
    expect(chapterNumberFromName("章 9")).toBe(9);
    expect(chapterNumberFromName("10장")).toBe(10);
    expect(chapterNumberFromName("外传")).toBeNull();
  });

  it("各语言默认话名在已有默认话或自定义名话后正确递增", () => {
    setLanguagePref("en");
    expect(
      defaultChapterName([{ name: "Chapter 1" }, { name: "Bonus" }]),
    ).toBe("Chapter 2");
    setLanguagePref("zh-hant");
    expect(defaultChapterName([{ name: "第一話" }, { name: "番外" }])).toBe(
      "第二話",
    );
    setLanguagePref("ja");
    expect(defaultChapterName([{ name: "章 1" }, { name: "おまけ" }])).toBe(
      "章 2",
    );
    setLanguagePref("ko");
    expect(defaultChapterName([{ name: "1장" }, { name: "번외" }])).toBe(
      "2장",
    );
    setLanguagePref("fr");
    expect(
      defaultChapterName([{ name: "Chapitre 1" }, { name: "Bonus" }]),
    ).toBe("Chapitre 2");
    setLanguagePref("de");
    expect(
      defaultChapterName([{ name: "Kapitel 1" }, { name: "Bonus" }]),
    ).toBe("Kapitel 2");
    setLanguagePref("es");
    expect(
      defaultChapterName([{ name: "Capítulo 1" }, { name: "Extra" }]),
    ).toBe("Capítulo 2");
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
    expect(chapterRangeLabel(pages, { paths: ["/a/2.jpg"] })).toBe("Page 2");
    expect(
      chapterRangeLabel(pages, { paths: ["/a/1.jpg", "/a/2.jpg"] }),
    ).toBe("Pages 1–2");

    setLanguagePref("zh");
    expect(
      chapterRangeLabel(pages, { paths: ["/a/1.jpg", "/a/3.jpg"] }),
    ).toBe("共 2 页（不连续）");

    for (const o of OTHER_LANGUAGES) {
      setLanguagePref(o.value);
      const label = chapterRangeLabel(pages, { paths: ["/a/2.jpg"] });
      expect(label, o.value).toBe(
        DICTIONARIES_BY_LANGUAGE[o.value]["第 {{n}} 页"]!.replace("{{n}}", "2"),
      );
    }
  });

  it("日期区域随语言映射", () => {
    expect(dateLocale("zh")).toBe("zh-CN");
    expect(dateLocale("zh-hant")).toBe("zh-TW");
    expect(dateLocale("en")).toBe("en-US");
    expect(dateLocale("ja")).toBe("ja-JP");
    expect(dateLocale("ko")).toBe("ko-KR");
    expect(dateLocale("fr")).toBe("fr-FR");
    expect(dateLocale("de")).toBe("de-DE");
    expect(dateLocale("es")).toBe("es-ES");
  });
});

describe("多语言词典完整性", () => {
  it("所有受支持语言都有词典；除源语言外都包含全部基础键且可核对", () => {
    expect(Array.isArray(LANGUAGES)).toBe(true);
    for (const lang of LANGUAGES) {
      const dict = DICTIONARIES_BY_LANGUAGE[lang];
      expect(dict, lang).toBeTruthy();
      if (EMPTY_DICTS.includes(lang)) continue;
      for (const key of BASE_KEYS) {
        const v = dict[key as TKey];
        expect(typeof v, `${lang} 缺少键：${key}`).toBe("string");
        expect(v?.trim().length, `${lang} 空译文：${key}`).toBeGreaterThan(0);
        expect(
          placeholders(v ?? ""),
          `${lang} 占位符不一致：${key}`,
        ).toEqual(placeholders(key));
      }
      // 可选复数变体键的占位符也必须与键一致
      for (const key of Object.keys(dict)) {
        if (!PLURAL_RE.test(key)) continue;
        const v = dict[key as TKey] ?? "";
        expect(placeholders(v), `${lang} 复数占位符不一致：${key}`).toEqual(
          placeholders(key),
        );
      }
      // 不允许出现词典之外的多余键（防止键名拼错产生死词条）
      for (const key of Object.keys(dict)) {
        expect(en[key as TKey], `${lang} 出现未知键：${key}`).toBeTruthy();
      }
    }
  });

  it("拉定语系译文不含中文字符（语言选项名除外），且无残留占位标记", () => {
    for (const lang of LATIN_LOCALES) {
      const dict = DICTIONARIES_BY_LANGUAGE[lang];
      for (const [key, value] of Object.entries(dict)) {
        if (LABEL_KEYS.has(key)) continue;
        expect(CJK.test(value ?? ""), `${lang} 仍含中文：${key} → ${value}`).toBe(false);
      }
    }
    for (const lang of LANGUAGES) {
      for (const [key, value] of Object.entries(DICTIONARIES_BY_LANGUAGE[lang])) {
        expect(value ?? "", `${lang} 残留占位标记：${key}`).not.toContain("{{__k");
      }
    }
  });

  it("含 <b> 加粗占位的文案在各语言中保留相同数量的标签", () => {
    const tagCount = (s: string) => (s.match(/<\/?b>/g) ?? []).length;
    for (const lang of LANGUAGES) {
      const dict = DICTIONARIES_BY_LANGUAGE[lang];
      for (const key of Object.keys(dict)) {
        const expected = tagCount(key);
        if (expected === 0) continue;
        expect(tagCount(dict[key as TKey] ?? ""), `${lang} 加粗标签数量不一致：${key}`).toBe(
          expected,
        );
      }
    }
  });

  it("语言选项与下拉文案齐全", () => {
    const keys: TKey[] = [
      "语言",
      "跟随系统",
      "简体中文",
      "English",
      "其他语言",
      "选择其他语言",
      "第 {{n}} 话",
      "操作失败，请稍后重试。",
    ];
    for (const k of keys) {
      expect(en[k], k).toBeTruthy();
    }
    expect(OTHER_LANGUAGES.map((o) => o.value)).toEqual([
      "zh-hant",
      "ja",
      "ko",
      "fr",
      "de",
      "es",
    ]);
  });
});
