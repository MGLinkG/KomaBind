import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trans } from "react-i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { useLanguage, useT, type TKey } from "@/i18n";
import Sidebar from "@/components/Sidebar";
import TaskEditor, { type EditorView } from "@/components/TaskEditor";
import TitleBar from "@/components/TitleBar";
import EmptyState from "@/components/EmptyState";
import SettingsModal, { type SettingsPage } from "@/components/SettingsModal";
import WelcomeDialog from "@/components/WelcomeDialog";
import StartupUpdateDialog from "@/components/StartupUpdateDialog";
import RecycleBinDialog from "@/components/RecycleBinDialog";
import ExitConfirmDialog from "@/components/ExitConfirmDialog";
import FilesRemovedDialog from "@/components/FilesRemovedDialog";
import ExportChapterDialog from "@/components/ExportChapterDialog";
import NameConflictDialog from "@/components/NameConflictDialog";
import {
  CreateSourceDialog,
  TaskNameDialog,
  type CreatePreview,
} from "@/components/CreateTaskDialog";
import {
  AddSourceDialog,
  FolderAddPreviewDialog,
} from "@/components/AddImagesDialog";
import {
  CbzImportPreviewDialog,
  CbzOverwriteDialog,
} from "@/components/CbzImportDialog";
import { ArchiveIcon, GearIcon, ImageIcon, ScanIcon } from "@/components/Icons";
import {
  DEFAULT_SORT,
  isValidSortState,
  type SortDir,
  type SortKey,
  type SortState,
} from "@/components/SortMenu";
import {
  classifyDropPaths,
  clearWorkspace,
  collectFolderImports,
  collectPages,
  createTask,
  hideToTray,
  importCbz,
  inspectCbz,
  loadWorkspace,
  packBatch,
  packCbz,
  pickCbzPaths,
  pickDirectory,
  pickFolders,
  pickImportPaths,
  pickSavePath,
  pruneWorkspaceImports,
  quitApp,
  renameCbzFiles,
  renamePage,
  saveWorkspace,
  scanDirectory,
  setTrayMenu,
  sortPages,
  type CbzPreview,
  type FolderImport,
} from "@/lib/api";
import { planAppendImages, type AppendChapterGroup } from "@/lib/addImages";
import {
  cbzAppendGroups,
  cbzChaptersFromGroups,
  cbzDefaultTitle,
  classifyDropKind,
  type CbzImportConfirmOptions,
  type DropKind,
} from "@/lib/cbzImport";
import {
  addChapter,
  buildChapterTask,
  chapterDisplayName,
  chapterFileStem,
  countUsableChapters,
  defaultChapterName,
  hasUsableChapters,
  mergeChapters,
  movePagesBetweenChapters,
  newChapterId,
  pagesOfChapter,
  planTaskExport,
  removeChapter as removeChapterFromList,
  removePathsFromChapters,
  renameChapter,
  renamePathInChapters,
  renumberAutoChapters,
  reorderChapters,
  sortChaptersByName,
  setChapterNumbering,
  survivingChapterNamesAfterCreate,
  unassignedFileStem,
  type ChapterMoveTarget,
} from "@/lib/chapters";
import { hasNameConflict } from "@/lib/nameConflicts";
import { useAppearance } from "@/lib/appearance";
import {
  basename,
  ensureCbzExtension,
  fileStem,
  naturalCompare,
  sanitizeFilename,
} from "@/lib/filename";
import {
  addPageDeletion,
  addTaskDeletion,
  newRecycleId,
  removeRecycleEntries,
  restoreRecycleEntries,
  type RecycleEntry,
} from "@/lib/recycleBin";
import { usePersistentState } from "@/lib/storage";
import {
  buildWorkspaceSnapshot,
  collectReferencedPagePaths,
  DEFAULT_WORKSPACE_AUTO_SAVE,
  WORKSPACE_AUTO_SAVE_KEY,
  WORKSPACE_SAVE_DEBOUNCE_MS,
} from "@/lib/workspace";
import { dismissToast, enqueueToast } from "@/lib/toastQueue";
import {
  CHAPTER_VIEWER_SCOPE_KEY,
  CHAPTER_VIEWER_SCOPE_NOTICE_KEY,
  DEFAULT_CHAPTER_VIEWER_SCOPE,
  sanitizeChapterViewerScope,
  type ChapterViewerScope,
} from "@/lib/chapterViewerScope";
import {
  CLOSE_ACTION_KEY,
  DEFAULT_CLOSE_ACTION,
  decideCloseAction,
  nextCloseAction,
  parseCloseAction,
  type CloseAction,
} from "@/lib/closeBehavior";
import { cancelPrewarm, prewarmThumbnails } from "@/lib/thumbnails";
import { applyCropToPages } from "@/lib/crop";
import {
  DEFAULT_RENDER_LIMIT,
  RENDER_LIMIT_KEY,
  sanitizeRenderLimit,
} from "@/lib/renderLimit";
import {
  GITHUB_DISCLAIMER,
  GITHUB_ISSUES,
  GITHUB_REPO,
  GITHUB_RELEASES,
} from "@/lib/updates";
import { shouldAutoCheckUpdates, useAppUpdater } from "@/lib/updater";
import type { Chapter, ComicTask, PackOptions, PageImage, CropRect } from "@/types";

interface Toast {
  id: string;
  kind: "ok" | "err";
  text: string;
  actionLabel?: string;
  action?: () => void;
}

interface ToastAction {
  label: string;
  onClick: () => void;
}

/** 创建任务待确认数据：已扫描的页面 + 命名弹窗预览信息。 */
interface PendingCreate extends CreatePreview {
  pages: PageImage[];
  sourceDir: string | null;
}

/** CBZ 导入待确认数据：create = 每本导入为独立任务；append = 解压后追加到指定任务末尾。 */
interface PendingCbzImport {
  mode: "create" | "append";
  taskId: string | null;
  previews: CbzPreview[];
}

/** 启动恢复提示：恢复的任务 id（供「放弃恢复」精准移除）与缺失统计。 */
interface RestoreNotice {
  ids: string[];
  tasks: number;
  missing: number;
  dropped: number;
}

/** 名称重复冲突弹窗的当前请求：resolve 由 <NameConflictDialog> 回调。 */
interface NameConflictRequest {
  kind: "task" | "chapter";
  /** 冲突的当前名称（用于提示已存在同名对象） */
  name: string;
  /** 同级已有名称列表（不含自身 / 已参与合并的话） */
  existingNames: string[];
}

/** 默认打包选项（补零重命名 + 写入 ComicInfo.xml）。 */
const DEFAULT_PACK_OPTIONS: PackOptions = {
  padZeroes: true,
  writeComicinfo: true,
};

/** 拖拽悬停遮罩的类型：按拖入内容提示松开后将触发的行为。 */
type DragKind = DropKind;

const DROP_HINTS: Record<DragKind, { title: TKey; desc: TKey }> = {
  unknown: {
    title: "松开以导入",
    desc: "文件夹按「扫描文件夹」处理，图片新建任务，CBZ 导入为任务",
  },
  folder: {
    title: "松开以扫描文件夹",
    desc: "每个第一层子目录自动成为一本，批量打包",
  },
  images: {
    title: "松开以创建任务",
    desc: "把图片合并为一本，松开后可确认任务名",
  },
  cbz: {
    title: "松开以导入 CBZ",
    desc: "每个 CBZ 导入为一个任务，松开后可确认页序与分话",
  },
  mixed: {
    title: "松开以导入",
    desc: "文件夹按「扫描文件夹」处理，图片新建任务，CBZ 导入为任务",
  },
  other: {
    title: "仅支持文件夹、图片或 CBZ",
    desc: "支持 jpg / png / webp / gif / bmp 图片与 .cbz 漫画包，拖入文件夹则扫描整库",
  },
};

/** 为页面补上原始序号（不覆盖已有 origIndex），用于「原始顺序」排序。 */
function withOriginalOrder(pages: PageImage[]): PageImage[] {
  return pages.map((p, i) => (p.origIndex === undefined ? { ...p, origIndex: i } : p));
}

export default function App() {
  const appearance = useAppearance();
  const t = useT();
  const { language } = useLanguage();
  const [tasks, setTasks] = useState<ComicTask[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [options, setOptions] = useState<PackOptions>(DEFAULT_PACK_OPTIONS);
  // 任务工作区自动保存 / 启动恢复开关（偏好持久化于 localStorage）
  const [rawWorkspaceAutoSave, setRawWorkspaceAutoSave] = usePersistentState<boolean>(
    WORKSPACE_AUTO_SAVE_KEY,
    DEFAULT_WORKSPACE_AUTO_SAVE,
  );
  const workspaceAutoSave =
    typeof rawWorkspaceAutoSave === "boolean"
      ? rawWorkspaceAutoSave
      : DEFAULT_WORKSPACE_AUTO_SAVE;
  const [workspaceReady, setWorkspaceReady] = useState(false);
  /** 最近一次自动保存完成时间（ms）；null 表示当前没有已保存快照 */
  const [workspaceSavedAt, setWorkspaceSavedAt] = useState<number | null>(null);
  const [restoreNotice, setRestoreNotice] = useState<RestoreNotice | null>(null);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("appearance");
  // 关闭主窗口时的偏好（每次询问 / 最小化到托盘 / 直接退出）与退出确认弹窗
  const [rawCloseAction, setRawCloseAction] = usePersistentState<CloseAction>(
    CLOSE_ACTION_KEY,
    DEFAULT_CLOSE_ACTION,
  );
  const closeAction = parseCloseAction(rawCloseAction);
  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  // 程序文件在运行期间被强制删除 / 移走：后端守护线程发来事件后显示不可关闭的退出提示
  const [filesRemovedOpen, setFilesRemovedOpen] = useState(false);
  // 回收站：仅本次运行有效，保存被移除的图片与整本任务；退出即清空
  const [recycleEntries, setRecycleEntries] = useState<RecycleEntry[]>([]);
  const [recycleOpen, setRecycleOpen] = useState(false);
  // 供只注册一次的窗口事件 / Esc 监听读取最新的关闭处理函数
  const requestCloseRef = useRef<() => void>(() => {});
  // 启动欢迎弹窗：仅内存状态，每次启动弹出一次；关闭后本次运行内不再出现。
  const [welcomeOpen, setWelcomeOpen] = useState(true);
  const updater = useAppUpdater();
  // 按话导出前的确认弹窗：当前任务（全部话）/ 单话 / 批量打包
  const [exportDialog, setExportDialog] = useState<
    | { kind: "current" }
    | { kind: "chapter"; chapterId: string }
    | { kind: "batch" }
    | null
  >(null);
  // 创建任务流程：来源选择弹窗 → 命名弹窗（含页数预览）
  const [createChooserOpen, setCreateChooserOpen] = useState(false);
  /** 「添加图片」来源选择弹窗（多选图片 / 从文件夹批量添加） */
  const [addSourceOpen, setAddSourceOpen] = useState(false);
  /** 从文件夹添加的待确认结果（null 表示未打开预览） */
  const [pendingFolderAdd, setPendingFolderAdd] = useState<FolderImport[] | null>(null);
  /** CBZ 导入的待确认预览（null 表示未打开弹窗） */
  const [pendingCbzImport, setPendingCbzImport] = useState<PendingCbzImport | null>(null);
  /** 覆盖原 CBZ 的确认弹窗 */
  const [overwriteCbzOpen, setOverwriteCbzOpen] = useState(false);
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(null);
  /** 任务 / 话名称重复时弹出的冲突处理弹窗（null 表示未打开） */
  const [nameConflict, setNameConflict] = useState<NameConflictRequest | null>(null);
  const conflictResolveRef = useRef<((finalName: string | null) => void) | null>(null);
  // 拖拽导入：悬停遮罩类型（null 表示当前未在拖拽）
  const [dragKind, setDragKind] = useState<DragKind | null>(null);
  // 布局偏好：默认展开任务队列、默认列表视图，且记忆用户选择。
  const [sidebarCollapsed, setSidebarCollapsed] = usePersistentState(
    "komabind.sidebarCollapsed",
    false,
  );
  const [viewMode, setViewMode] = usePersistentState<EditorView>(
    "komabind.viewMode",
    "list",
  );
  // 分话导出是否不带书名前缀（分话工具条开关，持久化；开启后文件名与包内标题都只用话名）
  const [rawChapterNoBookPrefix, setChapterNoBookPrefix] = usePersistentState<boolean>(
    "komabind.export.chapterNoBookPrefix",
    false,
  );
  const chapterNoBookPrefix = rawChapterNoBookPrefix === true;
  // 分话视图大图翻页范围（设置 → 更多选项），默认整本页序；首次启动提醒只展示一次
  const [rawChapterViewerScope, setRawChapterViewerScope] =
    usePersistentState<ChapterViewerScope>(
      CHAPTER_VIEWER_SCOPE_KEY,
      DEFAULT_CHAPTER_VIEWER_SCOPE,
    );
  const chapterViewerScope = sanitizeChapterViewerScope(rawChapterViewerScope);
  const setChapterViewerScope = useCallback(
    (scope: ChapterViewerScope) => {
      setRawChapterViewerScope(sanitizeChapterViewerScope(scope));
    },
    [setRawChapterViewerScope],
  );
  const [scopeNoticeShown, setScopeNoticeShown] = usePersistentState(
    CHAPTER_VIEWER_SCOPE_NOTICE_KEY,
    false,
  );
  // 列表/网格全量渲染上限（页）：≤ 上限时一次性渲染全部 DOM，超过回退虚拟滚动
  const [rawRenderLimit, setRawRenderLimit] = usePersistentState<number>(
    RENDER_LIMIT_KEY,
    DEFAULT_RENDER_LIMIT,
  );
  const renderLimit = sanitizeRenderLimit(rawRenderLimit);
  const handleRenderLimitChange = useCallback(
    (limit: number) => setRawRenderLimit(sanitizeRenderLimit(limit)),
    [setRawRenderLimit],
  );
  // 排序偏好（字段 + 正/倒序），跨启动记忆；首次默认「文件名 · 正序」
  const [rawSort, setRawSort] = usePersistentState<SortState>(
    "komabind.sort",
    DEFAULT_SORT,
  );
  const sortState: SortState = isValidSortState(rawSort) ? rawSort : DEFAULT_SORT;

  const activeTask = useMemo(
    () => tasks.find((t) => t.id === activeId) ?? null,
    [tasks, activeId],
  );
  const totalPages = useMemo(() => tasks.reduce((n, t) => n + t.pages.length, 0), [tasks]);
  // 供事件回调同步读取最新值：避免连续还原/撤销时用到过期闭包
  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;
  const recycleRef = useRef(recycleEntries);
  recycleRef.current = recycleEntries;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const autoSavePrefRef = useRef(workspaceAutoSave);
  autoSavePrefRef.current = workspaceAutoSave;
  /** 启动恢复流程结束后才允许自动保存，避免空状态覆盖旧快照 */
  const workspaceHydratedRef = useRef(false);
  /** 是否已有任务被保存过：用于区分刚启动空状态与用户把任务删空 */
  const hadTasksRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const lastSaveErrAtRef = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  // 导入 / 切换任务后立即在后台预热当前任务的全部缩略图，
  // 不再等滚动挂载才请求；切走或移除任务时取消尚未开始的预热。
  const activePages = activeTask?.pages;
  const activeTaskId = activeTask?.id;
  useEffect(() => {
    if (!activeTaskId || !activePages || activePages.length === 0) {
      cancelPrewarm();
      return;
    }
    prewarmThumbnails(activePages.map((p) => ({ path: p.path, crop: p.crop })));
    return () => cancelPrewarm();
  }, [activeTaskId, activePages]);

  const pushToast = useCallback(
    (kind: "ok" | "err", text: string, action?: ToastAction) => {
      const id = Math.random().toString(36).slice(2);
      const entry: Toast = {
        id,
        kind,
        text,
        actionLabel: action?.label,
        action: action?.onClick,
      };
      // 最多同时显示 3 条；相同文案合并为最新一条（保留最新操作回调）
      setToasts((prev) => enqueueToast(prev, entry).list);
      // 带「撤销」等操作的提示多停留一会
      window.setTimeout(
        () => setToasts((prev) => dismissToast(prev, id)),
        action ? 6500 : 4000,
      );
    },
    [],
  );

  const {
    checkSilently,
    clearTransient,
    startupPromptVisible,
    dismissStartupPrompt,
    download: downloadUpdate,
    installAndRestart: installUpdateAndRestart,
    relaunchApp: relaunchUpdater,
  } = updater;

  // 供启动恢复与事件回调读取最新 pushToast（不引入额外依赖）
  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;

  /**
   * 切换按话导出「文件名不带书名」：写入持久化偏好并 toast 告知当前命名规则；
   * 弹窗内勾选、工具条与各导出按钮旁的常驻开关共用这一入口。
   */
  const setChapterNoBookPrefixWithNotice = useCallback(
    (next: boolean) => {
      setChapterNoBookPrefix(next);
      pushToast(
        "ok",
        next
          ? t("已开启「文件名不带书名」：分话导出为「话名.cbz」，包内标题只保留话名")
          : t("已关闭「文件名不带书名」：分话导出恢复为「书名-话名.cbz」"),
      );
    },
    [pushToast, t, setChapterNoBookPrefix],
  );
  const toggleChapterNoBookPrefix = useCallback(
    () => setChapterNoBookPrefixWithNotice(chapterNoBookPrefix !== true),
    [setChapterNoBookPrefixWithNotice, chapterNoBookPrefix],
  );

  // ---------- 命名重名检查 ----------
  /**
   * 确保名称不重复：
   * - 名称不重复时直接返回去空白后的名称；
   * - 重复时弹出 <NameConflictDialog> 让用户改名，仍不改则自动追加后缀；
   * - 用户取消弹窗返回 null（调用方放弃本次命名 / 创建）。
   */
  const ensureUniqueName = useCallback(
    (
      kind: "task" | "chapter",
      rawName: string,
      existingNames: readonly string[],
    ): Promise<string | null> => {
      const name = rawName.trim();
      if (!name) return Promise.resolve(null);
      if (!hasNameConflict(existingNames, name)) return Promise.resolve(name);
      return new Promise((resolve) => {
        conflictResolveRef.current = resolve;
        setNameConflict({ kind, name, existingNames: [...existingNames] });
      });
    },
    [],
  );

  const finishNameConflict = useCallback((finalName: string | null) => {
    const resolve = conflictResolveRef.current;
    conflictResolveRef.current = null;
    setNameConflict(null);
    resolve?.(finalName);
  }, []);

  // ---------- 工作区自动保存 / 启动恢复 ----------
  /** 自动保存失败提示做节流，避免磁盘异常时连续刷屏 */
  const reportWorkspaceSaveError = useCallback(
    (e: unknown) => {
      const now = Date.now();
      if (now - lastSaveErrAtRef.current < 5000) return;
      lastSaveErrAtRef.current = now;
      pushToast("err", t("自动保存任务失败：{{err}}", { err: String(e) }));
    },
    [pushToast, t],
  );

  /** 立即落盘当前工作区：任务为空时清除快照；自动保存关闭 / 尚未完成启动恢复时不写盘 */
  const persistWorkspaceNow = useCallback(async (): Promise<void> => {
    if (!workspaceHydratedRef.current || !autoSavePrefRef.current) return;
    const currentTasks = tasksRef.current;
    if (currentTasks.length === 0) {
      if (hadTasksRef.current) {
        hadTasksRef.current = false;
        await clearWorkspace();
        setWorkspaceSavedAt(null);
      }
      return;
    }
    hadTasksRef.current = true;
    const snapshot = buildWorkspaceSnapshot(
      currentTasks,
      activeIdRef.current,
      optionsRef.current,
    );
    await saveWorkspace(snapshot);
    setWorkspaceSavedAt(snapshot.savedAt);
  }, []);

  /** 快照写入 / 清除串行执行，避免并发请求乱序覆盖 */
  const queueWorkspaceJob = useCallback(
    (job: () => Promise<void>): Promise<void> => {
      const next = saveChainRef.current.catch(() => {}).then(job);
      saveChainRef.current = next.catch(() => {});
      return next;
    },
    [],
  );

  const runWorkspaceSave = useCallback(
    () => queueWorkspaceJob(persistWorkspaceNow),
    [queueWorkspaceJob, persistWorkspaceNow],
  );

  const cancelPendingWorkspaceSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  /** 取消防抖并等待最新快照写入完成（退出 / 更新重启前调用；失败会抛出以便调用方决定是否继续） */
  const flushWorkspaceSave = useCallback(async (): Promise<void> => {
    cancelPendingWorkspaceSave();
    if (!workspaceHydratedRef.current || !autoSavePrefRef.current) return;
    await runWorkspaceSave();
  }, [cancelPendingWorkspaceSave, runWorkspaceSave]);

  // 启动时读取上次保存的工作区并恢复（关闭自动保存时跳过恢复）
  useEffect(() => {
    let alive = true;
    if (!autoSavePrefRef.current) {
      workspaceHydratedRef.current = true;
      setWorkspaceReady(true);
      return;
    }
    void (async () => {
      try {
        const res = await loadWorkspace();
        if (!alive) return;
        const snap = res.snapshot;
        if (snap && snap.tasks.length > 0) {
          hadTasksRef.current = true;
          setTasks(snap.tasks);
          setActiveId(snap.activeId ?? snap.tasks[0]?.id ?? null);
          setOptions(snap.options ?? DEFAULT_PACK_OPTIONS);
          setWorkspaceSavedAt(snap.savedAt || null);
          setRestoreNotice({
            ids: snap.tasks.map((task) => task.id),
            tasks: snap.tasks.length,
            missing: res.missingPages,
            dropped: res.droppedTasks,
          });
        } else {
          // 快照里已没有可用任务：清除失效快照，避免每次启动重复扫描缺失文件
          if (snap) await clearWorkspace().catch(() => {});
          if (res.missingPages > 0 || res.droppedTasks > 0) {
            setRestoreNotice({
              ids: [],
              tasks: 0,
              missing: res.missingPages,
              dropped: res.droppedTasks,
            });
          }
        }
      } catch (e) {
        if (alive) {
          // 读取失败不写盘覆盖旧快照，等待用户操作后再保存新状态
          pushToastRef.current(
            "err",
            tRef.current("读取上次任务失败：{{err}}", { err: String(e) }),
          );
        }
      } finally {
        if (alive) {
          workspaceHydratedRef.current = true;
          setWorkspaceReady(true);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // 记录「本次运行曾存在任务」：之后任务被删空时才清除旧快照
  useEffect(() => {
    if (tasks.length > 0) hadTasksRef.current = true;
  }, [tasks.length]);

  // 任务 / 选中项 / 打包选项变化后防抖保存（连续拖拽或输入合并为一次写盘）
  useEffect(() => {
    if (!workspaceReady || !workspaceAutoSave) return;
    cancelPendingWorkspaceSave();
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void runWorkspaceSave().catch(reportWorkspaceSaveError);
    }, WORKSPACE_SAVE_DEBOUNCE_MS);
    return cancelPendingWorkspaceSave;
  }, [
    workspaceReady,
    workspaceAutoSave,
    tasks,
    activeId,
    options,
    cancelPendingWorkspaceSave,
    runWorkspaceSave,
    reportWorkspaceSaveError,
  ]);

  /** 放弃恢复：移除本次恢复出的任务并清除快照（保留用户随后新建的任务） */
  const discardRestoredTasks = useCallback(
    (ids: string[]) => {
      const idSet = new Set(ids);
      const before = tasksRef.current;
      const kept = before.filter((task) => !idSet.has(task.id));
      const removed = before.filter((task) => idSet.has(task.id));
      if (removed.length > 0) {
        setTasks(kept);
        if (activeIdRef.current && idSet.has(activeIdRef.current)) {
          setActiveId(kept[0]?.id ?? null);
        }
      }
      cancelPendingWorkspaceSave();
      const keepPaths = collectReferencedPagePaths(kept, recycleRef.current);
      const removablePaths = collectReferencedPagePaths(removed);
      void queueWorkspaceJob(async () => {
        await clearWorkspace();
        setWorkspaceSavedAt(null);
        if (removablePaths.length > 0) {
          await pruneWorkspaceImports(keepPaths, removablePaths).catch(() => {});
        }
      }).catch((e) => {
        pushToast("err", t("清除任务快照失败：{{err}}", { err: String(e) }));
      });
      // 仍有保留任务时，随后的自动保存会重新写入新快照
      if (kept.length === 0) hadTasksRef.current = false;
      pushToast("ok", t("已放弃恢复上次任务"));
    },
    [cancelPendingWorkspaceSave, queueWorkspaceJob, pushToast, t],
  );

  // 欢迎弹窗与启动更新弹窗关闭后再展示恢复结果，避免提示被遮挡
  useEffect(() => {
    if (!restoreNotice || welcomeOpen || startupPromptVisible) return;
    const notice = restoreNotice;
    setRestoreNotice(null);
    if (notice.tasks === 0) {
      if (notice.missing > 0 || notice.dropped > 0) {
        pushToast(
          "err",
          t("未能恢复上次任务（跳过 {{missing}} 页缺失图片、{{dropped}} 个失效任务）", {
            missing: notice.missing,
            dropped: notice.dropped,
          }),
        );
      }
      return;
    }
    const action = {
      label: t("放弃恢复"),
      onClick: () => discardRestoredTasks(notice.ids),
    };
    if (notice.missing > 0 || notice.dropped > 0) {
      pushToast(
        "ok",
        t("已恢复上次的 {{n}} 个任务（跳过 {{missing}} 页缺失图片、{{dropped}} 个失效任务）", {
          n: notice.tasks,
          missing: notice.missing,
          dropped: notice.dropped,
        }),
        action,
      );
    } else {
      pushToast("ok", t("已恢复上次的 {{n}} 个任务", { n: notice.tasks }), action);
    }
  }, [
    restoreNotice,
    welcomeOpen,
    startupPromptVisible,
    pushToast,
    t,
    discardRestoredTasks,
  ]);

  /** 设置页开关：关闭时清除快照并停止自动保存；重新开启后立即恢复对本机保存 */
  const handleWorkspaceAutoSaveChange = useCallback(
    (next: boolean) => {
      setRawWorkspaceAutoSave(next);
      autoSavePrefRef.current = next;
      cancelPendingWorkspaceSave();
      workspaceHydratedRef.current = true;
      if (!next) {
        hadTasksRef.current = false;
        void queueWorkspaceJob(async () => {
          await clearWorkspace();
          setWorkspaceSavedAt(null);
        }).catch((e) => {
          pushToast("err", t("清除任务快照失败：{{err}}", { err: String(e) }));
        });
        pushToast("ok", t("已关闭自动保存，并清除了已保存的任务快照"));
        return;
      }
      hadTasksRef.current = tasksRef.current.length > 0;
    },
    [
      setRawWorkspaceAutoSave,
      cancelPendingWorkspaceSave,
      queueWorkspaceJob,
      pushToast,
      t,
    ],
  );

  /** 设置页「清空已保存的任务」：只删除快照，不影响当前内存任务；下次改动会重新保存 */
  const handleClearSavedWorkspace = useCallback(() => {
    cancelPendingWorkspaceSave();
    void queueWorkspaceJob(async () => {
      await clearWorkspace();
      setWorkspaceSavedAt(null);
    })
      .then(() => {
        hadTasksRef.current = tasksRef.current.length > 0;
        pushToast(
          "ok",
          t("已清除保存的任务快照（当前任务不受影响，下次改动后会重新保存）"),
        );
      })
      .catch((e) => {
        pushToast("err", t("清除任务快照失败：{{err}}", { err: String(e) }));
      });
  }, [cancelPendingWorkspaceSave, queueWorkspaceJob, pushToast, t]);

  // 更新安装 / 重启前：拦截处理中操作，并等待最新任务快照落盘；保存失败则不继续
  const prepareUpdateRestart = useCallback(async (): Promise<boolean> => {
    if (busyRef.current) {
      pushToast("err", t("正在处理中，请等待完成后再更新"));
      return false;
    }
    if (!autoSavePrefRef.current && tasksRef.current.length > 0) {
      pushToast(
        "err",
        t("已关闭任务自动保存，更新重启会丢失当前任务；请先开启自动保存或导出任务"),
      );
      return false;
    }
    try {
      await flushWorkspaceSave();
    } catch (e) {
      pushToast("err", t("保存任务失败，已取消更新：{{err}}", { err: String(e) }));
      return false;
    }
    return true;
  }, [flushWorkspaceSave, pushToast, t]);

  /** 下载更新包（只下载校验，不退出；完成后由用户决定何时重启安装） */
  const handleUpdateDownload = useCallback(() => {
    void downloadUpdate();
  }, [downloadUpdate]);

  /** 安装已下载的更新并重启：重启前强制保存任务快照，重启后自动恢复 */
  const handleUpdateInstall = useCallback(async () => {
    if (!(await prepareUpdateRestart())) return;
    pushToast("ok", t("任务已保存，正在安装更新并重启…"));
    await installUpdateAndRestart();
  }, [prepareUpdateRestart, pushToast, t, installUpdateAndRestart]);

  /** 已安装待重启（macOS 兜底）：重启前同样强制保存 */
  const handleUpdateRelaunch = useCallback(async () => {
    if (!(await prepareUpdateRestart())) return;
    await relaunchUpdater();
  }, [prepareUpdateRestart, relaunchUpdater]);

  // 每次启动运行一次静默更新检测：发现新版本时在欢迎弹窗关闭后弹出更新提示弹窗
  // 并点亮设置角标；失败或已是最新不打扰。开发模式不自动检查，避免干扰开发。
  useEffect(() => {
    if (!shouldAutoCheckUpdates(import.meta.env.DEV)) return;
    const timer = window.setTimeout(() => {
      void checkSilently();
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [checkSilently]);

  const openSettings = useCallback((page: SettingsPage = "appearance") => {
    setSettingsPage(page);
    setSettingsOpen(true);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    clearTransient();
  }, [clearTransient]);

  // 首次启动一次性提醒：关闭欢迎弹窗后提示「分话视图大图翻页范围」设置入口，
  // 写入本地标记后不再出现（老用户更新后首次启动同样会看到一次）。
  // 若此时正在展示启动更新弹窗则延后到弹窗关闭后再提示，避免提示条被遮住而错过。
  useEffect(() => {
    if (welcomeOpen || scopeNoticeShown || startupPromptVisible) return;
    const timer = window.setTimeout(() => {
      setScopeNoticeShown(true);
      pushToast(
        "ok",
        t("分话视图查看大图的翻页范围可在「设置 → 更多选项」中调整"),
        { label: t("前往设置"), onClick: () => openSettings("more") },
      );
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    welcomeOpen,
    scopeNoticeShown,
    startupPromptVisible,
    setScopeNoticeShown,
    pushToast,
    openSettings,
    t,
  ]);

  const setCloseAction = useCallback(
    (action: CloseAction) => setRawCloseAction(parseCloseAction(action)),
    [setRawCloseAction],
  );

  const quitNow = useCallback(() => {
    void (async () => {
      try {
        await flushWorkspaceSave();
      } catch {
        // 保存失败不阻止退出（例如磁盘已满）
      }
      quitApp().catch(() => {});
    })();
  }, [flushWorkspaceSave]);
  const quitNowRef = useRef(quitNow);
  quitNowRef.current = quitNow;

  // 托盘右键「退出」：先由前端保存工作区快照再真正退出
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    listen("tray-quit", () => quitNowRef.current())
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // 监听后端「程序文件已被删除 / 移走」事件：显示不可关闭的说明弹窗并倒计时自动退出。
  // 后端宽限期（6 秒）后也会兜底强制退出，前端此处的倒计时（4 秒）负责更快的正常退出。
  useEffect(() => {
    let disposed = false;
    let unlistenRemoved: (() => void) | undefined;
    listen("app-files-removed", () => {
      setFilesRemovedOpen(true);
    })
      .then((fn) => {
        if (disposed) fn();
        else unlistenRemoved = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlistenRemoved?.();
    };
  }, []);

  const hideNow = useCallback(() => {
    hideToTray()
      .then(() => pushToast("ok", t("已最小化到托盘，点击托盘图标可恢复")))
      .catch((e) => pushToast("err", String(e)));
  }, [pushToast, t]);

  /** 统一关闭入口：标题栏关闭、系统关闭、根级 Esc、macOS 系统退出都会走到这里。 */
  const requestClose = useCallback(() => {
    const decision = decideCloseAction({
      taskCount: tasks.length,
      busy,
      action: closeAction,
    });
    if (decision.kind === "busy") {
      pushToast("err", t("正在处理中，请等待完成后再退出"));
      return;
    }
    if (decision.kind === "tray") {
      hideNow();
      return;
    }
    if (decision.kind === "quit") {
      quitNow();
      return;
    }
    setExitDialogOpen(true);
  }, [tasks.length, busy, closeAction, hideNow, quitNow, pushToast, t]);
  requestCloseRef.current = requestClose;

  /** 退出确认弹窗：执行所选动作，并在勾选「记住我的选择」时写入偏好。 */
  const handleExitChoose = useCallback(
    (action: "tray" | "quit", remember: boolean) => {
      setExitDialogOpen(false);
      const next = nextCloseAction(closeAction, action, remember);
      if (next !== closeAction) setCloseAction(next);
      if (action === "tray") hideNow();
      else quitNow();
    },
    [closeAction, setCloseAction, hideNow, quitNow],
  );

  // 托盘右键菜单文案跟随界面语言（Rust 启动时创建托盘，这里仅更新菜单文案）。
  useEffect(() => {
    void setTrayMenu(t("显示主窗口"), t("退出 KomaBind")).catch(() => {});
  }, [language, t]);

  // 拦截窗口关闭（标题栏 / 系统关闭 / Alt+F4 / Cmd+W）与 Rust 侧退出请求（macOS 系统退出），
  // 全部交给 requestClose 决策：询问、最小化到托盘或真正退出。监听只绑定一次。
  useEffect(() => {
    let disposed = false;
    let unlistenClose: (() => void) | undefined;
    let unlistenExit: (() => void) | undefined;
    try {
      getCurrentWindow()
        .onCloseRequested((event) => {
          event.preventDefault();
          requestCloseRef.current();
        })
        .then((fn) => {
          if (disposed) fn();
          else unlistenClose = fn;
        })
        .catch(() => {});
    } catch {
      // 非 Tauri 环境（浏览器预览 / 测试）没有窗口事件，忽略
    }
    listen("request-close", () => requestCloseRef.current())
      .then((fn) => {
        if (disposed) fn();
        else unlistenExit = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlistenClose?.();
      unlistenExit?.();
    };
  }, []);

  // 根级 Esc：各弹层 / 预览 / 菜单自行处理 Esc 并 preventDefault；
  // 事件未被消费、没有模态弹窗且焦点不在输入框内时，等效于点击关闭按钮。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        el?.isContentEditable
      ) {
        return;
      }
      // 等本轮事件分发结束再判断：后挂载的弹窗监听也有机会先用 preventDefault 消费 Esc
      queueMicrotask(() => {
        if (e.defaultPrevented) return;
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        requestCloseRef.current();
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // macOS 更新安装完成后若设置窗口已关闭且不在启动更新弹窗流程中，
  // 用提示条提醒重启（带「查看更新」入口）；启动弹窗自身会提示重启，避免重复。
  const updateStatus = updater.state.status;
  const prevUpdateStatusRef = useRef(updateStatus);
  useEffect(() => {
    const wasReady = prevUpdateStatusRef.current === "ready";
    prevUpdateStatusRef.current = updateStatus;
    if (
      updateStatus === "ready" &&
      !wasReady &&
      !settingsOpen &&
      !startupPromptVisible
    ) {
      pushToast("ok", t("更新已安装，重启应用后生效"), {
        label: t("查看更新"),
        onClick: () => openSettings("update"),
      });
    }
  }, [
    updateStatus,
    settingsOpen,
    startupPromptVisible,
    openSettings,
    pushToast,
    t,
  ]);

  /** 按字段与方向返回新页序：原始顺序按 origIndex 本地排，其余走后端读取文件时间/大小。 */
  const sortPagesBy = useCallback(
    async (pages: PageImage[], key: SortKey, dir: SortDir): Promise<PageImage[]> => {
      if (pages.length <= 1) return pages;
      if (key === "original") {
        const asc = [...pages].sort(
          (a, b) =>
            (a.origIndex ?? 0) - (b.origIndex ?? 0) ||
            naturalCompare(a.filename, b.filename),
        );
        return dir === "desc" ? asc.reverse() : asc;
      }
      const sorted = await sortPages(pages, key, dir === "desc");
      // 后端只返回 path/filename，前端把 origIndex 按路径补回
      const orig = new Map(pages.map((p) => [p.path, p.origIndex]));
      return sorted.map((p) => ({ ...p, origIndex: orig.get(p.path) }));
    },
    [],
  );

  /** 对新建/扫描得到的任务应用记住的排序偏好（默认文件名正序时无需处理）。 */
  const applyPreferredSort = useCallback(
    async (pages: PageImage[]): Promise<PageImage[]> => {
      if (sortState.key === "filename" && sortState.dir === "asc") return pages;
      return sortPagesBy(pages, sortState.key, sortState.dir);
    },
    [sortState, sortPagesBy],
  );

  // ---------- 入口：扫描文件夹 ----------
  /** 扫描一个或多个根目录（每个第一层子目录 = 一本），追加任务并选中第一本。 */
  const scanDirs = useCallback(
    async (dirs: string[]) => {
      if (dirs.length === 0) return;
      setBusy(true);
      try {
        const scanned: ComicTask[] = [];
        let hadError = false;
        for (const dir of dirs) {
          try {
            scanned.push(...(await scanDirectory(dir)));
          } catch (e) {
            hadError = true;
            pushToast("err", String(e));
          }
        }
        if (scanned.length === 0) {
          if (!hadError) pushToast("err", t("该目录下没有找到可打包的图片"));
          return;
        }
        // 任务标题重名检查（与已有任务及本批已确认的标题比较）：取消则放弃整批导入
        const existingTitles = tasksRef.current.map((x) => x.title);
        const chosenTitles: string[] = [];
        const resolvedTitleById = new Map<string, string>();
        for (const item of scanned) {
          const resolved = await ensureUniqueName("task", item.title, [
            ...existingTitles,
            ...chosenTitles,
          ]);
          if (resolved === null) return;
          chosenTitles.push(resolved);
          resolvedTitleById.set(item.id, resolved);
        }
        // 先记录扫描时的原始顺序，再按记住的排序偏好排列
        const prepared = await Promise.all(
          scanned.map(async (t) => ({
            ...t,
            title: resolvedTitleById.get(t.id) ?? t.title,
            chapters: [],
            pages: await applyPreferredSort(withOriginalOrder(t.pages)),
          })),
        );
        setTasks((prev) => [...prev, ...prepared]);
        setActiveId(prepared[0].id);
        pushToast("ok", t("扫描完成，新增 {{n}} 本", { n: prepared.length }));
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [pushToast, applyPreferredSort, ensureUniqueName, t],
  );

  const handleScan = useCallback(async () => {
    const dir = await pickDirectory(t("选择漫画根目录（每个子目录 = 一本）"));
    if (!dir) return;
    await scanDirs([dir]);
  }, [scanDirs, t]);

  // ---------- 入口：创建任务（选择文件夹 / 图片 → 页数预览 → 命名创建） ----------
  const openCreateTask = useCallback(() => setCreateChooserOpen(true), []);

  /** 收集一个文件夹内全部图片，打开命名弹窗。 */
  const prepareCreateFromFolder = useCallback(
    async (dir: string) => {
      setBusy(true);
      try {
        // 只扫描一次：拿到页面与页数后再弹命名窗
        const pages = await collectPages([dir]);
        setPendingCreate({
          pages,
          sourceDir: dir,
          pageCount: pages.length,
          defaultTitle: basename(dir) || t("新建任务"),
          nameHint: t("文件夹名称"),
          sourceLabel: t("文件夹：{{dir}}", { dir }),
        });
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [pushToast, t],
  );

  const handlePickCreateFolder = useCallback(async () => {
    setCreateChooserOpen(false);
    const dir = await pickDirectory(t("选择要创建任务的文件夹"));
    if (!dir) return;
    await prepareCreateFromFolder(dir);
  }, [prepareCreateFromFolder, t]);

  /** 收集一组图片，打开命名弹窗（默认名取首张图片名称）。 */
  const prepareCreateFromImages = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      setBusy(true);
      try {
        const pages = await collectPages(paths);
        const firstName = basename(paths[0] ?? "");
        setPendingCreate({
          pages,
          sourceDir: null,
          pageCount: pages.length,
          defaultTitle: fileStem(firstName) || t("新建任务"),
          nameHint: t(
            paths.length > 1 ? "第一张图片名称" : "图片名称",
          ),
          sourceLabel:
            paths.length === 1
              ? t("图片：{{name}}", { name: firstName })
              : t("已选 {{n}} 张图片（首张：{{name}}）", {
                  n: paths.length,
                  name: firstName,
                }),
        });
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [pushToast, t],
  );

  const handlePickCreateImages = useCallback(async () => {
    setCreateChooserOpen(false);
    const paths = await pickImportPaths(
      t("选择图片（可多选，第一张的名称作为默认任务名）"),
    );
    await prepareCreateFromImages(paths);
  }, [prepareCreateFromImages, t]);

  // ---------- CBZ 导入：检查预览 → 确认后解压为任务或追加到当前任务 ----------
  /** 检查所选 CBZ（只读）并打开预览弹窗；mode=append 时记录目标任务 id。 */
  const prepareCbzImport = useCallback(
    async (paths: string[], mode: "create" | "append", taskId: string | null = null) => {
      if (paths.length === 0) return;
      setBusy(true);
      try {
        const previews = await inspectCbz(paths);
        setPendingCbzImport({ mode, taskId, previews });
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [pushToast],
  );

  /** 侧栏 / 创建任务：多选 CBZ → 预览确认 → 每本导入为一个任务。 */
  const handleImportCbz = useCallback(async () => {
    const paths = await pickCbzPaths();
    await prepareCbzImport(paths, "create", null);
  }, [prepareCbzImport]);

  /** 创建任务弹窗来源「导入 CBZ 漫画包」。 */
  const handlePickCreateCbz = useCallback(async () => {
    setCreateChooserOpen(false);
    const paths = await pickCbzPaths();
    await prepareCbzImport(paths, "create", null);
  }, [prepareCbzImport]);

  // ---------- 拖拽导入：文件夹 → 扫描文件夹；图片 → 创建任务；CBZ → 导入 CBZ ----------
  /** 处理拖入的路径：目录走扫描，图片走创建任务（命名弹窗），CBZ 走导入预览，混合拖入依次处理。 */
  const dropBusyRef = useRef(false);
  const handleDropPaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      if (dropBusyRef.current || busy || pendingCreate || pendingCbzImport) {
        pushToast("err", t("正在处理中，请稍候再拖入"));
        return;
      }
      if (settingsOpen || welcomeOpen) {
        pushToast(
          "err",
          t(settingsOpen ? "请先关闭设置窗口再拖入" : "请先进入应用再拖入文件"),
        );
        return;
      }
      dropBusyRef.current = true;
      try {
        const { dirs, images, cbz } = await classifyDropPaths(paths);
        if (dirs.length === 0 && images.length === 0 && cbz.length === 0) {
          pushToast(
            "err",
            t("仅支持拖入文件夹、图片或 CBZ（jpg / png / webp / gif / bmp · .cbz）"),
          );
          return;
        }
        // 拖入即开始导入：若「创建任务」来源选择弹窗还开着，直接关掉
        setCreateChooserOpen(false);
        if (dirs.length > 0) await scanDirs(dirs);
        if (images.length > 0) await prepareCreateFromImages(images);
        if (cbz.length > 0) await prepareCbzImport(cbz, "create", null);
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        dropBusyRef.current = false;
      }
    },
    [
      busy,
      pendingCreate,
      pendingCbzImport,
      settingsOpen,
      welcomeOpen,
      scanDirs,
      prepareCreateFromImages,
      prepareCbzImport,
      pushToast,
      t,
    ],
  );

  // 事件监听只绑定一次，用 ref 持有最新的处理函数与拖拽状态
  const handleDropPathsRef = useRef(handleDropPaths);
  handleDropPathsRef.current = handleDropPaths;
  const dragActiveRef = useRef(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        const { payload } = event;
        if (payload.type === "enter") {
          dragActiveRef.current = true;
          setDragKind("unknown");
          // 依据拖入内容提示松开后的行为（文件夹 → 扫描；图片 → 创建任务；CBZ → 导入 CBZ）
          classifyDropPaths(payload.paths)
            .then((drop) => {
              if (!dragActiveRef.current) return;
              setDragKind(classifyDropKind(drop));
            })
            .catch(() => {});
        } else if (payload.type === "leave") {
          dragActiveRef.current = false;
          setDragKind(null);
        } else if (payload.type === "drop") {
          dragActiveRef.current = false;
          setDragKind(null);
          void handleDropPathsRef.current(payload.paths);
        }
      })
      .then((fn) => {
        if (disposed) void fn();
        else unlisten = fn;
      })
      .catch(() => {
        // 非 Tauri 环境（如纯浏览器预览）没有拖拽事件，忽略
      });
    return () => {
      disposed = true;
      dragActiveRef.current = false;
      unlisten?.();
    };
  }, []);

  const handleConfirmCreate = useCallback(
    async (title: string) => {
      if (!pendingCreate) return;
      const resolvedTitle = await ensureUniqueName(
        "task",
        title,
        tasksRef.current.map((x) => x.title),
      );
      if (resolvedTitle === null) return;
      setBusy(true);
      try {
        const task = await createTask(resolvedTitle, pendingCreate.pages, pendingCreate.sourceDir);
        const pages = await applyPreferredSort(withOriginalOrder(task.pages));
        const created = { ...task, pages, chapters: [] };
        setTasks((prev) => [...prev, created]);
        setActiveId(created.id);
        setPendingCreate(null);
        pushToast(
          "ok",
          t("已创建「{{title}}」，共 {{n}} 页", {
            title: created.title,
            n: created.pages.length,
          }),
        );
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [pendingCreate, ensureUniqueName, pushToast, applyPreferredSort, t],
  );

  // ---------- 任务编辑 ----------
  const updateActive = useCallback(
    (patch: Partial<ComicTask>) => {
      if (!activeId) return;
      setTasks((prev) => prev.map((t) => (t.id === activeId ? { ...t, ...patch } : t)));
    },
    [activeId],
  );

  const handlePagesChange = useCallback(
    (pages: PageImage[]) => updateActive({ pages }),
    [updateActive],
  );

  /** 重命名任务（书名，同时作为导出 CBZ 文件名）；重名时弹窗改名，不修改则自动追加后缀。 */
  const handleRenameTask = useCallback(
    (id: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      const existingNames = tasksRef.current
        .filter((x) => x.id !== id)
        .map((x) => x.title);
      void ensureUniqueName("task", trimmed, existingNames).then((resolved) => {
        if (resolved === null) return;
        setTasks((prev) =>
          prev.map((t) => (t.id === id ? { ...t, title: resolved } : t)),
        );
        pushToast("ok", t("已重命名为「{{name}}」", { name: resolved }));
      });
    },
    [ensureUniqueName, pushToast, t],
  );

  /** 重命名单页图片文件（同步重命名磁盘文件），成功后更新任务中的页面信息。 */
  const handleRenamePage = useCallback(
    async (index: number, newStem: string) => {
      if (!activeTask) return;
      const page = activeTask.pages[index];
      if (!page) return;
      try {
        const renamed = await renamePage(page.path, newStem);
        // 同一磁盘文件可能被多个任务引用：同步更新所有引用该路径的任务（页序、话归属一起改）
        setTasks((prev) =>
          prev.map((t) => {
            const referenced = t.pages.some((p) => p.path === page.path);
            const chapters = renamePathInChapters(t.chapters, page.path, renamed.path);
            if (!referenced && chapters === t.chapters) return t;
            return {
              ...t,
              pages: referenced
                ? t.pages.map((p) =>
                    p.path === page.path ? { ...renamed, origIndex: p.origIndex } : p,
                  )
                : t.pages,
              chapters,
            };
          }),
        );
        pushToast("ok", t("已重命名为「{{name}}」", { name: renamed.filename }));
      } catch (e) {
        pushToast("err", String(e));
      }
    },
    [activeTask, pushToast, t],
  );

  /**
   * 从当前任务移除一页（仅移出打包列表，不动磁盘文件）：同步移出所在话并写入回收站，
   * 提示条提供撤销（撤销时同时清除对应回收站记录）。
   */
  const handleRemovePage = useCallback(
    (index: number) => {
      if (!activeTask) return;
      const page = activeTask.pages[index];
      if (!page) return;
      const taskId = activeTask.id;
      const taskIndex = Math.max(
        0,
        tasksRef.current.findIndex((t) => t.id === taskId),
      );
      const fromChapterIndex = activeTask.chapters.findIndex((c) =>
        c.paths.includes(page.path),
      );
      const fromChapter = fromChapterIndex >= 0 ? activeTask.chapters[fromChapterIndex] : null;
      const nextPages = activeTask.pages.filter((_, i) => i !== index);
      const nextChapters = removePathsFromChapters(activeTask.chapters, [page.path]);
      updateActive({ pages: nextPages, chapters: nextChapters });

      // 写入回收站（同任务同路径去重）
      const rbId = newRecycleId("page");
      const nextRecycle = addPageDeletion(recycleRef.current, {
        task: activeTask,
        pageIndex: index,
        taskIndex,
        now: Date.now(),
        id: rbId,
      });
      recycleRef.current = nextRecycle;
      setRecycleEntries(nextRecycle);

      // 若该话因这页被删空而自动移除，提示条里说明
      const chapterGone =
        fromChapter !== null && !nextChapters.some((c) => c.id === fromChapter.id);
      const chapterHint = chapterGone && fromChapter
        ? t("，「{{names}}」已无页面自动移除", {
            names: chapterDisplayName(activeTask.chapters, fromChapter),
          })
        : "";
      const hint = `${t("，已移入回收站")}${chapterHint}`;

      pushToast("ok", t("已移除「{{name}}」{{hint}}", { name: page.filename, hint }), {
        label: t("撤销"),
        onClick: () => {
          const current = tasksRef.current;
          const target = current.find((t) => t.id === taskId);
          if (!target || target.pages.some((p) => p.path === page.path)) return;
          setTasks((prev) =>
            prev.map((t) => {
              if (t.id !== taskId || t.pages.some((p) => p.path === page.path)) return t;
              const next = [...t.pages];
              next.splice(Math.min(index, next.length), 0, page);
              let chapters = t.chapters;
              if (fromChapter) {
                const existing = chapters.find((c) => c.id === fromChapter.id);
                if (existing) {
                  if (!existing.paths.includes(page.path)) {
                    chapters = chapters.map((c) =>
                      c.id === fromChapter.id
                        ? { ...c, paths: [...c.paths, page.path] }
                        : c,
                    );
                  }
                } else {
                  // 话因删空被移除过：按原位置恢复，仅包含这一页
                  const restored: Chapter = {
                    id: fromChapter.id,
                    name: fromChapter.name,
                    paths: [page.path],
                    ...(fromChapter.autoName ? { autoName: true } : {}),
                    ...(fromChapter.numbered ? { numbered: true } : {}),
                  };
                  const at = Math.min(Math.max(0, fromChapterIndex), chapters.length);
                  chapters = [...chapters.slice(0, at), restored, ...chapters.slice(at)];
                }
              }
              return { ...t, pages: next, chapters };
            }),
          );
          // 撤销成功：同步移除对应的回收站记录，避免重复项
          const cleaned = removeRecycleEntries(recycleRef.current, [rbId]);
          recycleRef.current = cleaned;
          setRecycleEntries(cleaned);
        },
      });
    },
    [activeTask, updateActive, pushToast, t],
  );

  /**
   * 应用非破坏性裁剪到当前任务中的指定页面：只更新内存中的 PageImage.crop，不写磁盘原图；
   * 生效于缩略图、全屏预览与导出 CBZ。自动跳过 GIF，提示条提供一次撤销恢复全部页面。
   */
  const handleCropPages = useCallback(
    (paths: string[], crop: CropRect | null) => {
      if (!activeTask) return;
      const task = activeTask;
      const beforePages = task.pages;
      const target = new Set(paths);
      const { pages: nextPages, applied, skipped } = applyCropToPages(
        task.pages,
        target,
        crop,
      );
      if (applied === 0) {
        pushToast(
          "err",
          skipped > 0
            ? t("GIF 动图暂不支持裁剪，未做改动")
            : t("裁剪区域没有变化"),
        );
        return;
      }
      const nextPagesRef = nextPages;
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, pages: nextPagesRef } : t)),
      );

      const first = task.pages.find((p) => target.has(p.path)) ?? task.pages[0];
      const name = first?.filename ?? t("图片");
      const single = applied === 1;
      const base = crop
        ? single
          ? t("已裁剪「{{name}}」", { name })
          : t("已按相同区域裁剪 {{n}} 页", { n: applied })
        : single
          ? t("已恢复原图「{{name}}」", { name })
          : t("已恢复 {{n}} 页为未裁剪", { n: applied });
      const msg =
        skipped > 0
          ? t("{{base}}，跳过 {{n}} 个 GIF", { base, n: skipped })
          : base;

      pushToast("ok", msg, {
        label: t("撤销"),
        onClick: () => {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === task.id && t.pages === nextPagesRef ? { ...t, pages: beforePages } : t,
            ),
          );
        },
      });
    },
    [activeTask, pushToast, t],
  );

  /** 向当前任务追加已收集的页面（可按分组新建默认名话），整次操作支持撤销。 */
  const appendImagesToTask = useCallback(
    (task: ComicTask, incoming: PageImage[], chapterGroups: AppendChapterGroup[] = []) => {
      const plan = planAppendImages(task, incoming, chapterGroups);
      if (!plan) {
        pushToast("ok", t("所选图片已全部在页序中，已跳过重复"));
        return;
      }
      const beforePages = task.pages;
      const beforeChapters = task.chapters;
      const afterPages = plan.pages;
      const afterChapters = plan.chapters;
      setTasks((prev) =>
        prev.map((x) =>
          x.id === task.id ? { ...x, pages: afterPages, chapters: afterChapters } : x,
        ),
      );
      const base =
        plan.createdChapters > 0
          ? t("已添加 {{n}} 页并新建 {{ch}} 话", {
              n: plan.added,
              ch: plan.createdChapters,
            })
          : plan.skipped > 0
            ? t("已添加 {{n}} 页（跳过 {{dups}} 页重复图片）", {
                n: plan.added,
                dups: plan.skipped,
              })
            : t("已添加 {{n}} 页", { n: plan.added });
      const msg =
        plan.createdChapters > 0 && plan.skipped > 0
          ? `${base}${t("（跳过 {{dups}} 页重复图片）", { dups: plan.skipped })}`
          : base;
      pushToast("ok", msg, {
        label: t("撤销"),
        onClick: () => {
          setTasks((prev) =>
            prev.map((x) =>
              x.id === task.id &&
              x.pages === afterPages &&
              x.chapters === afterChapters
                ? { ...x, pages: beforePages, chapters: beforeChapters }
                : x,
            ),
          );
        },
      });
    },
    [pushToast, t],
  );

  /** 打开「添加图片」来源选择弹窗（选择图片 / 从文件夹批量添加）。 */
  const handleAddImages = useCallback(() => {
    if (!activeTask) return;
    setAddSourceOpen(true);
  }, [activeTask]);

  /** 来源「选择图片」：多选图片文件，按文件名自然排序后追加。 */
  const handlePickAddImages = useCallback(async () => {
    setAddSourceOpen(false);
    if (!activeTask) return;
    const task = activeTask;
    const paths = await pickImportPaths(t("选择要添加的漫画图片（可多选）"));
    if (paths.length === 0) return;
    setBusy(true);
    try {
      const incoming = await collectPages(paths);
      appendImagesToTask(task, incoming);
    } catch (e) {
      pushToast("err", String(e));
    } finally {
      setBusy(false);
    }
  }, [activeTask, appendImagesToTask, pushToast, t]);

  /** 来源「从文件夹添加」：多选文件夹 → 递归收集并按相对路径排序 → 打开预览确认。 */
  const handlePickAddFolder = useCallback(async () => {
    setAddSourceOpen(false);
    if (!activeTask) return;
    const dirs = await pickFolders(t("选择要添加的文件夹（可多选）"));
    if (dirs.length === 0) return;
    setBusy(true);
    try {
      const folders = await collectFolderImports(dirs);
      setPendingFolderAdd(folders);
    } catch (e) {
      pushToast("err", String(e));
    } finally {
      setBusy(false);
    }
  }, [activeTask, pushToast, t]);

  /** 确认从文件夹添加：按勾选决定是否每个第一层子文件夹各建一话。 */
  const handleConfirmFolderAdd = useCallback(
    (createChapters: boolean) => {
      const folders = pendingFolderAdd;
      setPendingFolderAdd(null);
      if (!folders || !activeTask) return;
      const incoming = folders.flatMap((f) => f.pages);
      const groups: AppendChapterGroup[] = createChapters
        ? folders.flatMap((f) =>
            f.groups.map((g) => ({ paths: g.pages.map((p) => p.path) })),
          )
        : [];
      appendImagesToTask(activeTask, incoming, groups);
    },
    [pendingFolderAdd, activeTask, appendImagesToTask],
  );

  /** 「添加图片」来源「从 CBZ 添加」：多选 CBZ → 检查预览 → 确认后解压追加到当前任务末尾。 */
  const handlePickAddCbz = useCallback(async () => {
    setAddSourceOpen(false);
    if (!activeTask) return;
    const taskId = activeTask.id;
    const paths = await pickCbzPaths();
    await prepareCbzImport(paths, "append", taskId);
  }, [activeTask, prepareCbzImport]);

  /** 确认 CBZ 导入预览：create 模式每本建任务（可按弹窗设置改名 / 加序号、按子文件夹建话并回填元数据，可选同步重命名原 CBZ）；append 模式追加页面（可撤销）。 */
  const handleConfirmCbzImport = useCallback(
    async (opts: CbzImportConfirmOptions) => {
      const pending = pendingCbzImport;
      if (!pending) return;
      const okPaths = pending.previews.filter((p) => p.ok).map((p) => p.path);
      if (okPaths.length === 0) {
        setPendingCbzImport(null);
        return;
      }
      const { createChapters, titles, renameOriginals, onConflict } = opts;
      // 新建任务时先检查每本标题是否重复（与已有任务及本批已确认标题），取消则保留导入预览弹窗
      let resolvedTitles: Record<string, string> = titles;
      if (pending.mode === "create") {
        const existingTitles = tasksRef.current.map((x) => x.title);
        const chosenTitles: string[] = [];
        const byPath: Record<string, string> = {};
        for (const preview of pending.previews) {
          if (!preview.ok) continue;
          const candidate =
            (titles[preview.path] ?? "").trim() || cbzDefaultTitle(preview);
          const resolved = await ensureUniqueName("task", candidate, [
            ...existingTitles,
            ...chosenTitles,
          ]);
          if (resolved === null) return;
          chosenTitles.push(resolved);
          byPath[preview.path] = resolved;
        }
        resolvedTitles = byPath;
      }
      setBusy(true);
      try {
        const results = await importCbz(okPaths);
        const okResults = results.filter((r) => r.ok && r.task);
        const failed = results.filter((r) => !r.ok);
        setPendingCbzImport(null);
        if (failed.length > 0) {
          pushToast(
            "err",
            t("{{n}} 个 CBZ 未导入：{{err}}", {
              n: failed.length,
              err: failed[0].error ?? t("读取失败"),
            }),
          );
        }
        if (pending.mode === "append") {
          const target = tasksRef.current.find((x) => x.id === pending.taskId);
          if (okResults.length > 0 && target) {
            const incoming = okResults.flatMap((r) => r.task!.pages);
            const groups: AppendChapterGroup[] = createChapters
              ? cbzAppendGroups(okResults)
              : [];
            appendImagesToTask(target, incoming, groups);
          }
          return;
        }
        const created: ComicTask[] = [];
        for (const r of okResults) {
          const base = r.task!;
          const pages = await applyPreferredSort(withOriginalOrder(base.pages));
          const chapters = createChapters
            ? cbzChaptersFromGroups(r.groups)
            : [];
          const title = (resolvedTitles[r.path] ?? "").trim() || base.title;
          created.push({ ...base, title, pages, chapters, sourceCbz: r.path });
        }
        if (created.length === 0) return;
        setTasks((prev) => [...prev, ...created]);
        setActiveId(created[0].id);
        pushToast(
          "ok",
          failed.length > 0
            ? t("已导入 {{n}} 本 CBZ（跳过 {{failed}} 个）", {
                n: created.length,
                failed: failed.length,
              })
            : t("已导入 {{n}} 本 CBZ", { n: created.length }),
        );
        if (!renameOriginals) return;
        const items = created
          .filter((x) => x.sourceCbz)
          .map((x) => ({ path: x.sourceCbz as string, title: x.title }));
        if (items.length === 0) return;
        const renames = await renameCbzFiles(items, onConflict);
        const renamedMap = new Map<string, string>();
        for (const r of renames) {
          if (r.renamed && r.newPath) renamedMap.set(r.path, r.newPath);
        }
        if (renamedMap.size > 0) {
          setTasks((prev) =>
            prev.map((x) => {
              const next = x.sourceCbz ? renamedMap.get(x.sourceCbz) : undefined;
              return next ? { ...x, sourceCbz: next } : x;
            }),
          );
          pushToast(
            "ok",
            t("已重命名 {{m}} 个原 CBZ 文件", { m: renamedMap.size }),
          );
        }
        const notRenamed = renames.filter(
          (r) => !r.renamed && (r.skipped || r.error),
        );
        if (notRenamed.length > 0) {
          pushToast(
            "err",
            t("{{n}} 个原 CBZ 未重命名：{{reason}}", {
              n: notRenamed.length,
              reason:
                notRenamed.find((r) => r.error)?.error ??
                t("同名文件已存在，已跳过"),
            }),
          );
        }
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [pendingCbzImport, appendImagesToTask, applyPreferredSort, ensureUniqueName, pushToast, t],
  );

  /** 按指定字段与方向重排当前任务页序。 */
  const applySort = useCallback(
    async (key: SortKey, dir: SortDir) => {
      if (!activeTask || activeTask.pages.length <= 1) return;
      setBusy(true);
      try {
        const pages = await sortPagesBy(
          withOriginalOrder(activeTask.pages),
          key,
          dir,
        );
        updateActive({ pages });
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [activeTask, sortPagesBy, updateActive, pushToast],
  );

  /** 选择排序字段：点击当前字段仅关闭菜单；切换字段重置为正序并立即重排。 */
  const handleSortSelect = useCallback(
    (key: SortKey) => {
      if (key === sortState.key) return;
      setRawSort({ key, dir: "asc" });
      void applySort(key, "asc");
    },
    [sortState.key, setRawSort, applySort],
  );

  /** 点击分段胶囊右侧箭头：立即翻转正/倒序并重排。 */
  const handleSortToggleDir = useCallback(() => {
    const dir: SortDir = sortState.dir === "asc" ? "desc" : "asc";
    setRawSort({ key: sortState.key, dir });
    void applySort(sortState.key, dir);
  }, [sortState, setRawSort, applySort]);

  /** 移除整本任务：写入回收站（保留完整快照），提示条可撤销；撤销时恢复原队列位置并清除回收站记录。 */
  const handleRemove = useCallback(
    (id: string) => {
      const index = tasks.findIndex((t) => t.id === id);
      const task = tasks[index];
      if (!task) return;
      const wasActive = id === activeId;
      const rbId = newRecycleId("task");
      const nextRecycle = addTaskDeletion(recycleRef.current, {
        task,
        taskIndex: index,
        now: Date.now(),
        id: rbId,
      });
      recycleRef.current = nextRecycle;
      setRecycleEntries(nextRecycle);
      setTasks((prev) => prev.filter((t) => t.id !== id));
      if (wasActive) {
        // 选中项被移除时切到剩余第一本（不在 setTasks 的更新函数内调用 setState）
        setActiveId(tasks.find((t) => t.id !== id)?.id ?? null);
      }
      pushToast(
        "ok",
        t("已移除任务「{{name}}」，已移入回收站", {
          name: task.title || t("未命名"),
        }),
        {
          label: t("撤销"),
          onClick: () => {
            if (tasksRef.current.some((t) => t.id === id)) return;
            setTasks((prev) => {
              if (prev.some((t) => t.id === id)) return prev;
              const at = Math.min(Math.max(0, index), prev.length);
              return [...prev.slice(0, at), task, ...prev.slice(at)];
            });
            const cleaned = removeRecycleEntries(recycleRef.current, [rbId]);
            recycleRef.current = cleaned;
            setRecycleEntries(cleaned);
            setActiveId(id);
          },
        },
      );
    },
    [activeId, tasks, pushToast, t],
  );

  /** 还原回收站记录：插回原任务原位与原话；原任务不存在则按快照重建，并自动切到目标任务。 */
  const handleRecycleRestore = useCallback(
    (ids: string[]) => {
      const curEntries = recycleRef.current;
      const selected = curEntries.filter((e) => ids.includes(e.id));
      if (selected.length === 0) return;
      const result = restoreRecycleEntries(tasksRef.current, curEntries, ids);
      if (result.removedEntryIds.length === 0) return;
      const nextRecycle = removeRecycleEntries(curEntries, result.removedEntryIds);
      tasksRef.current = result.tasks;
      recycleRef.current = nextRecycle;
      setTasks(result.tasks);
      setRecycleEntries(nextRecycle);
      if (result.targetTaskId) setActiveId(result.targetTaskId);

      const affected =
        result.tasks.find((t) => t.id === result.targetTaskId) ?? null;
      const taskTitle = affected?.title || t("未命名");
      const taskSelected = selected.filter((e) => e.kind === "task");
      const pageSelected = selected.filter((e) => e.kind === "page");
      const conflict = result.createdTasks.some((c) => c.reason === "conflict");
      const recreated = result.createdTasks.some((c) => c.reason === "missing");
      const skippedHint =
        result.skippedExisting.length > 0
          ? t("（{{n}} 页已在任务中，已跳过）", {
              n: result.skippedExisting.length,
            })
          : "";

      let text: string;
      if (result.restoredTasks > 0) {
        text = t("已还原任务「{{task}}」（{{n}} 页）", {
          task: taskTitle,
          n: result.restoredPages,
        });
        if (conflict) text += t("（同 id 任务已存在，已另建为独立任务）");
        if (skippedHint) text += skippedHint;
      } else if (result.restoredPages === 0) {
        const name =
          pageSelected[0]?.page.filename ||
          taskSelected[0]?.task.title ||
          taskTitle;
        text = t("「{{name}}」已在任务「{{task}}」中，已从回收站清除", {
          name,
          task: taskTitle,
        });
      } else {
        const name = pageSelected[0]?.page.filename || taskTitle;
        if (result.restoredPages === 1) {
          text = recreated
            ? t("已还原「{{name}}」，并重建任务「{{task}}」", {
                name,
                task: taskTitle,
              })
            : t("已还原「{{name}}」到「{{task}}」", {
                name,
                task: taskTitle,
              });
        } else {
          text = recreated
            ? t("已还原 {{n}} 页，并重建任务「{{task}}」", {
                n: result.restoredPages,
                task: taskTitle,
              })
            : t("已还原 {{n}} 页到「{{task}}」", {
                n: result.restoredPages,
                task: taskTitle,
              });
        }
        if (skippedHint) text += skippedHint;
      }
      pushToast("ok", text);
    },
    [pushToast, t],
  );

  /** 彻底删除回收站记录（仅清除记录，不动磁盘文件）。 */
  const handleRecyclePurge = useCallback(
    (ids: string[]) => {
      const cur = recycleRef.current;
      const next = removeRecycleEntries(cur, ids);
      const removed = cur.length - next.length;
      if (removed === 0) return;
      recycleRef.current = next;
      setRecycleEntries(next);
      const removedEntries = cur.filter((entry) => !next.includes(entry));
      const removablePaths = collectReferencedPagePaths([], removedEntries);
      if (removablePaths.length > 0) {
        const keepPaths = collectReferencedPagePaths(tasksRef.current, next);
        void pruneWorkspaceImports(keepPaths, removablePaths).catch(() => {});
      }
      pushToast("ok", t("已彻底删除 {{n}} 项（未改动磁盘文件）", { n: removed }));
    },
    [pushToast, t],
  );

  /** 清空回收站（仅清除记录，不动磁盘文件）。 */
  const handleRecycleClear = useCallback(() => {
    const prev = recycleRef.current;
    const count = prev.length;
    if (count === 0) return;
    recycleRef.current = [];
    setRecycleEntries([]);
    const removablePaths = collectReferencedPagePaths([], prev);
    if (removablePaths.length > 0) {
      const keepPaths = collectReferencedPagePaths(tasksRef.current);
      void pruneWorkspaceImports(keepPaths, removablePaths).catch(() => {});
    }
    pushToast(
      "ok",
      t("已清空回收站（{{n}} 项），未改动磁盘文件", { n: count }),
    );
  }, [pushToast, t]);

  const updateOptions = useCallback(
    (patch: Partial<PackOptions>) => setOptions((prev) => ({ ...prev, ...patch })),
    [],
  );

  // ---------- 打包 ----------
  /** 覆盖原 CBZ：按当前整本页序与打包选项写回导入时的原文件（先临时文件后原子替换）。 */
  const handleConfirmOverwriteCbz = useCallback(async () => {
    const task = activeTask;
    const target = task?.sourceCbz;
    setOverwriteCbzOpen(false);
    if (!task || !target) return;
    setBusy(true);
    try {
      const r = await packCbz(task, options, target);
      pushToast("ok", t("已覆盖原 CBZ：{{path}}", { path: r.outputPath }));
    } catch (e) {
      pushToast("err", String(e));
    } finally {
      setBusy(false);
    }
  }, [activeTask, options, pushToast, t]);

  const handlePackCurrent = useCallback(async () => {
    if (!activeTask || activeTask.pages.length === 0) return;
    const out = await pickSavePath(`${sanitizeFilename(activeTask.title)}.cbz`);
    if (!out) return;
    setBusy(true);
    try {
      const r = await packCbz(activeTask, options, ensureCbzExtension(out));
      pushToast("ok", t("已导出：{{path}}", { path: r.outputPath }));
    } catch (e) {
      pushToast("err", String(e));
    } finally {
      setBusy(false);
    }
  }, [activeTask, options, pushToast, t]);

  /** 批量打包：已分话的任务按话拆分（可选附带未分组另存），未分话任务整本输出。 */
  const runPackAll = useCallback(
    async (includeUnassigned: boolean) => {
      const valid = tasks.filter((t) => t.pages.length > 0);
      if (valid.length === 0) return;
      const plans = valid.map((t) =>
        planTaskExport(t, includeUnassigned, !chapterNoBookPrefix),
      );
      const drafts = plans.flatMap((p) => p.drafts);
      if (drafts.length === 0) return;
      const chapteredCount = plans.filter((p) => !p.whole).length;
      const unassignedTotal = plans.reduce((n, p) => n + p.unassignedPages, 0);
      const dir = await pickDirectory(t("选择批量输出目录"));
      if (!dir) return;
      setBusy(true);
      try {
        const rs = await packBatch(drafts, options, dir, chapterNoBookPrefix);
        if (chapteredCount > 0) {
          const tail =
            includeUnassigned && unassignedTotal > 0
              ? t("（已分话任务按话拆分，未分组页已另存）")
              : unassignedTotal > 0
                ? t("（已分话任务按话拆分，{{n}} 页未分组未导出）", {
                    n: unassignedTotal,
                  })
                : t("（已分话任务按话拆分）");
          pushToast(
            "ok",
            t("批量导出完成，共 {{n}} 个 CBZ{{tail}} → {{dir}}", {
              n: rs.length,
              tail,
              dir,
            }),
          );
        } else {
          pushToast(
            "ok",
            t("批量导出完成，共 {{n}} 本 → {{dir}}", { n: rs.length, dir }),
          );
        }
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [tasks, options, chapterNoBookPrefix, pushToast, t],
  );

  const handlePackAll = useCallback(() => {
    const valid = tasks.filter((t) => t.pages.length > 0);
    if (valid.length === 0) return;
    const needsConfirm = valid.some(
      (t) => hasUsableChapters(t.chapters) && planTaskExport(t, false).unassignedPages > 0,
    );
    if (needsConfirm) {
      setExportDialog({ kind: "batch" });
      return;
    }
    void runPackAll(false);
  }, [tasks, runPackAll]);

  // ---------- 分话打包 ----------
  /**
   * 确认后实际导出单个话：构造虚拟任务（Title 与文件名默认「书名-话名」，开启「文件名不带书名」后
   * 只用话名），弹出系统保存对话框后打包。
   */
  const exportChapterTask = useCallback(
    async (task: ComicTask, chapter: Chapter) => {
      const displayName = chapterDisplayName(task.chapters, chapter);
      const includeBookTitle = !chapterNoBookPrefix;
      const sub = buildChapterTask(task, chapter, includeBookTitle);
      if (!sub) {
        pushToast(
          "err",
          t("「{{chapter}}」没有页面，无法导出", { chapter: displayName }),
        );
        return;
      }
      const out = await pickSavePath(
        `${chapterFileStem(task.title, displayName, includeBookTitle)}.cbz`,
      );
      if (!out) return;
      setBusy(true);
      try {
        const r = await packCbz(sub, options, ensureCbzExtension(out));
        pushToast(
          "ok",
          t("已导出「{{chapter}}」：{{path}}", {
            chapter: displayName,
            path: r.outputPath,
          }),
        );
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [options, chapterNoBookPrefix, pushToast, t],
  );

  /**
   * 创建一话（由选中页组成）：从原话移出选中页、清理被移空的话，可选立即导出。
   * autoNamed 为 true 表示系统自动命名（拖拽新建/快捷新建），该话在排序后会参与自动重编号；
   * 通过弹窗输入名称创建的话视为自定义名。
   * 重名时弹出冲突弹窗：用户改名则使用新名称，不修改则自动追加后缀；取消弹窗返回 null 且不创建。
   * 返回新话 id（供分话视图拖拽新建后自动进入话名编辑）；提示条支持撤销恢复创建前的话列表。
   */
  const handleCreateChapter = useCallback(
    async (
      name: string,
      paths: string[],
      exportNow: boolean,
      autoNamed = false,
    ): Promise<string | null> => {
      if (!activeTask) return null;
      const task = activeTask;
      const rawName = name.trim() || defaultChapterName(task.chapters);
      // 会被移空自动移除的话不参与重名比较
      const existingNames = survivingChapterNamesAfterCreate(task.chapters, paths);
      const resolvedName = await ensureUniqueName("chapter", rawName, existingNames);
      if (resolvedName === null) return null;
      const beforeChapters = task.chapters;
      const isAutoNamed = autoNamed && resolvedName === rawName;
      const chapter: Chapter = {
        id: newChapterId(),
        name: resolvedName,
        paths,
        ...(isAutoNamed ? { autoName: true } : {}),
      };
      const nextChapters = addChapter(task.chapters, chapter, task.pages);
      const nextTask: ComicTask = { ...task, chapters: nextChapters };
      // 被移空而自动删除的原话
      const removedNames = task.chapters
        .filter((c) => !nextChapters.some((n) => n.id === c.id))
        .map((c) => chapterDisplayName(task.chapters, c));
      setTasks((prev) => prev.map((t) => (t.id === task.id ? nextTask : t)));
      const saved = nextChapters.find((c) => c.id === chapter.id) ?? chapter;
      const savedDisplayName = chapterDisplayName(nextChapters, saved);
      let msg =
        saved.paths.length === 0
          ? t("已新建空话「{{name}}」", { name: savedDisplayName })
          : t("已创建「{{name}}」（{{n}} 页）", {
              name: savedDisplayName,
              n: saved.paths.length,
            });
      if (removedNames.length > 0) {
        msg += t("，原「{{names}}」已无页面自动移除", {
          names: removedNames.join("」「"),
        });
      }
      pushToast("ok", msg, {
        label: t("撤销"),
        onClick: () => {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === task.id && t.chapters === nextChapters
                ? { ...t, chapters: beforeChapters }
                : t,
            ),
          );
        },
      });
      if (exportNow) {
        if (saved.paths.length === 0) {
          pushToast(
            "err",
            t("「{{chapter}}」没有页面，无法导出", { chapter: savedDisplayName }),
          );
        } else {
          // 与其它导出入口一致：先弹确认弹窗（可选不带书名、预览文件名）
          setExportDialog({ kind: "chapter", chapterId: saved.id });
        }
      }
      return chapter.id;
    },
    [activeTask, ensureUniqueName, pushToast, t],
  );

  /**
   * 分话视图拖拽调整归属：移动后提示条支持撤销，恢复操作前的话列表与整本页序
   * （含被移空自动移除的话）。nextPages 用于跨话拖到页缩略图时同时调整页序。
   */
  const handleMoveChapterPages = useCallback(
    (paths: string[], target: ChapterMoveTarget, nextPages?: PageImage[]) => {
      if (!activeTask) return;
      const task = activeTask;
      const before = task.chapters;
      const beforePages = task.pages;
      const result = movePagesBetweenChapters(before, task.pages, paths, target);
      if (result.movedPaths.length === 0) return;
      const appliedPages = nextPages ?? task.pages;
      const nextTask: ComicTask = {
        ...task,
        chapters: result.chapters,
        pages: appliedPages,
      };
      setTasks((prev) => prev.map((t) => (t.id === task.id ? nextTask : t)));

      const count = result.movedPaths.length;
      const targetChapter =
        target.type === "chapter"
          ? result.chapters.find((c) => c.id === target.id)
          : undefined;
      const base =
        target.type === "chapter"
          ? t("已将 {{n}} 页移入「{{name}}」", {
              n: count,
              name: targetChapter
                ? chapterDisplayName(result.chapters, targetChapter)
                : result.targetName ?? "",
            })
          : t("已将 {{n}} 页移出话，变为未分组", { n: count });
      const removed = result.removed.map((r) =>
        chapterDisplayName(before, r.chapter),
      );
      const msg =
        removed.length > 0
          ? base +
            t("，「{{names}}」已无页面自动移除", {
              names: removed.join("」「"),
            })
          : base;
      pushToast("ok", msg, {
        label: t("撤销"),
        onClick: () => {
          setTasks((prev) =>
            prev.map((t) => {
              if (t.id !== task.id || t.chapters !== nextTask.chapters) return t;
              return { ...t, chapters: before, pages: beforePages };
            }),
          );
        },
      });
    },
    [activeTask, pushToast, t],
  );

  /**
   * 话排序（拖拽手柄或右键上移/下移）：调整话在列表中的顺序，并仅对未改名的默认名话
   * 按出现顺序自动重编号（跳过自定义名话）；排序与改名合并为一次更新，提示条支持撤销。
   */
  const handleReorderChapters = useCallback(
    (activeId: string, overId: string) => {
      if (!activeTask) return;
      const task = activeTask;
      const before = task.chapters;
      const reordered = reorderChapters(before, activeId, overId);
      if (!reordered) return;
      const { chapters: nextChapters, renamedCount } = renumberAutoChapters(reordered);
      if (renamedCount === 0 && nextChapters === before) return;
      const nextTask: ComicTask = { ...task, chapters: nextChapters };
      setTasks((prev) => prev.map((t) => (t.id === task.id ? nextTask : t)));
      const msg =
        renamedCount > 0
          ? t("已调整话顺序，并自动重命名 {{n}} 个默认话", { n: renamedCount })
          : t("已调整话顺序");
      pushToast("ok", msg, {
        label: t("撤销"),
        onClick: () => {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === task.id && t.chapters === nextChapters
                ? { ...t, chapters: before }
                : t,
            ),
          );
        },
      });
    },
    [activeTask, pushToast, t],
  );

  /**
   * 按名称整理话顺序（自然排序 / 倒序可切换）：仅调整话顺序，并对未改名的默认名话
   * 按新顺序自动重编号（跳过自定义名话）；提示条支持一次撤销恢复操作前的话列表。
   */
  const handleSortChaptersByName = useCallback(
    (dir: "asc" | "desc") => {
      if (!activeTask) return;
      const task = activeTask;
      const before = task.chapters;
      const sorted = sortChaptersByName(before, dir);
      if (!sorted) return;
      const { chapters: nextChapters, renamedCount } = renumberAutoChapters(sorted);
      const nextTask: ComicTask = { ...task, chapters: nextChapters };
      setTasks((prev) => prev.map((t) => (t.id === task.id ? nextTask : t)));
      pushToast(
        "ok",
        renamedCount > 0
          ? t("已按名称整理 {{n}} 话，并自动重命名 {{m}} 个默认话", {
              n: sorted.length,
              m: renamedCount,
            })
          : t("已按名称整理 {{n}} 话", { n: sorted.length }),
        {
          label: t("撤销"),
          onClick: () => {
            setTasks((prev) =>
              prev.map((t) =>
                t.id === task.id && t.chapters === nextChapters
                  ? { ...t, chapters: before }
                  : t,
              ),
            );
          },
        },
      );
    },
    [activeTask, pushToast, t],
  );

  const handleRenameChapter = useCallback(
    (id: string, name: string) => {
      if (!activeTask) return;
      const trimmed = name.trim();
      const chapter = activeTask.chapters.find((c) => c.id === id);
      if (!chapter || !trimmed || chapter.name === trimmed) return;
      const taskId = activeTask.id;
      const existingNames = activeTask.chapters
        .filter((c) => c.id !== id)
        .map((c) => c.name);
      void ensureUniqueName("chapter", trimmed, existingNames).then((resolved) => {
        if (resolved === null) return;
        const latest = tasksRef.current.find((t) => t.id === taskId) ?? activeTask;
        const nextChapters = renameChapter(latest.chapters, id, resolved);
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? { ...t, chapters: renameChapter(t.chapters, id, resolved) }
              : t,
          ),
        );
        const updated = nextChapters.find((c) => c.id === id);
        pushToast(
          "ok",
          t("已重命名为「{{name}}」", {
            name: updated ? chapterDisplayName(nextChapters, updated) : resolved,
          }),
        );
      });
    },
    [activeTask, ensureUniqueName, pushToast, t],
  );

  /**
   * 合并若干话到目标话（保留目标话位置与 id，页面按整本页序合并，移除被合并话）；
   * 话名已由弹窗完成重名检查；提示条支持撤销恢复合并前的话列表。
   */
  const handleMergeChapters = useCallback(
    (targetId: string, sourceIds: string[], name: string) => {
      if (!activeTask) return;
      const task = activeTask;
      const before = task.chapters;
      const nextChapters = mergeChapters(before, task.pages, targetId, sourceIds, name);
      if (!nextChapters) return;
      const nextTask: ComicTask = { ...task, chapters: nextChapters };
      setTasks((prev) => prev.map((t) => (t.id === task.id ? nextTask : t)));
      const merged = nextChapters.find((c) => c.id === targetId);
      if (!merged) return;
      const mergedIds = new Set(sourceIds.filter((id) => id !== targetId));
      mergedIds.add(targetId);
      const mergedCount = before.filter((c) => mergedIds.has(c.id)).length;
      pushToast(
        "ok",
        t("已合并 {{n}} 话为「{{name}}」（共 {{pages}} 页）", {
          n: mergedCount,
          name: chapterDisplayName(nextChapters, merged),
          pages: pagesOfChapter(task.pages, merged).length,
        }),
        {
          label: t("撤销"),
          onClick: () => {
            setTasks((prev) =>
              prev.map((t) =>
                t.id === task.id && t.chapters === nextChapters
                  ? { ...t, chapters: before }
                  : t,
              ),
            );
          },
        },
      );
    },
    [activeTask, pushToast, t],
  );

  /**
   * 按当前排序为全部话添加或移除序号前缀（只改展示前缀、不改原名）；
   * 提示条支持一次撤销恢复操作前的话列表。
   */
  const handleSetChapterNumbering = useCallback(
    (enabled: boolean) => {
      if (!activeTask) return;
      const task = activeTask;
      const before = task.chapters;
      const result = setChapterNumbering(before, enabled);
      if (result.changedCount === 0) return;
      const nextTask: ComicTask = { ...task, chapters: result.chapters };
      setTasks((prev) => prev.map((t) => (t.id === task.id ? nextTask : t)));
      pushToast(
        "ok",
        enabled
          ? t("已按排序为 {{n}} 个话添加序号前缀", { n: result.chapters.length })
          : t("已移除 {{n}} 个话的序号前缀", { n: result.changedCount }),
        {
          label: t("撤销"),
          onClick: () => {
            setTasks((prev) =>
              prev.map((t) =>
                t.id === task.id && t.chapters === result.chapters
                  ? { ...t, chapters: before }
                  : t,
              ),
            );
          },
        },
      );
    },
    [activeTask, pushToast, t],
  );

  /** 删除一话（页面保留为未分组），提示条支持撤销（按原位置恢复，仅恢复仍在页序中的页）。 */
  const handleRemoveChapter = useCallback(
    (id: string) => {
      if (!activeTask) return;
      const chapter = activeTask.chapters.find((c) => c.id === id);
      if (!chapter) return;
      const taskId = activeTask.id;
      const chapterIndex = activeTask.chapters.findIndex((c) => c.id === id);
      const displayName = chapterDisplayName(activeTask.chapters, chapter);
      updateActive({ chapters: removeChapterFromList(activeTask.chapters, id) });
      pushToast(
        "ok",
        chapter.paths.length === 0
          ? t("已删除空话「{{name}}」", { name: displayName })
          : t("已删除「{{name}}」，{{n}} 页已变为未分组", {
              name: displayName,
              n: chapter.paths.length,
            }),
        {
          label: t("撤销"),
          onClick: () => {
            setTasks((prev) =>
              prev.map((t) => {
                if (t.id !== taskId || t.chapters.some((c) => c.id === id)) return t;
                const alive = new Set(t.pages.map((p) => p.path));
                const paths = chapter.paths.filter((p) => alive.has(p));
                // 空话允许原样恢复；有页的话在页全部不存在时无法恢复
                if (chapter.paths.length > 0 && paths.length === 0) return t;
                const next = [...t.chapters];
                next.splice(Math.min(chapterIndex, next.length), 0, { ...chapter, paths });
                return { ...t, chapters: next };
              }),
            );
          },
        },
      );
    },
    [activeTask, updateActive, pushToast, t],
  );

  /** 点击「导出本话」：先打开确认弹窗（可选「文件名不带书名」并预览文件名），确认后再选保存位置。 */
  const handleExportChapter = useCallback(
    (id: string) => {
      if (!activeTask || busy) return;
      const chapter = activeTask.chapters.find((c) => c.id === id);
      if (!chapter) return;
      if (pagesOfChapter(activeTask.pages, chapter).length === 0) {
        pushToast(
          "err",
          t("「{{chapter}}」没有页面，无法导出", {
            chapter: chapterDisplayName(activeTask.chapters, chapter),
          }),
        );
        return;
      }
      setExportDialog({ kind: "chapter", chapterId: id });
    },
    [activeTask, busy, pushToast, t],
  );

  /** 按话导出全部（可选把未分组页另存；开启「文件名不带书名」后文件名与包内标题都只用话名）。 */
  const exportAllChapters = useCallback(
    async (task: ComicTask, includeUnassigned: boolean) => {
      const plan = planTaskExport(task, includeUnassigned, !chapterNoBookPrefix);
      if (plan.chapterCount === 0) {
        pushToast(
          "err",
          t("还没有可分话导出的页面，请先选择页面打包为 1 话"),
        );
        return;
      }
      const dir = await pickDirectory(t("选择分话输出目录"));
      if (!dir) return;
      setBusy(true);
      try {
        const rs = await packBatch(
          plan.drafts,
          options,
          dir,
          chapterNoBookPrefix,
        );
        let msg: string;
        if (includeUnassigned && plan.unassignedPages > 0) {
          msg = t(
            "已导出 {{chapters}} 话 + 未分组（{{pages}} 页），共 {{files}} 个 CBZ → {{dir}}",
            {
              chapters: plan.chapterCount,
              pages: plan.unassignedPages,
              files: rs.length,
              dir,
            },
          );
        } else if (plan.unassignedPages > 0) {
          msg = t("已导出 {{chapters}} 话 → {{dir}}（另有 {{pages}} 页未分话，未导出）", {
            chapters: plan.chapterCount,
            dir,
            pages: plan.unassignedPages,
          });
        } else {
          msg = t("已导出 {{chapters}} 话 → {{dir}}", {
            chapters: plan.chapterCount,
            dir,
          });
        }
        pushToast("ok", msg);
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [options, chapterNoBookPrefix, pushToast, t],
  );

  /**
   * 统一入口：当前任务按话导出；无论是否有未分组页都先弹确认弹窗，
   * 便于当场切换「文件名不带书名」、预览最终文件名并处理未分组页。
   */
  const handleRequestExportAllChapters = useCallback(() => {
    if (!activeTask) return;
    if (!hasUsableChapters(activeTask.chapters)) {
      pushToast(
        "err",
        t("还没有可分话导出的页面，请先选择页面打包为 1 话"),
      );
      return;
    }
    const plan = planTaskExport(activeTask, false);
    if (plan.chapterCount === 0) {
      pushToast(
        "err",
        t("还没有可分话导出的页面，请先选择页面打包为 1 话"),
      );
      return;
    }
    setExportDialog({ kind: "current" });
  }, [activeTask, pushToast, t]);

  // 切换任务时关闭仅属于旧任务的单话确认弹窗（其余弹窗沿用各自条件渲染）
  useEffect(() => {
    setExportDialog((d) => (d?.kind === "chapter" ? null : d));
  }, [activeTaskId]);

  /** 底部主按钮：未分话（或仅有空话）整本打包；有可用分话按话导出。 */
  const handleFooterPrimary = useCallback(() => {
    if (!activeTask || activeTask.pages.length === 0) return;
    if (!hasUsableChapters(activeTask.chapters)) {
      void handlePackCurrent();
      return;
    }
    handleRequestExportAllChapters();
  }, [activeTask, handlePackCurrent, handleRequestExportAllChapters]);

  // 弹窗展示用的实时统计
  const currentExportPlan =
    exportDialog?.kind === "current" && activeTask && hasUsableChapters(activeTask.chapters)
      ? planTaskExport(activeTask, false, !chapterNoBookPrefix)
      : null;
  // 当前任务首个可导出话的最终文件名示例（与真实导出共用 chapterFileStem / unassignedFileStem）
  const currentPreviewChapter =
    activeTask?.chapters.find(
      (c) => pagesOfChapter(activeTask.pages, c).length > 0,
    ) ?? null;
  const currentFilenamePreview =
    activeTask && currentPreviewChapter
      ? `${chapterFileStem(
          activeTask.title,
          chapterDisplayName(activeTask.chapters, currentPreviewChapter),
          !chapterNoBookPrefix,
        )}.cbz`
      : "";
  const currentExtraPreview =
    activeTask && currentExportPlan && currentExportPlan.unassignedPages > 0
      ? `${unassignedFileStem(activeTask.title, !chapterNoBookPrefix)}.cbz`
      : undefined;
  // 单话导出确认弹窗的实时信息（话被删除或为空时自动关闭）
  const chapterExportInfo = useMemo(() => {
    if (exportDialog?.kind !== "chapter" || !activeTask) return null;
    const chapter = activeTask.chapters.find(
      (c) => c.id === exportDialog.chapterId,
    );
    if (!chapter) return null;
    const pages = pagesOfChapter(activeTask.pages, chapter).length;
    if (pages === 0) return null;
    const displayName = chapterDisplayName(activeTask.chapters, chapter);
    return {
      chapter,
      displayName,
      pages,
      filename: `${chapterFileStem(
        activeTask.title,
        displayName,
        !chapterNoBookPrefix,
      )}.cbz`,
    };
  }, [exportDialog, activeTask, chapterNoBookPrefix]);
  const batchExportInfo = useMemo(() => {
    if (exportDialog?.kind !== "batch") return null;
    const valid = tasks.filter((t) => t.pages.length > 0);
    const chaptered = valid.filter((t) => hasUsableChapters(t.chapters));
    const unassigned = chaptered.reduce(
      (n, t) => n + planTaskExport(t, false, !chapterNoBookPrefix).unassignedPages,
      0,
    );
    let filenamePreview = "";
    for (const t of chaptered) {
      const ch = t.chapters.find(
        (c) => pagesOfChapter(t.pages, c).length > 0,
      );
      if (ch) {
        filenamePreview = `${chapterFileStem(
          t.title,
          chapterDisplayName(t.chapters, ch),
          !chapterNoBookPrefix,
        )}.cbz`;
        break;
      }
    }
    return { chapteredCount: chaptered.length, unassigned, filenamePreview };
  }, [exportDialog, tasks, chapterNoBookPrefix]);

  const openExternal = useCallback(
    (url: string) => {
      openUrl(url).catch((e) => pushToast("err", String(e)));
    },
    [pushToast],
  );

  return (
    <div className="app">
      <TitleBar onCloseRequest={requestClose} />
      <div className="app-body">
        <Sidebar
          tasks={tasks}
          activeId={activeId}
          busy={busy}
          collapsed={sidebarCollapsed}
          onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
          onSelect={setActiveId}
          onRenameTask={handleRenameTask}
          onScan={handleScan}
          onCreateTask={openCreateTask}
          onImportCbz={handleImportCbz}
          onRemove={handleRemove}
          recycleCount={recycleEntries.length}
          onOpenRecycle={() => setRecycleOpen(true)}
        />

        <main className="main">
          {activeTask ? (
            <TaskEditor
              task={activeTask}
              options={options}
              viewMode={viewMode}
              renderLimit={renderLimit}
              busy={busy}
              sortState={sortState}
              onViewModeChange={setViewMode}
              onChange={updateActive}
              onPagesChange={handlePagesChange}
              onSortSelect={handleSortSelect}
              onSortToggleDir={handleSortToggleDir}
              onAddImages={handleAddImages}
              onRemovePage={handleRemovePage}
              onRenamePage={handleRenamePage}
              onOptionsChange={updateOptions}
              onCreateChapter={handleCreateChapter}
              onMoveChapterPages={handleMoveChapterPages}
              onReorderChapters={handleReorderChapters}
              onSortChaptersByName={handleSortChaptersByName}
              onSetChapterNumbering={handleSetChapterNumbering}
              onCropPages={handleCropPages}
              onRenameChapter={handleRenameChapter}
              onRemoveChapter={handleRemoveChapter}
              onExportChapter={handleExportChapter}
              onExportAllChapters={handleRequestExportAllChapters}
              onMergeChapters={handleMergeChapters}
              onToast={pushToast}
              chapterViewerScope={chapterViewerScope}
              chapterNoBookPrefix={chapterNoBookPrefix}
              onToggleChapterNoBookPrefix={toggleChapterNoBookPrefix}
            />
          ) : (
            <EmptyState onScan={handleScan} onCreateTask={openCreateTask} />
          )}
        </main>
      </div>

      <footer className="footer-bar">
        <button
          className="btn btn-ghost btn-sm footer-settings"
          onClick={() => openSettings("appearance")}
          title={updater.hasUpdateBadge ? t("设置（有新版本可用）") : t("设置")}
          aria-label={
            updater.hasUpdateBadge ? t("设置，有新版本可用") : t("设置")
          }
        >
          <GearIcon size={14} />
          {t("设置")}
          {updater.hasUpdateBadge && <span className="settings-badge" aria-hidden="true" />}
        </button>
        <span className="summary">
          <Trans
            i18nKey="共 <b>{{books}}</b> 本 · <b>{{pages}}</b> 页"
            values={{ books: tasks.length, pages: totalPages }}
            components={{ b: <b /> }}
          />
        </span>
        <span className="spacer" />
        <button
          className="btn btn-ghost"
          onClick={handlePackAll}
          disabled={busy || tasks.length === 0}
        >
          {busy ? t("处理中…") : t("批量打包全部")}
        </button>
        {activeTask?.sourceCbz && (
          <button
            className="btn btn-ghost"
            onClick={() => setOverwriteCbzOpen(true)}
            disabled={busy || activeTask.pages.length === 0}
            title={t("忽略分话，把当前任务的全部页面写回导入时的原 CBZ")}
          >
            {t("覆盖原 CBZ")}
          </button>
        )}
        {activeTask && hasUsableChapters(activeTask.chapters) ? (
          <>
            <button
              type="button"
              className={`btn btn-ghost btn-sm cv-no-book-btn${chapterNoBookPrefix ? " active" : ""}`}
              onClick={toggleChapterNoBookPrefix}
              aria-pressed={chapterNoBookPrefix}
              disabled={busy}
              title={
                chapterNoBookPrefix
                  ? t("当前分话导出不带书名前缀：文件名为「话名.cbz」，包内标题同为话名（未分组另存为「未分组.cbz」）；点击恢复带书名")
                  : t("开启后分话导出不带书名前缀：直接以「话名.cbz」导出，包内标题与未分组另存也只保留话名")
              }
            >
              {t("文件名不带书名")}
            </button>
            <button
              className="btn btn-ghost"
              onClick={handlePackCurrent}
              disabled={busy || activeTask.pages.length === 0}
              title={t("忽略分话，把当前任务的全部页面整本打包为一个 CBZ")}
            >
              {busy ? t("处理中…") : t("整本打包")}
            </button>
            <button
              className="btn btn-primary"
              onClick={handleFooterPrimary}
              disabled={busy || activeTask.pages.length === 0}
              title={t("按话分别导出为 CBZ（导出前确认文件名与未分组页）")}
            >
              {busy
                ? t("处理中…")
                : t("导出全部话（{{n}} 话）", {
                    n: countUsableChapters(activeTask.chapters),
                  })}
            </button>
          </>
        ) : (
          <button
            className="btn btn-primary"
            onClick={handleFooterPrimary}
            disabled={busy || !activeTask || activeTask.pages.length === 0}
          >
            {busy ? t("处理中…") : t("打包当前为 CBZ")}
          </button>
        )}
      </footer>

      <RecycleBinDialog
        open={recycleOpen}
        entries={recycleEntries}
        tasks={tasks}
        onClose={() => setRecycleOpen(false)}
        onRestore={handleRecycleRestore}
        onPurge={handleRecyclePurge}
        onClearAll={handleRecycleClear}
      />

      <StartupUpdateDialog
        open={startupPromptVisible && !welcomeOpen}
        state={updater.state}
        taskCount={tasks.length}
        onDownload={handleUpdateDownload}
        onInstall={() => void handleUpdateInstall()}
        onRelaunch={() => void handleUpdateRelaunch()}
        onLater={dismissStartupPrompt}
        onOpenSettings={() => {
          dismissStartupPrompt();
          openSettings("update");
        }}
        onOpenReleases={() => openExternal(GITHUB_RELEASES)}
      />

      <WelcomeDialog
        open={welcomeOpen}
        onClose={() => setWelcomeOpen(false)}
        onOpenIssues={() => openExternal(GITHUB_ISSUES)}
        onOpenDisclaimer={() => openExternal(GITHUB_DISCLAIMER)}
      />

      <ExitConfirmDialog
        open={exitDialogOpen}
        taskCount={tasks.length}
        onCancel={() => setExitDialogOpen(false)}
        onChoose={handleExitChoose}
      />

      <FilesRemovedDialog
        open={filesRemovedOpen}
        autoQuitSeconds={4}
        onQuit={quitNow}
      />

      <SettingsModal
        open={settingsOpen}
        initialPage={settingsPage}
        onClose={closeSettings}
        appearance={appearance}
        renderLimit={renderLimit}
        onRenderLimitChange={handleRenderLimitChange}
        closeAction={closeAction}
        onCloseActionChange={setCloseAction}
        updateState={updater.state}
        onCheckUpdate={() => void updater.checkNow()}
        onDownloadUpdate={handleUpdateDownload}
        onInstallUpdate={() => void handleUpdateInstall()}
        onRelaunch={() => void handleUpdateRelaunch()}
        taskCount={tasks.length}
        workspaceAutoSave={workspaceAutoSave}
        onWorkspaceAutoSaveChange={handleWorkspaceAutoSaveChange}
        workspaceSavedAt={workspaceSavedAt}
        onClearSavedWorkspace={handleClearSavedWorkspace}
        onOpenReleases={() => openExternal(GITHUB_RELEASES)}
        onOpenRepo={() => openExternal(GITHUB_REPO)}
        onOpenDisclaimer={() => openExternal(GITHUB_DISCLAIMER)}
        chapterViewerScope={chapterViewerScope}
        onChapterViewerScopeChange={setChapterViewerScope}
      />

      <CreateSourceDialog
        open={createChooserOpen}
        onClose={() => setCreateChooserOpen(false)}
        onPickFolder={handlePickCreateFolder}
        onPickImages={handlePickCreateImages}
        onPickCbz={handlePickCreateCbz}
      />

      <AddSourceDialog
        open={addSourceOpen}
        onClose={() => setAddSourceOpen(false)}
        onPickImages={handlePickAddImages}
        onPickFolder={handlePickAddFolder}
        onPickCbz={handlePickAddCbz}
      />

      {pendingCbzImport && (
        <CbzImportPreviewDialog
          previews={pendingCbzImport.previews}
          mode={pendingCbzImport.mode}
          busy={busy}
          onCancel={() => setPendingCbzImport(null)}
          onConfirm={handleConfirmCbzImport}
        />
      )}

      {overwriteCbzOpen && activeTask?.sourceCbz && (
        <CbzOverwriteDialog
          path={activeTask.sourceCbz}
          busy={busy}
          onCancel={() => setOverwriteCbzOpen(false)}
          onConfirm={handleConfirmOverwriteCbz}
        />
      )}

      {pendingFolderAdd && (
        <FolderAddPreviewDialog
          folders={pendingFolderAdd}
          busy={busy}
          onCancel={() => setPendingFolderAdd(null)}
          onConfirm={handleConfirmFolderAdd}
        />
      )}

      {exportDialog?.kind === "current" && activeTask && currentExportPlan && (
        <ExportChapterDialog
          title={t("导出全部话")}
          message={
            currentExportPlan.unassignedPages > 0
              ? t(
                  "「{{title}}」已分 {{chapters}} 话，另有 {{pages}} 页未分组，按话导出时不会包含在这些话中。",
                  {
                    title: activeTask.title,
                    chapters: currentExportPlan.chapterCount,
                    pages: currentExportPlan.unassignedPages,
                  },
                )
              : t(
                  "「{{title}}」已分 {{chapters}} 话，将按话分别导出（共 {{pages}} 页）。",
                  {
                    title: activeTask.title,
                    chapters: currentExportPlan.chapterCount,
                    pages: activeTask.pages.length,
                  },
                )
          }
          hint={
            currentExportPlan.unassignedPages > 0
              ? chapterNoBookPrefix
                ? t(
                    "每话直接以话名输出为「话名.cbz」（不带书名）；也可将未分组页另存为「未分组.cbz」。之后仍可用底部「整本打包」导出全部页面。",
                  )
                : t(
                    "每话输出为「书名-话名.cbz」；也可将未分组页另存为「{{stem}}-未分组.cbz」。之后仍可用底部「整本打包」导出全部页面。",
                    { stem: sanitizeFilename(activeTask.title) },
                  )
              : chapterNoBookPrefix
                ? t(
                    "每话直接以话名输出为「话名.cbz」（不带书名），包内标题只保留话名。之后仍可用底部「整本打包」导出全部页面。",
                  )
                : t(
                    "每话输出为「书名-话名.cbz」，包内标题同步保留书名。之后仍可用底部「整本打包」导出全部页面。",
                  )
          }
          onlyLabel={
            currentExportPlan.unassignedPages > 0
              ? t("仅导出分话")
              : t("导出全部话")
          }
          includeLabel={
            currentExportPlan.unassignedPages > 0 ? t("未分组另存") : undefined
          }
          noBookPrefix={chapterNoBookPrefix}
          onToggleNoBookPrefix={setChapterNoBookPrefixWithNotice}
          filenamePreview={currentFilenamePreview}
          extraPreview={currentExtraPreview}
          busy={busy}
          onCancel={() => setExportDialog(null)}
          onConfirm={(include) => {
            const task = activeTask;
            setExportDialog(null);
            void exportAllChapters(task, include);
          }}
        />
      )}

      {exportDialog?.kind === "chapter" && activeTask && chapterExportInfo && (
        <ExportChapterDialog
          title={t("导出本话")}
          message={t("将导出「{{chapter}}」（共 {{pages}} 页）。", {
            chapter: chapterExportInfo.displayName,
            pages: chapterExportInfo.pages,
          })}
          hint={t(
            "仅导出这一话的页面；其他话与未分组页不会包含在内。之后仍可用底部「整本打包」导出全部页面。",
          )}
          onlyLabel={t("导出本话")}
          noBookPrefix={chapterNoBookPrefix}
          onToggleNoBookPrefix={setChapterNoBookPrefixWithNotice}
          filenamePreview={chapterExportInfo.filename}
          busy={busy}
          onCancel={() => setExportDialog(null)}
          onConfirm={() => {
            const task = activeTask;
            const chapter = chapterExportInfo.chapter;
            setExportDialog(null);
            void exportChapterTask(task, chapter);
          }}
        />
      )}

      {exportDialog?.kind === "batch" && batchExportInfo && (
        <ExportChapterDialog
          title={t("批量打包全部")}
          message={t(
            "其中 {{books}} 本已分话的任务共有 {{pages}} 页未分组，按话导出时不会包含；未分话的任务仍整本输出。",
            {
              books: batchExportInfo.chapteredCount,
              pages: batchExportInfo.unassigned,
            },
          )}
          hint={
            chapterNoBookPrefix
              ? t(
                  "已分话任务每话直接以话名输出「话名.cbz」（不带书名，自动避开已有同名文件）；选择另存后，每本含未分组页的书会额外输出「未分组.cbz」。",
                )
              : t(
                  "已分话任务每话输出「书名-话名.cbz」；选择另存后，每本含未分组页的书会额外输出「书名-未分组.cbz」。",
                )
          }
          onlyLabel={t("忽略未分组页")}
          includeLabel={t("未分组页一并另存")}
          noBookPrefix={chapterNoBookPrefix}
          onToggleNoBookPrefix={setChapterNoBookPrefixWithNotice}
          filenamePreview={batchExportInfo.filenamePreview}
          busy={busy}
          onCancel={() => setExportDialog(null)}
          onConfirm={(include) => {
            setExportDialog(null);
            void runPackAll(include);
          }}
        />
      )}

      {pendingCreate && (
        <TaskNameDialog
          preview={pendingCreate}
          busy={busy}
          onCancel={() => setPendingCreate(null)}
          onConfirm={handleConfirmCreate}
        />
      )}

      {nameConflict && (
        <NameConflictDialog
          kind={nameConflict.kind}
          initialName={nameConflict.name}
          existingNames={nameConflict.existingNames}
          onCancel={() => finishNameConflict(null)}
          onConfirm={(finalName) => finishNameConflict(finalName)}
        />
      )}

      <div className="toast-wrap">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <span className="toast-text">
              {t.kind === "ok" ? "✓" : "⚠"} {t.text}
            </span>
            {t.action && t.actionLabel && (
              <button
                className="toast-action"
                onClick={() => {
                  t.action?.();
                  setToasts((list) => list.filter((x) => x.id !== t.id));
                }}
              >
                {t.actionLabel}
              </button>
            )}
          </div>
        ))}
      </div>

      {dragKind && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-frame">
            <span className="drop-icon">
              {dragKind === "images" || dragKind === "other" ? (
                <ImageIcon size={30} />
              ) : dragKind === "cbz" ? (
                <ArchiveIcon size={30} />
              ) : (
                <ScanIcon size={30} />
              )}
            </span>
            <span className="drop-title">{t(DROP_HINTS[dragKind].title)}</span>
            <span className="drop-desc">{t(DROP_HINTS[dragKind].desc)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
