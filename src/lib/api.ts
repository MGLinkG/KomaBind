import { invoke } from "@tauri-apps/api/core";
import { translate as tr } from "@/i18n";
import {
  localizeDefaultName,
  translateBackendError,
} from "@/i18n/backend";
import type { ComicTask, CropRect, PackOptions, PackResult, PageImage } from "@/types";

// ---------- Rust commands ----------

/** 统一调用后端命令：英文界面下把后端中文错误提示转换为英文后再抛给界面。 */
async function invokeCmd<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw translateBackendError(e);
  }
}

/** 后端生成的默认任务名（未命名 / 根目录散图）按当前界面语言本地化。 */
function localizeTask(task: ComicTask): ComicTask {
  const title = localizeDefaultName(task.title);
  return title === task.title ? task : { ...task, title };
}

export async function scanDirectory(path: string): Promise<ComicTask[]> {
  const tasks = await invokeCmd<ComicTask[]>("scan_directory", { path });
  return tasks.map(localizeTask);
}

/** 向当前任务追加图片：把所选图片/文件夹收集为页面列表（自然排序，不做去重）。 */
export function collectPages(paths: string[]): Promise<PageImage[]> {
  return invokeCmd<PageImage[]>("collect_pages", { paths });
}

/** 文件夹导入的第一层子目录分组（用于「每个子文件夹建一话」）。 */
export interface FolderImportGroup {
  name: string;
  pages: PageImage[];
}

/** 一次「从文件夹添加」的收集结果：pages 按相对路径自然排序，groups/loose 供建话使用。 */
export interface FolderImport {
  path: string;
  name: string;
  pages: PageImage[];
  groups: FolderImportGroup[];
  loose: PageImage[];
}

/** 批量收集所选文件夹（递归）图片：按相对路径自然排序并按第一层子目录分组。 */
export function collectFolderImports(paths: string[]): Promise<FolderImport[]> {
  return invokeCmd<FolderImport[]>("collect_folder_imports", { paths });
}

/** CBZ 预览中第一层子目录分组（名称 + 图片张数）。 */
export interface CbzGroupCount {
  name: string;
  count: number;
}

/** 单个 CBZ 的预览信息：页数、子目录分组、回填书名；单本失败时 ok=false 且带本地化后的 error。 */
export interface CbzPreview {
  path: string;
  name: string;
  ok: boolean;
  error: string | null;
  pageCount: number;
  looseCount: number;
  groups: CbzGroupCount[];
  title: string;
  hasComicInfo: boolean;
}

/** 导入后第一层子目录分组对应的解压图片路径（用于「每个子文件夹建一话」）。 */
export interface CbzChapterGroup {
  name: string;
  paths: string[];
}

/** 单本 CBZ 的导入结果：成功时 task 带解压页面与回填元数据；失败时 error 为原因。 */
export interface CbzImportResult {
  path: string;
  ok: boolean;
  error: string | null;
  task: ComicTask | null;
  groups: CbzChapterGroup[];
}

/** 检查所选 CBZ（只读目录与 ComicInfo，不解压）：返回每本预览；错误文案按当前界面语言转换。 */
export async function inspectCbz(paths: string[]): Promise<CbzPreview[]> {
  const list = await invokeCmd<CbzPreview[]>("inspect_cbz", { paths });
  return list.map((p) => ({
    ...p,
    error: p.error ? translateBackendError(p.error) : null,
  }));
}

/** 导入所选 CBZ：逐个解压到应用缓存目录并生成任务（每本一个）；单本失败不影响其余本。 */
export async function importCbz(paths: string[]): Promise<CbzImportResult[]> {
  const list = await invokeCmd<CbzImportResult[]>("import_cbz", { paths });
  return list.map((r) => ({
    ...r,
    error: r.error ? translateBackendError(r.error) : null,
  }));
}

/** 重命名原 CBZ 时目标文件名已存在的处理策略。 */
export type CbzRenameConflictPolicy = "suffix" | "skip" | "overwrite";

/** 重命名原 CBZ 的单本请求：书名由导入预览弹窗最终确定。 */
export interface CbzRenameItem {
  path: string;
  title: string;
}

/** 单本原 CBZ 的重命名结果：成功时 newPath 为新路径；skipped 表示因重名跳过。 */
export interface CbzRenameResult {
  path: string;
  newPath: string | null;
  renamed: boolean;
  skipped: boolean;
  error: string | null;
}

/** 按书名重命名导入时的原 CBZ 文件（只改文件名，不改内容）；错误文案按当前界面语言转换。 */
export async function renameCbzFiles(
  items: CbzRenameItem[],
  onConflict: CbzRenameConflictPolicy,
): Promise<CbzRenameResult[]> {
  const list = await invokeCmd<CbzRenameResult[]>("rename_cbz_files", {
    items,
    onConflict,
  });
  return list.map((r) => ({
    ...r,
    error: r.error ? translateBackendError(r.error) : null,
  }));
}

/** 创建任务：使用预先扫描好的页面与用户确认的任务名。 */
export async function createTask(
  title: string,
  pages: PageImage[],
  sourceDir: string | null,
): Promise<ComicTask> {
  return localizeTask(
    await invokeCmd<ComicTask>("create_task", { title, pages, sourceDir }),
  );
}

/** 拖拽路径分类结果：区分文件夹、可识别的图片文件与 CBZ 漫画包。 */
export interface DropPaths {
  dirs: string[];
  images: string[];
  cbz: string[];
}

/** 拖拽路径分类：文件夹走「扫描文件夹」，图片走「创建任务」，CBZ 走「导入 CBZ」。 */
export function classifyDropPaths(paths: string[]): Promise<DropPaths> {
  return invokeCmd<DropPaths>("classify_drop_paths", { paths });
}

/** 重命名单页图片文件（仅改文件名主体，保留扩展名），同步重命名磁盘文件。 */
export function renamePage(path: string, newStem: string): Promise<PageImage> {
  return invokeCmd<PageImage>("rename_page", { path, newStem });
}

/** 按字段排序页面（filename / modified / created / size），返回新顺序；仅排序，不改文件。 */
export function sortPages(
  pages: PageImage[],
  key: "filename" | "modified" | "created" | "size",
  descending: boolean,
): Promise<PageImage[]> {
  return invokeCmd<PageImage[]>("sort_pages", { pages, key, descending });
}

export function packCbz(
  task: ComicTask,
  options: PackOptions,
  outputPath: string,
): Promise<PackResult> {
  return invokeCmd<PackResult>("pack_cbz", { task, options, outputPath });
}

export function packBatch(
  tasks: ComicTask[],
  options: PackOptions,
  outputDir: string,
  /** 为 true 时避开输出目录已有同名文件（自动追加 _2、_3…），不覆盖已有 CBZ */
  avoidExisting = false,
): Promise<PackResult[]> {
  return invokeCmd<PackResult[]>("pack_batch", {
    tasks,
    options,
    outputDir,
    avoidExisting,
  });
}

/** 获取（必要时由后端生成）列表/网格缩略图，返回缓存文件路径；传入 crop 时返回裁剪后的缩略图。 */
export function getThumbnail(path: string, crop?: CropRect | null): Promise<string> {
  return invokeCmd<string>("get_thumbnail", { path, crop: crop ?? null });
}

export interface ThumbCacheStats {
  bytes: number;
  files: number;
  dir: string;
  limitBytes: number;
}

/** 缩略图缓存统计（设置页展示）。 */
export function thumbCacheStats(): Promise<ThumbCacheStats> {
  return invokeCmd<ThumbCacheStats>("thumb_cache_stats");
}

/** 清空缩略图缓存，返回释放的字节数；不影响原图与打包结果。 */
export function clearThumbCache(): Promise<number> {
  return invokeCmd<number>("clear_thumb_cache");
}

/** 隐藏主窗口到系统托盘（保留内存中的任务）；托盘图标单击或菜单可恢复。 */
export function hideToTray(): Promise<void> {
  return invokeCmd<void>("hide_to_tray");
}

// ---------- 工作区快照（自动保存 / 重启恢复） ----------

/** 工作区快照：完整任务列表（页序 / 裁剪 / 分话 / 元数据 / 原 CBZ 来源）、当前选中任务与打包选项。 */
export interface WorkspaceSnapshot {
  version: number;
  savedAt: number;
  tasks: ComicTask[];
  activeId: string | null;
  options: PackOptions;
}

/** 启动恢复结果：清理后的快照与缺失统计（缺失页已剔除、失效任务已跳过）。 */
export interface WorkspaceLoad {
  snapshot: WorkspaceSnapshot | null;
  missingPages: number;
  droppedTasks: number;
}

/** 读取上次保存的工作区快照并恢复页面访问权限。 */
export function loadWorkspace(): Promise<WorkspaceLoad> {
  return invokeCmd<WorkspaceLoad>("load_workspace");
}

/** 保存工作区快照（后端原子写入并保留上一版备份）。 */
export function saveWorkspace(snapshot: WorkspaceSnapshot): Promise<void> {
  return invokeCmd<void>("save_workspace", { snapshot });
}

/** 清除工作区快照（不删除当前任务引用的磁盘文件）。 */
export function clearWorkspace(): Promise<void> {
  return invokeCmd<void>("clear_workspace");
}

/**
 * 清理 CBZ 持久化解压目录中不再被引用的子目录。
 * 传入 removablePaths 时仅允许删除这些路径所在的目录，避免误删并发导入的新目录。
 */
export function pruneWorkspaceImports(
  keepPaths: string[],
  removablePaths?: string[] | null,
): Promise<number> {
  return invokeCmd<number>("prune_workspace_imports", {
    keepPaths,
    removablePaths: removablePaths ?? null,
  });
}

/** 真正退出应用（跳过关闭询问；由退出确认弹窗确认后调用）。 */
export function quitApp(): Promise<void> {
  return invokeCmd<void>("quit_app");
}

/** 同步托盘右键菜单文案（切换界面语言时调用）。 */
export function setTrayMenu(showLabel: string, quitLabel: string): Promise<void> {
  return invokeCmd<void>("set_tray_menu", { showLabel, quitLabel });
}

// ---------- 系统对话框 ----------
// 原生对话框统一由 Rust 侧弹出：用户真实选中的路径才会登记进会话白名单并返回，
// 前端也不再持有 dialog 插件权限。标题与过滤器名称由前端按当前界面语言传入。

/** 选择一个目录（用于目录扫描或输出目录）。 */
export async function pickDirectory(title?: string): Promise<string | null> {
  return invokeCmd<string | null>("pick_directory", { title: title ?? null });
}

/** 选择多个文件夹（用于「从文件夹批量添加图片」）。 */
export async function pickFolders(
  title = tr("选择要添加的文件夹（可多选）"),
): Promise<string[]> {
  return invokeCmd<string[]>("pick_folders", { title });
}

/** 手动建任务 / 追加图片：可多选图片文件。 */
export async function pickImportPaths(
  title = tr("选择图片（可多选）"),
  filterLabel = tr("漫画图片"),
): Promise<string[]> {
  return invokeCmd<string[]>("pick_import_paths", { title, filterLabel });
}

/** 导入 CBZ：可一次多选 `.cbz` 漫画包。 */
export async function pickCbzPaths(
  title = tr("选择要导入的 CBZ 漫画包（可多选）"),
  filterLabel = tr("CBZ 漫画包"),
): Promise<string[]> {
  return invokeCmd<string[]>("pick_cbz_paths", { title, filterLabel });
}

/** 单本打包的保存路径。 */
export async function pickSavePath(defaultName: string): Promise<string | null> {
  return invokeCmd<string | null>("pick_save_path", {
    defaultName,
    title: tr("保存 CBZ"),
    filterLabel: tr("CBZ 漫画包"),
  });
}
