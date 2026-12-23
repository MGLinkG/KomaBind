import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Trans } from "react-i18next";
import {
  DICTIONARIES_BY_LANGUAGE,
  LANGUAGES,
  setLanguagePref,
} from "./index";

describe("Trans 富文本插值（<b> 加粗数字）", () => {
  it("中文回退键自身并正确渲染加粗与数字", () => {
    setLanguagePref("zh");
    const html = renderToStaticMarkup(
      <Trans
        i18nKey="共 <b>{{books}}</b> 本 · <b>{{pages}}</b> 页"
        values={{ books: 2, pages: 15 }}
        components={{ b: <b /> }}
      />,
    );
    expect(html).toBe("共 <b>2</b> 本 · <b>15</b> 页");
  });

  it("英文渲染对应译文", () => {
    setLanguagePref("en");
    const html = renderToStaticMarkup(
      <Trans
        i18nKey="共 <b>{{books}}</b> 本 · <b>{{pages}}</b> 页"
        values={{ books: 2, pages: 15 }}
        components={{ b: <b /> }}
      />,
    );
    expect(html).toBe("<b>2</b> books · <b>15</b> pages");
  });

  it("更新提示条文案", () => {
    setLanguagePref("en");
    const html = renderToStaticMarkup(
      <Trans
        i18nKey="发现新版本 <b>v{{version}}</b>，可在应用内直接更新"
        values={{ version: "0.2.0" }}
        components={{ b: <b /> }}
      />,
    );
    expect(html).toBe(
      "New version <b>v0.2.0</b> is available — update directly in the app",
    );
  });

  it("选择计数按 count 选择单复数并保留加粗", () => {
    setLanguagePref("en");
    const one = renderToStaticMarkup(
      <Trans
        i18nKey="已选 <b>{{count}}</b> 页"
        count={1}
        components={{ b: <b /> }}
      />,
    );
    expect(one).toBe("<b>1</b> page selected");
    const many = renderToStaticMarkup(
      <Trans
        i18nKey="已选 <b>{{count}}</b> 页"
        count={3}
        components={{ b: <b /> }}
      />,
    );
    expect(many).toBe("<b>3</b> pages selected");

    setLanguagePref("zh");
    const zhMany = renderToStaticMarkup(
      <Trans
        i18nKey="已选 <b>{{count}}</b> 页"
        count={3}
        components={{ b: <b /> }}
      />,
    );
    expect(zhMany).toBe("已选 <b>3</b> 页");
  });

  it("打包信息抽屉汇总与未分组后缀", () => {
    setLanguagePref("en");
    const summary = renderToStaticMarkup(
      <Trans
        i18nKey="已分 <b>{{chapters}}</b> 话 · 已分话 <b>{{assigned}}</b> 页"
        values={{ chapters: 2, assigned: 8 }}
        components={{ b: <b /> }}
      />,
    );
    expect(summary).toBe(
      "<b>2</b> chapters · <b>8</b> pages assigned",
    );
    const suffix = renderToStaticMarkup(
      <Trans
        i18nKey=" · 未分组 <b>{{n}}</b> 页"
        values={{ n: 4 }}
        components={{ b: <b /> }}
      />,
    );
    expect(suffix).toBe(" · <b>4</b> unassigned pages");

    setLanguagePref("zh");
    expect(
      renderToStaticMarkup(
        <Trans
          i18nKey="已分 <b>{{chapters}}</b> 话 · 已分话 <b>{{assigned}}</b> 页"
          values={{ chapters: 2, assigned: 8 }}
          components={{ b: <b /> }}
        />,
      ),
    ).toBe("已分 <b>2</b> 话 · 已分话 <b>8</b> 页");
  });

  it("全部语言词典的富文本与加粗标签均可渲染", () => {
    const key = "共 <b>{{books}}</b> 本 · <b>{{pages}}</b> 页";
    for (const lang of LANGUAGES) {
      setLanguagePref(lang);
      const html = renderToStaticMarkup(
        <Trans
          i18nKey={key}
          values={{ books: 2, pages: 15 }}
          components={{ b: <b /> }}
        />,
      );
      const expected =
        lang === "zh"
          ? "共 <b>2</b> 本 · <b>15</b> 页"
          : DICTIONARIES_BY_LANGUAGE[lang][key]!
              .replace("{{books}}", "2")
              .replace("{{pages}}", "15");
      expect(html, lang).toBe(expected);
    }
  });

  it("法语等语言的富文本计数单复数", () => {
    const key = "已选 <b>{{count}}</b> 页";
    for (const lang of ["fr", "de", "es"] as const) {
      setLanguagePref(lang);
      const dict = DICTIONARIES_BY_LANGUAGE[lang];
      const one = renderToStaticMarkup(
        <Trans i18nKey={key} count={1} components={{ b: <b /> }} />,
      );
      expect(one, lang).toBe(
        dict["已选 <b>{{count}}</b> 页_one"]!.replace("{{count}}", "1"),
      );
      const many = renderToStaticMarkup(
        <Trans i18nKey={key} count={3} components={{ b: <b /> }} />,
      );
      expect(many, lang).toBe(
        dict["已选 <b>{{count}}</b> 页_other"]!.replace("{{count}}", "3"),
      );
    }
  });
});
