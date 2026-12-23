import { getLanguage, translate } from "./index";
import type { TKey, TParams } from "./dict";

// Rust 后端返回给界面的中文提示 → 当前语言。
// 后端错误是带参数的格式化字符串（Result<T, String>，占位符为 {} / {e} / {name} 等）。
// 每条规则记录 [中文模板, 对应文案键]：
// - 中文界面直接使用后端原文，不做转换；
// - 其他语言界面先用中文模板匹配并取出参数，再用 `translate(key, params)` 渲染对应语言的译文；
// - 新增/修改 Rust 用户可见文案时，backend.test.ts 会扫描 Rust 源码并校验每条模板都有规则，
//   漏加规则会导致单元测试失败，而不是让其他语言界面出现中文报错。

const CJK = /[\u4e00-\u9fff]/;
const FALLBACK_KEY: TKey = "操作失败，请稍后重试。";

/** 把含 `{}` / `{e}` / `{name}` 占位符的中文模板编译为匹配实际运行消息的正则（占位符为捕获组）。 */
function compileTemplate(template: string): RegExp {
  const source = template
    .split(/\{[^}]*\}/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("(.+)");
  return new RegExp(`^${source}$`, "s");
}

/** 文案键里的 {{name}} 占位符（按出现顺序对应中文模板里的各个 {} 捕获组）。 */
function keyParams(key: string): string[] {
  return [...key.matchAll(/\{\{([^}]*)\}\}/g)].map((m) => m[1]);
}

/** [中文模板（与 Rust 源字符串一致）, 文案键（占位符与模板参数一一对应）] */
const RULES: [string, TKey][] = [
  // ---------- 数据默认名 / 原生对话框标签（非错误，但可能作为错误或标题露出） ----------
  ["未命名", "未命名"],
  ["根目录散图", "根目录散图"],
  ["漫画图片", "漫画图片"],
  ["CBZ 漫画包", "CBZ 漫画包"],
  ["保存 CBZ", "保存 CBZ"],

  // ---------- access.rs ----------
  ["无法解析路径 {}：{e}", "无法解析路径 {{path}}：{{err}}"],
  ["未授权的路径：{}", "未授权的路径：{{path}}"],

  // ---------- crop.rs ----------
  ["裁剪区域参数无效", "裁剪区域参数无效"],
  ["裁剪区域必须位于图片范围内", "裁剪区域必须位于图片范围内"],
  ["裁剪区域不能超出图片边界", "裁剪区域不能超出图片边界"],
  ["图片尺寸无效", "图片尺寸无效"],
  [
    "裁剪区域过小（至少 {MIN_CROP_PX}×{MIN_CROP_PX} 像素）",
    "裁剪区域过小（至少 {{min}}×{{min}} 像素）",
  ],
  ["打开图片失败：{e}", "打开图片失败：{{err}}"],
  ["识别图片格式失败：{e}", "识别图片格式失败：{{err}}"],
  ["读取图片信息失败：{e}", "读取图片信息失败：{{err}}"],
  ["解码图片失败：{e}", "解码图片失败：{{err}}"],
  ["编码 JPEG 失败：{e}", "编码 JPEG 失败：{{err}}"],
  ["编码 PNG 失败：{e}", "编码 PNG 失败：{{err}}"],
  ["编码 WebP 失败：{e}", "编码 WebP 失败：{{err}}"],
  ["编码 BMP 失败：{e}", "编码 BMP 失败：{{err}}"],
  ["该图片格式暂不支持裁剪：{other}", "该图片格式暂不支持裁剪：{{fmt}}"],
  ["GIF 动图暂不支持裁剪", "GIF 动图暂不支持裁剪"],

  // ---------- lib.rs ----------
  ["无法解析所选目录：{e}", "无法解析所选目录：{{err}}"],
  ["无法解析所选图片：{e}", "无法解析所选图片：{{err}}"],
  ["无法解析保存路径：{e}", "无法解析保存路径：{{err}}"],
  ["授权读取所选目录失败：{e}", "授权读取所选目录失败：{{err}}"],
  ["授权读取所选图片失败：{e}", "授权读取所选图片失败：{{err}}"],
  [
    "授权读取重命名后的图片失败：{e}",
    "授权读取重命名后的图片失败：{{err}}",
  ],
  ["输出文件必须以 .cbz 结尾：{}", "输出文件必须以 .cbz 结尾：{{path}}"],
  ["缩略图任务执行失败：{e}", "缩略图任务执行失败：{{err}}"],
  ["读取缓存统计失败：{e}", "读取缓存统计失败：{{err}}"],
  ["清理缓存任务执行失败：{e}", "清理缓存任务执行失败：{{err}}"],
  ["登记拖入路径失败：{e}", "登记拖入路径失败：{{err}}"],
  ["授权缩略图缓存目录失败：{e}", "授权缩略图缓存目录失败：{{err}}"],

  // ---------- packer.rs ----------
  ["写入 ComicInfo.xml 失败：{e}", "写入 ComicInfo.xml 失败：{{err}}"],
  ["写入 {name} 失败：{e}", "写入 {{name}} 失败：{{err}}"],
  ["裁剪 {name} 失败：{e}", "裁剪 {{name}} 失败：{{err}}"],
  ["打开图片失败 {}：{e}", "打开图片失败 {{path}}：{{err}}"],
  ["复制图片失败：{e}", "复制图片失败：{{err}}"],
  ["完成 ZIP 失败：{e}", "完成 ZIP 失败：{{err}}"],
  ["「{}」没有图片，无法打包", "「{{name}}」没有图片，无法打包"],
  ["创建输出目录失败 {}：{e}", "创建输出目录失败 {{path}}：{{err}}"],
  [
    "创建临时输出文件失败 {}：{e}",
    "创建临时输出文件失败 {{path}}：{{err}}",
  ],
  ["保存输出文件失败 {}：{e}", "保存输出文件失败 {{path}}：{{err}}"],
  ["创建输出目录失败：{e}", "创建输出目录失败：{{err}}"],

  // ---------- scanner.rs ----------
  ["不是目录：{}", "不是目录：{{path}}"],
  ["未选择任何图片或文件夹", "未选择任何图片或文件夹"],
  ["所选内容里没有可打包的图片", "所选内容里没有可打包的图片"],
  ["不支持的排序方式：{key}", "不支持的排序方式：{{key}}"],
  ["文件不存在：{}", "文件不存在：{{path}}"],
  ["文件名不能为空", "文件名不能为空"],
  ["文件名不合法", "文件名不合法"],
  [
    '文件名包含非法字符（/ \\ : * ? " < > |）',
    '文件名包含非法字符（/ \\ : * ? " < > |）',
  ],
  ["文件名不能以空格或点结尾", "文件名不能以空格或点结尾"],
  [
    "文件名是系统保留名（如 CON、NUL），请更换：{new_filename}",
    "文件名是系统保留名（如 CON、NUL），请更换：{{name}}",
  ],
  ["无法获取文件所在目录", "无法获取文件所在目录"],
  ["同名文件已存在：{new_filename}", "同名文件已存在：{{name}}"],
  ["重命名失败：{e}", "重命名失败：{{err}}"],
  ["没有可打包的图片", "没有可打包的图片"],

  // ---------- thumbnails.rs ----------
  ["获取应用缓存目录失败：{e}", "获取应用缓存目录失败：{{err}}"],
  ["创建缓存目录失败：{e}", "创建缓存目录失败：{{err}}"],
  ["创建临时缩略图失败：{e}", "创建临时缩略图失败：{{err}}"],
  ["编码缩略图失败：{e}", "编码缩略图失败：{{err}}"],
  ["写入缩略图失败：{e}", "写入缩略图失败：{{err}}"],
  ["保存缩略图失败：{e}", "保存缩略图失败：{{err}}"],
  ["读取缓存目录失败：{e}", "读取缓存目录失败：{{err}}"],
  ["删除缓存文件失败：{e}", "删除缓存文件失败：{{err}}"],
];

/** 供单元测试校验 Rust 源码中的中文提示均有映射（只读）。 */
export const BACKEND_MESSAGE_TEMPLATES: readonly string[] = RULES.map(
  ([zh]) => zh,
);

const COMPILED: [RegExp, TKey, string[]][] = RULES.map(([zh, key]) => [
  compileTemplate(zh),
  key,
  keyParams(key),
]);

/**
 * 把后端返回的错误/提示转换为当前界面语言的文本：
 * 中文界面原样返回；其他语言按模板匹配并渲染对应译文，映射不到时给出通用提示（不暴露中文）。
 */
export function translateBackendError(err: unknown): string {
  const raw =
    typeof err === "string" ? err : err instanceof Error ? err.message : String(err ?? "");
  if (getLanguage() === "zh" || !CJK.test(raw)) return raw;
  for (const [re, key, params] of COMPILED) {
    const m = raw.match(re);
    if (!m) continue;
    const values: TParams = {};
    params.forEach((name, i) => {
      values[name] = m[i + 1] ?? "";
    });
    return translate(key, values);
  }
  console.warn(`[i18n] untranslated backend message: ${raw}`);
  return translate(FALLBACK_KEY);
}

/** 翻译后端生成的默认数据名（如未命名 / 根目录散图）；其他名称原样返回。 */
export function localizeDefaultName(name: string): string {
  if (name === "未命名") return translate("未命名");
  if (name === "根目录散图") return translate("根目录散图");
  return name;
}
