import type { Chapter } from "@/types";
import type {
  CbzImportResult,
  CbzPreview,
  CbzRenameConflictPolicy,
  DropPaths,
} from "./api";
import type { AppendChapterGroup } from "./addImages";
import { defaultChapterName, newChapterId } from "./chapters";

/** 拖拽悬停遮罩类型：按拖入内容决定松开后的导入方式。 */
export type DropKind = "unknown" | "folder" | "images" | "cbz" | "mixed" | "other";

/**
 * 按拖入路径的分类结果决定遮罩类型：
 * 仅文件夹 → folder；仅图片 → images；仅 CBZ → cbz；混合多类 → mixed；空 → other。
 */
export function classifyDropKind(
  drop: Pick<DropPaths, "dirs" | "images" | "cbz">,
): DropKind {
  const categories = [drop.dirs.length, drop.images.length, drop.cbz.length].filter(
    (n) => n > 0,
  ).length;
  if (categories === 0) return "other";
  if (categories > 1) return "mixed";
  if (drop.dirs.length > 0) return "folder";
  if (drop.images.length > 0) return "images";
  return "cbz";
}

/** CBZ 导入预览的汇总数据（弹窗标题栏与确认按钮使用）。 */
export interface CbzPreviewSummary {
  /** 所选 CBZ 总数（含无法导入的） */
  total: number;
  /** 可导入的本数 */
  importable: number;
  /** 读取失败的本数 */
  failed: number;
  /** 可导入本数的图片总页数 */
  pages: number;
  /** 可导入本数的第一层子文件夹总数 */
  groups: number;
}

/** 汇总所选 CBZ 预览：失败本不计入页数与分组数。 */
export function summarizeCbzPreviews(previews: CbzPreview[]): CbzPreviewSummary {
  const ok = previews.filter((p) => p.ok);
  return {
    total: previews.length,
    importable: ok.length,
    failed: previews.length - ok.length,
    pages: ok.reduce((sum, p) => sum + p.pageCount, 0),
    groups: ok.reduce((sum, p) => sum + p.groups.length, 0),
  };
}

/** 把导入结果的子目录分组转成话列表（默认话名、自动命名标记，空组跳过）。 */
export function cbzChaptersFromGroups(
  groups: { paths: string[] }[],
): Chapter[] {
  const chapters: Chapter[] = [];
  for (const group of groups) {
    if (group.paths.length === 0) continue;
    const chapter: Chapter = {
      id: newChapterId(),
      name: defaultChapterName(chapters),
      paths: [...group.paths],
      autoName: true,
    };
    chapters.push(chapter);
  }
  return chapters;
}

/** 从导入结果中提取可追加的分话分组（忽略失败本与空组，保持包与子目录顺序）。 */
export function cbzAppendGroups(
  results: Pick<CbzImportResult, "ok" | "groups">[],
): AppendChapterGroup[] {
  return results
    .filter((r) => r.ok)
    .flatMap((r) =>
      r.groups.filter((g) => g.paths.length > 0).map((g) => ({ paths: [...g.paths] })),
    );
}

/** 批量导入 CBZ 时的书名序号设置（仅作用于任务标题，不改动原 CBZ 文件名）。 */
export interface CbzNumberingOptions {
  enabled: boolean;
  /** 起始序号（0–9999） */
  start: number;
  /** 补零位数（0 表示不补零，最大 6 位） */
  pad: number;
  /** 序号与书名之间的分隔符（如 ". "） */
  separator: string;
}

/** 序号设置默认值：关闭；启用后从 1 开始、两位补零、分隔符 ". "（即「01. 书名」）。 */
export const DEFAULT_CBZ_NUMBERING: CbzNumberingOptions = {
  enabled: false,
  start: 1,
  pad: 2,
  separator: ". ",
};

export const CBZ_MAX_START = 9999;
export const CBZ_MAX_PAD = 6;
export const CBZ_MAX_SEPARATOR_LEN = 6;

/** 约束序号设置到可用范围（起始序号与补零位数取整数并夹紧，分隔符截断长度）。 */
export function clampCbzNumbering(n: CbzNumberingOptions): CbzNumberingOptions {
  const int = (v: number, min: number, max: number) => {
    const x = Number.isFinite(v) ? Math.trunc(v) : min;
    return Math.min(max, Math.max(min, x));
  };
  return {
    enabled: n.enabled,
    start: int(n.start, 0, CBZ_MAX_START),
    pad: int(n.pad, 0, CBZ_MAX_PAD),
    separator: n.separator.slice(0, CBZ_MAX_SEPARATOR_LEN),
  };
}

/** 第 index（0 起，仅按可导入项计数）个序号前缀，如 "01. "；关闭时返回空串。 */
export function cbzNumberPrefix(index: number, numbering: CbzNumberingOptions): string {
  if (!numbering.enabled) return "";
  const c = clampCbzNumbering(numbering);
  const value = c.start + Math.max(0, Math.trunc(index));
  const digits = c.pad > 0 ? String(value).padStart(c.pad, "0") : String(value);
  return `${digits}${c.separator}`;
}

/** 单本 CBZ 的默认书名：优先 ComicInfo Title，空则用文件名（与后端预览一致）。 */
export function cbzDefaultTitle(p: Pick<CbzPreview, "title" | "name" | "path">): string {
  return (p.title || "").trim() || (p.name || "").trim() || p.path;
}

/**
 * 计算预览弹窗中每本可导入 CBZ 的最终任务标题：
 * - 逐本手改的书名来自 bases（键为路径），未改或留空时回退默认书名；
 * - 启用序号时按列表顺序只在成功项前加前缀；失败项不参与且不产生标题。
 */
export function cbzResolvedTitles(
  previews: readonly CbzPreview[],
  bases: Readonly<Record<string, string>>,
  numbering: CbzNumberingOptions,
): Record<string, string> {
  const out: Record<string, string> = {};
  const numberingClamped = clampCbzNumbering(numbering);
  let idx = 0;
  for (const p of previews) {
    if (!p.ok) continue;
    const fallback = cbzDefaultTitle(p);
    const raw = bases[p.path];
    const title = (raw === undefined ? fallback : raw).trim() || fallback;
    out[p.path] = `${cbzNumberPrefix(idx, numberingClamped)}${title}`;
    idx += 1;
  }
  return out;
}

/** 导入预览弹窗确认时回传给 App 的全部选项。 */
export interface CbzImportConfirmOptions {
  createChapters: boolean;
  /** 每本可导入 CBZ 的最终任务标题（路径 → 标题）；append 模式下为空对象 */
  titles: Record<string, string>;
  /** 是否同步把磁盘上的原 CBZ 改名为新书名 */
  renameOriginals: boolean;
  /** 重命名遇到同名文件时的处理策略 */
  onConflict: CbzRenameConflictPolicy;
}
