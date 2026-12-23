import type { en } from "./en";

/** 所有可选文案键（英文词典的键 = 中文源文案）。 */
export type TKey = Extract<keyof typeof en, string>;
/** 复数变体键（英文等需要单复数的语言提供 `${键}_one` / `${键}_other`）。 */
export type PluralKey = Extract<TKey, `${string}_one` | `${string}_other`>;
/** 基础文案键（不含复数变体）。 */
export type BaseKey = Exclude<TKey, PluralKey>;
/** 文案插值参数（{{name}} 形式）。 */
export type TParams = Record<string, string | number>;
/** 实际生效的语言代码。 */
export type Language = "zh" | "zh-hant" | "ja" | "ko" | "fr" | "de" | "es" | "en";
/** 语言偏好：跟随系统或指定语言。 */
export type LanguagePref = "system" | Language;
/** 非中英的「其他语言」代码。 */
export type OtherLanguage = Exclude<Language, "zh" | "en">;
/**
 * 各语言词典的形状：必须补齐全部基础键；复数变体键按语言需要可选提供。
 * 缺键或多余键会在 `npm run typecheck` 与 i18n 测试中报错。
 */
export type Dict = Record<BaseKey, string> & Partial<Record<PluralKey, string>>;
