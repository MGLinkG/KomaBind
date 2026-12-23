import i18next from "i18next";
import { useSyncExternalStore } from "react";
import { initReactI18next, useTranslation } from "react-i18next";
import { en } from "./en";

// ===== 界面语言：偏好（跟随系统 / 简体中文 / English）与中英翻译 =====
// 中文作为「源语言」：不需要单独维护中文字典，缺失英文键时由 i18next 回退为键本身（即中文原文），
// 并自动完成 {{变量}} 插值。英文词典 en.ts 的键因此在 TypeScript 中构成全部可用文案的契约：
// 键写错或漏翻会在编译期（t() 的类型检查）和单元测试中直接报错。

export type ResolvedLanguage = "zh" | "en";
export type LanguagePref = "system" | "zh" | "en";

const PREF_KEY = "komabind.language";
const PREFS: readonly LanguagePref[] = ["system", "zh", "en"];

/** 所有可选文案键（英文词典的键 = 中文源文案）。 */
export type TKey = keyof typeof en;
/** 文案插值参数（{{name}} 形式）。 */
export type TParams = Record<string, string | number>;

/** 从浏览器/系统语言列表解析语言：中文 → zh，其他（含英文与未知语言）→ en；空列表（Node 测试环境）→ zh。 */
export function detectSystemLanguage(langs?: readonly string[]): ResolvedLanguage {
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
    const l = String(raw).toLowerCase();
    if (l === "zh" || l.startsWith("zh-") || l.startsWith("zh_")) return "zh";
    if (l === "en" || l.startsWith("en-") || l.startsWith("en_")) return "en";
  }
  // 中文/英文之外的语言：英文界面比中文界面更通用
  return "en";
}

/** 偏好 → 实际语言。 */
export function resolveLanguage(
  pref: LanguagePref,
  langs?: readonly string[],
): ResolvedLanguage {
  if (pref === "zh" || pref === "en") return pref;
  return detectSystemLanguage(langs);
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

function applyHtmlLang(lang: ResolvedLanguage): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title =
    lang === "en"
      ? en["KomaBind · 漫画打包 CBZ"]
      : "KomaBind · 漫画打包 CBZ";
}

let pref: LanguagePref = readStoredPref();
let current: ResolvedLanguage = resolveLanguage(pref);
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

// 初始化 i18next：中文资源留空（缺失键回退为中文原文），英文资源为完整词典
void i18next.use(initReactI18next).init({
  resources: {
    zh: { translation: {} },
    en: { translation: en },
  },
  lng: current,
  fallbackLng: "zh",
  keySeparator: false,
  nsSeparator: false,
  interpolation: { escapeValue: false },
  returnNull: false,
  initAsync: false,
});
applyHtmlLang(current);

if (typeof window !== "undefined") {
  // 跟随系统模式下，系统/浏览器语言变化时实时切换
  window.addEventListener("languagechange", () => {
    if (pref !== "system") return;
    const next = resolveLanguage(pref);
    if (next === current) return;
    current = next;
    void i18next.changeLanguage(next);
    applyHtmlLang(next);
    emit();
  });
}

/** 当前实际生效语言（以 i18next 运行时状态为准，测试中切换语言也一致）。 */
export function getLanguage(): ResolvedLanguage {
  return i18next.language === "en" ? "en" : "zh";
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
  applyHtmlLang(lang);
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
  language: ResolvedLanguage;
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
