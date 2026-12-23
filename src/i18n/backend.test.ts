import { beforeEach, describe, expect, it } from "vitest";
import {
  BACKEND_MESSAGE_TEMPLATES,
  localizeDefaultName,
  translateBackendError,
} from "./backend";
import {
  DICTIONARIES_BY_LANGUAGE,
  LANGUAGES,
  setLanguagePref,
  translate,
  type Language,
} from "./index";

const CJK = /[\u4e00-\u9fff]/;
const NO_CJK_LANGS: readonly Language[] = [
  "en",
  "fr",
  "de",
  "es",
  "ko",
];
// 以原文方式载入 Rust 源码（构建期由 Vite 内联，无需 Node 文件 API）
const RUST_MODULES = import.meta.glob("../../src-tauri/src/*.rs", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** 从 Rust 源码中提取非测试代码里的中文字符串字面量（已反转义）。 */
function extractRustCjkLiterals(): { file: string; literal: string }[] {
  const out: { file: string; literal: string }[] = [];
  for (const [modPath, raw] of Object.entries(RUST_MODULES)) {
    const name = modPath.split("/").pop() ?? modPath;
    // 文件末尾的 #[cfg(test)] mod tests 仅含测试数据，不参与用户可见文案校验
    const testIdx = raw.indexOf("#[cfg(test)]");
    const code = (testIdx >= 0 ? raw.slice(0, testIdx) : raw)
      // 去行注释（本项目的提示均不跨行注释，足够用于扫描）
      .replace(/\/\/[^\n]*/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    const re = /"(?:[^"\\\n]|\\.)*"/g;
    for (const m of code.matchAll(re)) {
      let literal: string;
      try {
        literal = JSON.parse(m[0]) as string;
      } catch {
        literal = m[0].slice(1, -1);
      }
      if (CJK.test(literal)) out.push({ file: name, literal });
    }
  }
  return out;
}

/** 统一占位符：{} / {e} / {name} 等格式参数一律归一为 {} 再比较。 */
function normalizeTemplate(s: string): string {
  return s.replace(/\{[^}]*\}/g, "{}");
}

/** 用占位符样本构造一条中文消息。 */
function sampleMessage(template: string): string {
  return template.replace(/\{[^}]*\}/g, "X");
}

describe("Rust 后端中文提示覆盖", () => {
  const rustLiterals = extractRustCjkLiterals();
  const normalizedRules = new Set(
    BACKEND_MESSAGE_TEMPLATES.map((t) => normalizeTemplate(t)),
  );

  it("扫描到 Rust 源码中的中文提示（防止测试空跑）", () => {
    expect(rustLiterals.length).toBeGreaterThan(40);
  });

  it("每条 Rust 中文字符串都有对应的文案键规则", () => {
    const missing = rustLiterals.filter(
      ({ literal }) => !normalizedRules.has(normalizeTemplate(literal)),
    );
    expect(
      missing,
      "缺少映射（请到 src/i18n/backend.ts 补充规则）",
    ).toEqual([]);
  });

  it("每条规则在全部语言下均渲染为对应译文（不回退通用提示）", () => {
    const templates = BACKEND_MESSAGE_TEMPLATES.filter((t) => CJK.test(t));
    for (const lang of LANGUAGES) {
      setLanguagePref(lang);
      const generic = translate("操作失败，请稍后重试。");
      for (const template of templates) {
        const msg = sampleMessage(template);
        const translated = translateBackendError(msg);
        if (lang === "zh") {
          expect(translated, `中文应原样返回：${template}`).toBe(msg);
          continue;
        }
        expect(translated, `${lang} 未命中映射：${template}`).not.toBe(generic);
        expect(translated, `${lang} 残留占位符：${template}`).not.toContain("{{");
        expect(translated.trim().length, `${lang} 空译文：${template}`).toBeGreaterThan(0);
        if (NO_CJK_LANGS.includes(lang)) {
          expect(CJK.test(translated), `${lang} 译文仍含中文：${template} → ${translated}`).toBe(
            false,
          );
        }
      }
    }
  });
});

describe("后端错误转换", () => {
  beforeEach(() => {
    setLanguagePref("en");
  });

  it("中文界面原样返回后端提示", () => {
    setLanguagePref("zh");
    expect(translateBackendError("未授权的路径：/tmp/x")).toBe(
      "未授权的路径：/tmp/x",
    );
  });

  it("英文界面按模板替换占位符", () => {
    expect(translateBackendError("写入 001.jpg 失败：disk full")).toBe(
      "Failed to write 001.jpg: disk full",
    );
    expect(translateBackendError("未授权的路径：/secret")).toBe(
      "Unauthorized path: /secret",
    );
    expect(
      translateBackendError('文件名包含非法字符（/ \\ : * ? " < > |）'),
    ).toBe('Filename contains illegal characters (/ \\ : * ? " < > |)');
  });

  it("其他语言界面按该语言词典替换占位符", () => {
    for (const lang of LANGUAGES) {
      if (lang === "zh") continue;
      setLanguagePref(lang);
      const dict = DICTIONARIES_BY_LANGUAGE[lang];
      expect(
        translateBackendError("写入 001.jpg 失败：disk full"),
        lang,
      ).toBe(
        dict["写入 {{name}} 失败：{{err}}"]!
          .replace("{{name}}", "001.jpg")
          .replace("{{err}}", "disk full"),
      );
      expect(
        translateBackendError("裁剪区域过小（至少 16×16 像素）"),
        lang,
      ).toBe(
        dict["裁剪区域过小（至少 {{min}}×{{min}} 像素）"]!.split("{{min}}").join("16"),
      );
    }
  });

  it("未知中文提示输出当前语言的通用提示并告警", () => {
    const warns: unknown[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => warns.push(args);
    try {
      expect(translateBackendError("某个未登记的新错误")).toBe(
        "Operation failed. Please try again.",
      );
      setLanguagePref("ja");
      expect(translateBackendError("某个未登记的新错误")).toBe(
        translate("操作失败，请稍后重试。"),
      );
      expect(warns.length).toBe(2);
    } finally {
      console.warn = original;
    }
  });

  it("默认名按语言本地化，非默认名原样保留", () => {
    expect(localizeDefaultName("未命名")).toBe("Untitled");
    expect(localizeDefaultName("根目录散图")).toBe("Loose pages");
    expect(localizeDefaultName("海贼王")).toBe("海贼王");

    setLanguagePref("ja");
    expect(localizeDefaultName("未命名")).toBe(
      DICTIONARIES_BY_LANGUAGE.ja["未命名"],
    );
    expect(localizeDefaultName("根目录散图")).toBe(
      DICTIONARIES_BY_LANGUAGE.ja["根目录散图"],
    );
    expect(localizeDefaultName("海贼王")).toBe("海贼王");
  });
});
