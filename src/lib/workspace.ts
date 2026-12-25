import type { ComicTask, PackOptions } from "@/types";
import type { WorkspaceSnapshot } from "./api";
import type { RecycleEntry } from "./recycleBin";

/** 快照格式版本：与 Rust `workspace::WORKSPACE_VERSION` 保持一致。 */
export const WORKSPACE_SNAPSHOT_VERSION = 1;
/** 自动保存开关持久化键（localStorage，随界面偏好跨更新保留）。 */
export const WORKSPACE_AUTO_SAVE_KEY = "komabind.workspaceAutoSave";
export const DEFAULT_WORKSPACE_AUTO_SAVE = true;
/** 任务变更后延迟保存的毫秒数：连续拖拽 / 输入合并为一次落盘。 */
export const WORKSPACE_SAVE_DEBOUNCE_MS = 400;

/**
 * 构造待保存快照：activeId 不在任务列表时回退到第一本（无任务则为 null），
 * 打包选项浅拷贝避免后续变更影响快照对象。
 */
export function buildWorkspaceSnapshot(
  tasks: ComicTask[],
  activeId: string | null,
  options: PackOptions,
  savedAt: number = Date.now(),
): WorkspaceSnapshot {
  const active =
    activeId && tasks.some((t) => t.id === activeId)
      ? activeId
      : (tasks[0]?.id ?? null);
  return {
    version: WORKSPACE_SNAPSHOT_VERSION,
    savedAt,
    tasks,
    activeId: active,
    options: { ...options },
  };
}

/**
 * 收集仍被任务或回收站引用的页面路径（用于清理 CBZ 持久化解压目录）：
 * 回收站中仍可还原的页面也需保留对应解压目录。
 */
export function collectReferencedPagePaths(
  tasks: Pick<ComicTask, "pages">[],
  entries: RecycleEntry[] = [],
): string[] {
  const paths = new Set<string>();
  for (const task of tasks) {
    for (const page of task.pages) paths.add(page.path);
  }
  for (const entry of entries) {
    if (entry.kind === "page") {
      paths.add(entry.page.path);
    } else {
      for (const page of entry.task.pages) paths.add(page.path);
    }
  }
  return [...paths];
}
