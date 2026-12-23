import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { ComicTask, PackOptions, PackResult, PageImage } from "@/types";

const IMAGE_FILTERS = [
  {
    name: "漫画图片",
    extensions: ["jpg", "jpeg", "png", "webp", "gif", "bmp"],
  },
];

// ---------- Rust commands ----------

export function scanDirectory(path: string): Promise<ComicTask[]> {
  return invoke<ComicTask[]>("scan_directory", { path });
}

/** 向当前任务追加图片：把所选图片/文件夹收集为页面列表（自然排序，不做去重）。 */
export function collectPages(paths: string[]): Promise<PageImage[]> {
  return invoke<PageImage[]>("collect_pages", { paths });
}

/** 创建任务：使用预先扫描好的页面与用户确认的任务名。 */
export function createTask(
  title: string,
  pages: PageImage[],
  sourceDir: string | null,
): Promise<ComicTask> {
  return invoke<ComicTask>("create_task", { title, pages, sourceDir });
}

/** 拖拽路径分类结果：区分文件夹与可识别的图片文件。 */
export interface DropPaths {
  dirs: string[];
  images: string[];
}

/** 拖拽路径分类：文件夹走「扫描文件夹」，图片走「创建任务」。 */
export function classifyDropPaths(paths: string[]): Promise<DropPaths> {
  return invoke<DropPaths>("classify_drop_paths", { paths });
}

/** 重命名单页图片文件（仅改文件名主体，保留扩展名），同步重命名磁盘文件。 */
export function renamePage(path: string, newStem: string): Promise<PageImage> {
  return invoke<PageImage>("rename_page", { path, newStem });
}

/** 按字段排序页面（filename / modified / created / size），返回新顺序；仅排序，不改文件。 */
export function sortPages(
  pages: PageImage[],
  key: "filename" | "modified" | "created" | "size",
  descending: boolean,
): Promise<PageImage[]> {
  return invoke<PageImage[]>("sort_pages", { pages, key, descending });
}

export function packCbz(
  task: ComicTask,
  options: PackOptions,
  outputPath: string,
): Promise<PackResult> {
  return invoke<PackResult>("pack_cbz", { task, options, outputPath });
}

export function packBatch(
  tasks: ComicTask[],
  options: PackOptions,
  outputDir: string,
): Promise<PackResult[]> {
  return invoke<PackResult[]>("pack_batch", { tasks, options, outputDir });
}

/** 获取（必要时由后端生成）列表/网格缩略图，返回缓存文件路径。 */
export function getThumbnail(path: string): Promise<string> {
  return invoke<string>("get_thumbnail", { path });
}

export interface ThumbCacheStats {
  bytes: number;
  files: number;
  dir: string;
  limitBytes: number;
}

/** 缩略图缓存统计（设置页展示）。 */
export function thumbCacheStats(): Promise<ThumbCacheStats> {
  return invoke<ThumbCacheStats>("thumb_cache_stats");
}

/** 清空缩略图缓存，返回释放的字节数；不影响原图与打包结果。 */
export function clearThumbCache(): Promise<number> {
  return invoke<number>("clear_thumb_cache");
}

// ---------- 系统对话框 ----------

/** 选择一个目录（用于目录扫描或输出目录）。 */
export async function pickDirectory(title?: string): Promise<string | null> {
  const r = await open({ directory: true, multiple: false, title });
  return typeof r === "string" ? r : null;
}

/** 手动建任务 / 追加图片：可多选图片文件。 */
export async function pickImportPaths(title = "选择图片（可多选）"): Promise<string[]> {
  const r = await open({
    multiple: true,
    filters: IMAGE_FILTERS,
    title,
  });
  if (!r) return [];
  return Array.isArray(r) ? r : [r];
}

/** 单本打包的保存路径。 */
export async function pickSavePath(defaultName: string): Promise<string | null> {
  const r = await save({
    defaultPath: defaultName,
    filters: [{ name: "CBZ 漫画包", extensions: ["cbz"] }],
    title: "保存 CBZ",
  });
  return typeof r === "string" ? r : null;
}
