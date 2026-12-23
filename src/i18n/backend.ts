import { getLanguage, translate } from "./index";

// Rust 后端返回给界面的中文提示 → 英文映射。
// 后端错误目前是带参数的格式化字符串（Result<T, String>）。这里按「中文模板 + 占位符」逐一映射：
// - 仅英文界面生效；中文界面直接使用原文。
// - 新增/修改 Rust 用户可见文案时，backend.test.ts 会扫描 Rust 源码并校验每条模板都有英文映射，
//   漏加规则会导致单元测试失败，而不是让英文界面出现中文报错。

const CJK = /[\u4e00-\u9fff]/;

/** 把含 `{}` / `{e}` / `{name}` 占位符的中文模板编译为匹配实际运行消息的正则（占位符为捕获组）。 */
function compileTemplate(template: string): RegExp {
  const source = template
    .split(/\{[^}]*\}/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("(.+)");
  return new RegExp(`^${source}$`, "s");
}

type Renderer = (...args: string[]) => string;

/** [中文模板（与 Rust 源字符串一致）, 英文渲染函数（参数对应模板里的占位符顺序）] */
const RULES: [string, Renderer][] = [
  // ---------- 数据默认名 / 原生对话框标签（非错误，但可能作为错误或标题露出） ----------
  ["未命名", () => "Untitled"],
  ["根目录散图", () => "Loose pages"],
  ["漫画图片", () => "Comic images"],
  ["CBZ 漫画包", () => "CBZ archive"],
  ["保存 CBZ", () => "Save CBZ"],

  // ---------- access.rs ----------
  ["无法解析路径 {}：{e}", (p, e) => `Failed to resolve path ${p}: ${e}`],
  ["未授权的路径：{}", (p) => `Unauthorized path: ${p}`],

  // ---------- crop.rs ----------
  ["裁剪区域参数无效", () => "Invalid crop region"],
  ["裁剪区域必须位于图片范围内", () => "Crop region must be within the image bounds"],
  ["裁剪区域不能超出图片边界", () => "Crop region cannot extend beyond image bounds"],
  ["图片尺寸无效", () => "Invalid image dimensions"],
  [
    "裁剪区域过小（至少 {MIN_CROP_PX}×{MIN_CROP_PX} 像素）",
    (min) => `Crop region is too small (minimum ${min}×${min} pixels)`,
  ],
  ["打开图片失败：{e}", (e) => `Failed to open image: ${e}`],
  ["识别图片格式失败：{e}", (e) => `Failed to detect image format: ${e}`],
  ["读取图片信息失败：{e}", (e) => `Failed to read image metadata: ${e}`],
  ["解码图片失败：{e}", (e) => `Failed to decode image: ${e}`],
  ["编码 JPEG 失败：{e}", (e) => `Failed to encode JPEG: ${e}`],
  ["编码 PNG 失败：{e}", (e) => `Failed to encode PNG: ${e}`],
  ["编码 WebP 失败：{e}", (e) => `Failed to encode WebP: ${e}`],
  ["编码 BMP 失败：{e}", (e) => `Failed to encode BMP: ${e}`],
  ["该图片格式暂不支持裁剪：{other}", (fmt) => `Cropping is not supported for this image format: ${fmt}`],
  ["GIF 动图暂不支持裁剪", () => "Cropping is not supported for animated GIF images"],

  // ---------- lib.rs ----------
  ["无法解析所选目录：{e}", (e) => `Failed to resolve the selected folder: ${e}`],
  ["无法解析所选图片：{e}", (e) => `Failed to resolve the selected image: ${e}`],
  ["无法解析保存路径：{e}", (e) => `Failed to resolve the save path: ${e}`],
  ["授权读取所选目录失败：{e}", (e) => `Failed to grant read access to the selected folder: ${e}`],
  ["授权读取所选图片失败：{e}", (e) => `Failed to grant read access to the selected image: ${e}`],
  [
    "授权读取重命名后的图片失败：{e}",
    (e) => `Failed to grant read access to the renamed image: ${e}`,
  ],
  ["输出文件必须以 .cbz 结尾：{}", (p) => `Output file must end with .cbz: ${p}`],
  ["缩略图任务执行失败：{e}", (e) => `Thumbnail task failed: ${e}`],
  ["读取缓存统计失败：{e}", (e) => `Failed to read cache statistics: ${e}`],
  ["清理缓存任务执行失败：{e}", (e) => `Failed to clear thumbnail cache: ${e}`],
  ["登记拖入路径失败：{e}", (e) => `Failed to register dropped path: ${e}`],
  ["授权缩略图缓存目录失败：{e}", (e) => `Failed to authorize thumbnail cache folder: ${e}`],

  // ---------- packer.rs ----------
  ["写入 ComicInfo.xml 失败：{e}", (e) => `Failed to write ComicInfo.xml: ${e}`],
  ["写入 {name} 失败：{e}", (name, e) => `Failed to write ${name}: ${e}`],
  ["裁剪 {name} 失败：{e}", (name, e) => `Failed to crop ${name}: ${e}`],
  ["打开图片失败 {}：{e}", (p, e) => `Failed to open image ${p}: ${e}`],
  ["复制图片失败：{e}", (e) => `Failed to copy image data: ${e}`],
  ["完成 ZIP 失败：{e}", (e) => `Failed to finalize ZIP: ${e}`],
  ["「{}」没有图片，无法打包", (name) => `"${name}" has no images to pack`],
  ["创建输出目录失败 {}：{e}", (p, e) => `Failed to create output folder ${p}: ${e}`],
  ["创建临时输出文件失败 {}：{e}", (p, e) => `Failed to create temporary output file ${p}: ${e}`],
  ["保存输出文件失败 {}：{e}", (p, e) => `Failed to save output file ${p}: ${e}`],
  ["创建输出目录失败：{e}", (e) => `Failed to create output folder: ${e}`],

  // ---------- scanner.rs ----------
  ["不是目录：{}", (p) => `Not a folder: ${p}`],
  ["未选择任何图片或文件夹", () => "No images or folders selected"],
  ["所选内容里没有可打包的图片", () => "No packable images were found in the selection"],
  ["不支持的排序方式：{key}", (key) => `Unsupported sort method: ${key}`],
  ["文件不存在：{}", (p) => `File not found: ${p}`],
  ["文件名不能为空", () => "Filename cannot be empty"],
  ["文件名不合法", () => "Invalid filename"],
  ["文件名包含非法字符（/ \\ : * ? \" < > |）", () => 'Filename contains illegal characters (/ \\ : * ? " < > |)'],
  ["文件名不能以空格或点结尾", () => "Filename cannot end with a space or a dot"],
  [
    "文件名是系统保留名（如 CON、NUL），请更换：{new_filename}",
    (name) => `Filename is a reserved system name (e.g. CON, NUL); please choose another: ${name}`,
  ],
  ["无法获取文件所在目录", () => "Unable to determine the file's parent folder"],
  ["同名文件已存在：{new_filename}", (name) => `A file with the same name already exists: ${name}`],
  ["重命名失败：{e}", (e) => `Rename failed: ${e}`],
  ["没有可打包的图片", () => "No images to pack"],

  // ---------- thumbnails.rs ----------
  ["获取应用缓存目录失败：{e}", (e) => `Failed to get the app cache directory: ${e}`],
  ["创建缓存目录失败：{e}", (e) => `Failed to create cache directory: ${e}`],
  ["读取图片信息失败：{e}", (e) => `Failed to read image metadata: ${e}`],
  ["创建临时缩略图失败：{e}", (e) => `Failed to create temporary thumbnail file: ${e}`],
  ["编码缩略图失败：{e}", (e) => `Failed to encode thumbnail: ${e}`],
  ["写入缩略图失败：{e}", (e) => `Failed to write thumbnail: ${e}`],
  ["保存缩略图失败：{e}", (e) => `Failed to save thumbnail: ${e}`],
  ["读取缓存目录失败：{e}", (e) => `Failed to read cache directory: ${e}`],
  ["删除缓存文件失败：{e}", (e) => `Failed to delete cache file: ${e}`],
];

/** 供单元测试校验 Rust 源码中的中文提示均有映射（只读）。 */
export const BACKEND_MESSAGE_TEMPLATES: readonly string[] = RULES.map(
  ([zh]) => zh,
);

const COMPILED: [RegExp, Renderer][] = RULES.map(([zh, render]) => [
  compileTemplate(zh),
  render,
]);

/**
 * 把后端返回的错误/提示转换为当前界面语言的文本：
 * 中文界面原样返回；英文界面按模板映射，映射不到时给出通用英文提示（不暴露中文）。
 */
export function translateBackendError(err: unknown): string {
  const raw =
    typeof err === "string" ? err : err instanceof Error ? err.message : String(err ?? "");
  if (getLanguage() !== "en" || !CJK.test(raw)) return raw;
  for (const [re, render] of COMPILED) {
    const m = raw.match(re);
    if (m) return render(...m.slice(1));
  }
  console.warn(`[i18n] untranslated backend message: ${raw}`);
  return "Operation failed. Please try again.";
}

/** 翻译后端生成的默认数据名（如未命名 / 根目录散图）；其他名称原样返回。 */
export function localizeDefaultName(name: string): string {
  if (name === "未命名") return translate("未命名");
  if (name === "根目录散图") return translate("根目录散图");
  return name;
}
