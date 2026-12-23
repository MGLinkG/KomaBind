import i18next from "i18next";
import { useSyncExternalStore } from "react";
import { initReactI18next, useTranslation } from "react-i18next";
import { en } from "./en";
import { zhHant } from "./locales/zh-hant";
import { ja } from "./locales/ja";
import { ko } from "./locales/ko";
import { fr } from "./locales/fr";
import { de } from "./locales/de";
import { es } from "./locales/es";
import type {
  Language,
  LanguagePref,
  OtherLanguage,
  TKey,
  TParams,
} from "./dict";

export type {
  Dict,
  Language,
  LanguagePref,
  OtherLanguage,
  TKey,
  TParams,
} from "./dict";

// ===== 界面语言：偏好（跟随系统 / 简体中文 / English / 其他语言）与多语言翻译 =====
// 中文作为「源语言」：不需要单独维护中文字典，缺失译文时由 i18next 回退为键本身（即中文原文），
// 并自动完成 {{变量}} 插值。英文词典 en.ts 的键构成全部可用文案的契约，其余语言词典
// （locales/*.ts）按 Dict 类型补齐全部基础键：漏翻或键名写错会在编译期与单元测试中直接报错。

export type ResolvedLanguage = Language;

const PREF_KEY = "komabind.language";

/** 全部语言（含源语言中文）按界面顺序排列。 */
export const LANGUAGES: readonly Language[] = [
  "zh",
  "zh-hant",
  "en",
  "ja",
  "ko",
  "fr",
  "de",
  "es",
];
const PREFS: readonly LanguagePref[] = ["system", ...LANGUAGES];

/** 下拉菜单里的「其他语言」：按各语言的本族语名称显示（不随界面语言变化）。 */
export const OTHER_LANGUAGES: readonly { value: OtherLanguage; label: string }[] = [
  { value: "zh-hant", label: "繁體中文" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
  { value: "fr", label: "Français" },
  { value: "de", label: "Deutsch" },
  { value: "es", label: "Español" },
];

/** `<html lang>` 的标准代码。 */
const HTML_LANG: Record<Language, string> = {
  zh: "zh-CN",
  "zh-hant": "zh-Hant",
  en: "en",
  ja: "ja",
  ko: "ko",
  fr: "fr",
  de: "de",
  es: "es",
};

/** 日期等区域格式使用的 BCP 47 区域代码。 */
const DATE_LOCALE: Record<Language, string> = {
  zh: "zh-CN",
  "zh-hant": "zh-TW",
  en: "en-US",
  ja: "ja-JP",
  ko: "ko-KR",
  fr: "fr-FR",
  de: "de-DE",
  es: "es-ES",
};

/** 各语言的词典（中文留空，缺失键回退中文原文）。 */
const DICTIONARIES: Record<Language, Partial<Record<TKey, string>>> = {
  zh: {},
  "zh-hant": zhHant,
  en,
  ja,
  ko,
  fr,
  de,
  es,
};

const TITLE_KEY: TKey = "KomaBind · 漫画打包 CBZ";

/** 将单个语言标签匹配到已支持的语言；未支持返回 null。 */
function matchLanguage(raw: string): Language | null {
  const l = raw.trim().toLowerCase().replace(/_/g, "-");
  if (!l) return null;
  const primary = l.split("-")[0];
  switch (primary) {
    case "zh":
      // 明确为简体（zh、zh-CN、zh-SG、zh-MY、zh-Hans*）→ 简体中文；其余中文（zh-TW/HK/MO、zh-Hant*）→ 繁體中文
      if (
        l === "zh" ||
        l.includes("hans") ||
        l === "zh-cn" ||
        l === "zh-sg" ||
        l === "zh-my"
      ) {
        return "zh";
      }
      return "zh-hant";
    case "ja":
      return "ja";
    case "ko":
      return "ko";
    case "fr":
      return "fr";
    case "de":
      return "de";
    case "es":
      return "es";
    case "en":
      return "en";
    default:
      return null;
  }
}

/**
 * 从系统/浏览器语言列表解析语言：按列表顺序取第一个受支持的语言；
 * 均为未支持语言时回退英文；空列表（Node 测试环境）回退中文。
 */
export function detectSystemLanguage(langs?: readonly string[]): Language {
  const list =
    langs ??
    (typeof navigator !== "undefined"
      ? navigator.languages && navigator.languages.length > 0
        ? Array.from(navigator.languages)
        : navigator.language
          ? [navigator.language]
          : []
      : []);
  if (list.length === 0) return "zh";
  for (const raw of list) {
    const hit = matchLanguage(String(raw));
    if (hit) return hit;
  }
  return "en";
}

/** 偏好 → 实际语言。 */
export function resolveLanguage(
  pref: LanguagePref,
  langs?: readonly string[],
): Language {
  if (pref === "system") return detectSystemLanguage(langs);
  return pref;
}

function isLanguage(v: unknown): v is Language {
  return typeof v === "string" && (LANGUAGES as readonly string[]).includes(v);
}

function isPref(v: unknown): v is LanguagePref {
  return typeof v === "string" && (PREFS as readonly string[]).includes(v);
}

/** 读取已保存的语言偏好（不可用时回退「跟随系统」）。 */
export function readStoredPref(): LanguagePref {
  if (typeof window === "undefined") return "system";
  try {
    const v = window.localStorage.getItem(PREF_KEY);
    return isPref(v) ? v : "system";
  } catch {
    return "system";
  }
}

function savePref(pref: LanguagePref): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREF_KEY, pref);
  } catch {
    // 存储不可用（隐私模式 / 配额满）时忽略，仅当前会话生效
  }
}

function applyDocumentLanguage(lang: Language): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = HTML_LANG[lang];
  document.title = DICTIONARIES[lang][TITLE_KEY] ?? TITLE_KEY;
}

let pref: LanguagePref = readStoredPref();
let current: Language = resolveLanguage(pref);
const listeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function getPref(): LanguagePref {
  return pref;
}

// 初始化 i18next：中文资源留空（缺失键回退为中文原文），其余语言为完整词典
void i18next.use(initReactI18next).init({
  resources: {
    zh: { translation: {} },
    "zh-Hant": { translation: zhHant },
    en: { translation: en },
    ja: { translation: ja },
    ko: { translation: ko },
    fr: { translation: fr },
    de: { translation: de },
    es: { translation: es },
  },
  lng: current,
  fallbackLng: "zh",
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
});
applyDocumentLanguage(current);

if (typeof window !== "undefined") {
  // 跟随系统模式下，系统/浏览器语言变化时实时切换
  window.addEventListener("languagechange", () => {
    if (pref !== "system") return;
    const next = resolveLanguage(pref);
    if (next === current) return;
    current = next;
    void i18next.changeLanguage(next);
    applyDocumentLanguage(next);
    emit();
  });
}

/** 当前实际生效语言（以 i18next 运行时状态为准，测试中切换语言也一致）。 */
export function getLanguage(): Language {
  const lng = String(i18next.language ?? "")
    .trim()
    .toLowerCase();
  return isLanguage(lng) ? lng : "zh";
}

/** 当前语言对应的日期区域代码（如 zh-CN / ja-JP / fr-FR）。 */
export function dateLocale(lang: Language = getLanguage()): string {
  return DATE_LOCALE[lang] ?? "en-US";
}

/** 设置语言偏好并立即生效（无需重启）。 */
export function setLanguagePref(next: LanguagePref): void {
  if (!isPref(next)) return;
  pref = next;
  savePref(next);
  const lang = resolveLanguage(next);
  if (lang !== current) {
    current = lang;
    void i18next.changeLanguage(lang);
  }
  applyDocumentLanguage(lang);
  emit();
}

/** 不依赖 React 的翻译函数（供纯函数 / 工具模块使用；语言在调用时读取）。 */
export function translate(key: TKey, params?: TParams): string {
  return (i18next.t as unknown as (k: string, p?: TParams) => string)(key, params);
}

/** 组件内翻译 Hook：语言切换时自动重渲染，返回的 t 为稳定引用（可安全用于 useCallback）。 */
export function useT(): (key: TKey, params?: TParams) => string {
  // 订阅语言变化触发重渲染；翻译本身由稳定的 translate 完成
  useTranslation();
  return translate;
}

/** 语言偏好 Hook（设置页使用）：返回当前偏好、实际语言与切换方法。 */
export function useLanguage(): {
  pref: LanguagePref;
  language: Language;
  setPref: (next: LanguagePref) => void;
} {
  const prefState = useSyncExternalStore(subscribe, getPref, () => "system" as LanguagePref);
  useTranslation();
  return {
    pref: prefState,
    language: getLanguage(),
    setPref: setLanguagePref,
  };
}

/** 各语言词典（只读，供测试校验用）。 */
export const DICTIONARIES_BY_LANGUAGE: Readonly<
  Record<Language, Partial<Record<TKey, string>>>
> = DICTIONARIES;
