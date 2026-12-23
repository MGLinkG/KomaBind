/** 前端文件名工具：自然排序、非法字符清洗（与 Rust 端 packer::sanitize_filename 规则保持一致）。 */
import { translate as tr } from "@/i18n";

/** 自然排序（2 在 10 前）。 */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/** Windows 保留设备名（CON / PRN / AUX / NUL / COM1-9 / LPT1-9，含扩展名形式）。 */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** 清洗书名成跨平台合法文件名：非法字符/控制字符替换为 `_`，去尾部点与空格，保留名加前缀。 */
export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[/\\:*?"<>|]/g, "_")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, "_")
    .trim()
    .replace(/[ .]+$/g, "");
  if (!cleaned) return tr("未命名");
  return WINDOWS_RESERVED.test(cleaned) ? `_${cleaned}` : cleaned;
}

/** 取路径最后一段（兼容 / 与 \ 分隔符）。 */
export function basename(p: string): string {
  const cleaned = p.replace(/[\\/]+$/, "");
  const i = Math.max(cleaned.lastIndexOf("/"), cleaned.lastIndexOf("\\"));
  return i >= 0 ? cleaned.slice(i + 1) : cleaned;
}

/** 取文件名主干（去掉扩展名）。 */
export function fileStem(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** 确保保存路径以 `.cbz` 结尾（用户删掉扩展名时自动补上，与后端输出校验保持一致）。 */
export function ensureCbzExtension(path: string): string {
  return /\.cbz$/i.test(path) ? path : `${path}.cbz`;
}

/** 拆分文件名为主干 + 扩展名（含点），重命名时只编辑主干以保留扩展名。 */
export function splitFilename(filename: string): { stem: string; ext: string } {
  const dot = filename.lastIndexOf(".");
  if (dot > 0) return { stem: filename.slice(0, dot), ext: filename.slice(dot) };
  return { stem: filename, ext: "" };
}
