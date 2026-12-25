/** 分话视图大图查看器的翻页范围设置。 */

export type ChapterViewerScope = "book" | "group";

export const CHAPTER_VIEWER_SCOPE_KEY = "komabind.chapterViewerScope";
export const DEFAULT_CHAPTER_VIEWER_SCOPE: ChapterViewerScope = "group";

/** 首次启动提醒是否已展示（只提醒一次，持久化在本地）。 */
export const CHAPTER_VIEWER_SCOPE_NOTICE_KEY = "komabind.notice.chapterViewerScope";

/**
 * 将持久化/外部传入的值规范化为合法翻页范围。
 * 仅接受显式保存的 "book" / "group"；缺失或非法值回退默认「仅当前组内」。
 */
export function sanitizeChapterViewerScope(value: unknown): ChapterViewerScope {
  return value === "book" || value === "group"
    ? value
    : DEFAULT_CHAPTER_VIEWER_SCOPE;
}
