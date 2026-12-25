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
import {
  CreateSourceDialog,
  TaskNameDialog,
  type CreatePreview,
} from "@/components/CreateTaskDialog";
import {
  AddSourceDialog,
  FolderAddPreviewDialog,
} from "@/components/AddImagesDialog";
import { GearIcon, ImageIcon, ScanIcon } from "@/components/Icons";
import {
  DEFAULT_SORT,
  isValidSortState,
  type SortDir,
  type SortKey,
  type SortState,
} from "@/components/SortMenu";
import {
  classifyDropPaths,
  collectFolderImports,
  collectPages,
  createTask,
  hideToTray,
  packBatch,
  packCbz,
  pickDirectory,
  pickFolders,
  pickImportPaths,
  pickSavePath,
  quitApp,
  renamePage,
  scanDirectory,
  setTrayMenu,
  sortPages,
  type FolderImport,
} from "@/lib/api";
import { planAppendImages, type AppendChapterGroup } from "@/lib/addImages";
import {
  addChapter,
  buildChapterTask,
  chapterFileStem,
  countUsableChapters,
  defaultChapterName,
  hasUsableChapters,
  movePagesBetweenChapters,
  newChapterId,
  planTaskExport,
  removeChapter as removeChapterFromList,
  removePathsFromChapters,
  renameChapter,
  renamePathInChapters,
  renumberAutoChapters,
  reorderChapters,
  type ChapterMoveTarget,
} from "@/lib/chapters";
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

/** 拖拽悬停遮罩的类型：按拖入内容提示松开后将触发的行为。 */
type DragKind = "unknown" | "folder" | "images" | "mixed" | "other";

const DROP_HINTS: Record<DragKind, { title: TKey; desc: TKey }> = {
  unknown: {
    title: "松开以导入",
    desc: "文件夹按「扫描文件夹」处理，图片将新建任务",
  },
  folder: {
    title: "松开以扫描文件夹",
    desc: "每个第一层子目录自动成为一本，批量打包",
  },
  images: {
    title: "松开以创建任务",
    desc: "把图片合并为一本，松开后可确认任务名",
  },
  mixed: {
    title: "松开以导入",
    desc: "文件夹按「扫描文件夹」处理，图片将新建任务",
  },
  other: {
    title: "仅支持文件夹或图片",
    desc: "支持 jpg / png / webp / gif / bmp 图片，拖入文件夹则扫描整库",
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
  const [options, setOptions] = useState<PackOptions>({
    padZeroes: true,
    writeComicinfo: true,
  });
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
  // 按话导出前的未分组页确认弹窗（当前任务 / 批量打包）
  const [exportDialog, setExportDialog] = useState<
    { kind: "current" } | { kind: "batch" } | null
  >(null);
  // 创建任务流程：来源选择弹窗 → 命名弹窗（含页数预览）
  const [createChooserOpen, setCreateChooserOpen] = useState(false);
  /** 「添加图片」来源选择弹窗（多选图片 / 从文件夹批量添加） */
  const [addSourceOpen, setAddSourceOpen] = useState(false);
  /** 从文件夹添加的待确认结果（null 表示未打开预览） */
  const [pendingFolderAdd, setPendingFolderAdd] = useState<FolderImport[] | null>(null);
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(null);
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
  } = updater;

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
    quitApp().catch(() => {});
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
        // 先记录扫描时的原始顺序，再按记住的排序偏好排列
        const prepared = await Promise.all(
          scanned.map(async (t) => ({
            ...t,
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
    [pushToast, applyPreferredSort, t],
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

  // ---------- 拖拽导入：文件夹 → 扫描文件夹；图片 → 创建任务 ----------
  /** 处理拖入的路径：目录走扫描，图片走创建任务（命名弹窗），混合拖入两者都处理。 */
  const dropBusyRef = useRef(false);
  const handleDropPaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      if (dropBusyRef.current || busy || pendingCreate) {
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
        const { dirs, images } = await classifyDropPaths(paths);
        if (dirs.length === 0 && images.length === 0) {
          pushToast("err", t("仅支持拖入文件夹或图片（jpg / png / webp / gif / bmp）"));
          return;
        }
        // 拖入即开始导入：若「创建任务」来源选择弹窗还开着，直接关掉
        setCreateChooserOpen(false);
        if (dirs.length > 0) await scanDirs(dirs);
        if (images.length > 0) await prepareCreateFromImages(images);
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        dropBusyRef.current = false;
      }
    },
    [busy, pendingCreate, settingsOpen, welcomeOpen, scanDirs, prepareCreateFromImages, pushToast, t],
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
          // 依据拖入内容提示松开后的行为（文件夹 → 扫描；图片 → 创建任务）
          classifyDropPaths(payload.paths)
            .then(({ dirs, images }) => {
              if (!dragActiveRef.current) return;
              setDragKind(
                dirs.length > 0 && images.length > 0
                  ? "mixed"
                  : dirs.length > 0
                    ? "folder"
                    : images.length > 0
                      ? "images"
                      : "other",
              );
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
      setBusy(true);
      try {
        const task = await createTask(title, pendingCreate.pages, pendingCreate.sourceDir);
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
    [pendingCreate, pushToast, applyPreferredSort, t],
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

  /** 重命名任务（书名，同时作为导出 CBZ 文件名）。 */
  const handleRenameTask = useCallback(
    (id: string, title: string) => {
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, title } : t)));
      pushToast("ok", t("已重命名为「{{name}}」", { name: title }));
    },
    [pushToast, t],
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
        ? t("，「{{names}}」已无页面自动移除", { names: fromChapter.name })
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
      pushToast("ok", t("已彻底删除 {{n}} 项（未改动磁盘文件）", { n: removed }));
    },
    [pushToast, t],
  );

  /** 清空回收站（仅清除记录，不动磁盘文件）。 */
  const handleRecycleClear = useCallback(() => {
    const count = recycleRef.current.length;
    if (count === 0) return;
    recycleRef.current = [];
    setRecycleEntries([]);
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
      const plans = valid.map((t) => planTaskExport(t, includeUnassigned));
      const drafts = plans.flatMap((p) => p.drafts);
      if (drafts.length === 0) return;
      const chapteredCount = plans.filter((p) => !p.whole).length;
      const unassignedTotal = plans.reduce((n, p) => n + p.unassignedPages, 0);
      const dir = await pickDirectory(t("选择批量输出目录"));
      if (!dir) return;
      setBusy(true);
      try {
        const rs = await packBatch(drafts, options, dir);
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
    [tasks, options, pushToast, t],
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
  /** 导出单个话：构造虚拟任务（Title 与文件名 = 书名-话名），弹出保存对话框后打包。 */
  const exportChapterTask = useCallback(
    async (task: ComicTask, chapter: Chapter) => {
      const sub = buildChapterTask(task, chapter);
      if (!sub) {
        pushToast(
          "err",
          t("「{{chapter}}」没有页面，无法导出", { chapter: chapter.name }),
        );
        return;
      }
      const out = await pickSavePath(`${chapterFileStem(task.title, chapter.name)}.cbz`);
      if (!out) return;
      setBusy(true);
      try {
        const r = await packCbz(sub, options, ensureCbzExtension(out));
        pushToast(
          "ok",
          t("已导出「{{chapter}}」：{{path}}", {
            chapter: chapter.name,
            path: r.outputPath,
          }),
        );
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [options, pushToast, t],
  );

  /**
   * 创建一话（由选中页组成）：从原话移出选中页、清理被移空的话，可选立即导出。
   * autoNamed 为 true 表示系统自动命名（拖拽新建/快捷新建），该话在排序后会参与自动重编号；
   * 通过弹窗输入名称创建的话视为自定义名。
   * 返回新话 id（供分话视图拖拽新建后自动进入话名编辑）；提示条支持撤销恢复创建前的话列表。
   */
  const handleCreateChapter = useCallback(
    (
      name: string,
      paths: string[],
      exportNow: boolean,
      autoNamed = false,
    ): string | null => {
      if (!activeTask) return null;
      const task = activeTask;
      const beforeChapters = task.chapters;
      const chapterName = name.trim() || defaultChapterName(task.chapters);
      const chapter: Chapter = {
        id: newChapterId(),
        name: chapterName,
        paths,
        ...(autoNamed ? { autoName: true } : {}),
      };
      const nextChapters = addChapter(task.chapters, chapter, task.pages);
      const nextTask: ComicTask = { ...task, chapters: nextChapters };
      // 被移空而自动删除的原话
      const removedNames = task.chapters
        .filter((c) => !nextChapters.some((n) => n.id === c.id))
        .map((c) => c.name);
      setTasks((prev) => prev.map((t) => (t.id === task.id ? nextTask : t)));
      const saved = nextChapters.find((c) => c.id === chapter.id) ?? chapter;
      let msg =
        saved.paths.length === 0
          ? t("已新建空话「{{name}}」", { name: chapterName })
          : t("已创建「{{name}}」（{{n}} 页）", {
              name: chapterName,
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
      if (exportNow) void exportChapterTask(nextTask, saved);
      return chapter.id;
    },
    [activeTask, exportChapterTask, pushToast, t],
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
      const base =
        target.type === "chapter"
          ? t("已将 {{n}} 页移入「{{name}}」", {
              n: count,
              name: result.targetName ?? "",
            })
          : t("已将 {{n}} 页移出话，变为未分组", { n: count });
      const removed = result.removed.map((r) => r.chapter.name);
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

  const handleRenameChapter = useCallback(
    (id: string, name: string) => {
      if (!activeTask) return;
      const trimmed = name.trim();
      const chapter = activeTask.chapters.find((c) => c.id === id);
      if (!chapter || !trimmed || chapter.name === trimmed) return;
      updateActive({ chapters: renameChapter(activeTask.chapters, id, trimmed) });
      pushToast("ok", t("已重命名为「{{name}}」", { name: trimmed }));
    },
    [activeTask, updateActive, pushToast, t],
  );

  /** 删除一话（页面保留为未分组），提示条支持撤销（按原位置恢复，仅恢复仍在页序中的页）。 */
  const handleRemoveChapter = useCallback(
    (id: string) => {
      if (!activeTask) return;
      const chapter = activeTask.chapters.find((c) => c.id === id);
      if (!chapter) return;
      const taskId = activeTask.id;
      const chapterIndex = activeTask.chapters.findIndex((c) => c.id === id);
      updateActive({ chapters: removeChapterFromList(activeTask.chapters, id) });
      pushToast(
        "ok",
        chapter.paths.length === 0
          ? t("已删除空话「{{name}}」", { name: chapter.name })
          : t("已删除「{{name}}」，{{n}} 页已变为未分组", {
              name: chapter.name,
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

  const handleExportChapter = useCallback(
    async (id: string) => {
      if (!activeTask) return;
      const chapter = activeTask.chapters.find((c) => c.id === id);
      if (!chapter) return;
      await exportChapterTask(activeTask, chapter);
    },
    [activeTask, exportChapterTask],
  );

  /** 按话导出全部（可选把未分组页另存为「书名-未分组.cbz」）。 */
  const exportAllChapters = useCallback(
    async (task: ComicTask, includeUnassigned: boolean) => {
      const plan = planTaskExport(task, includeUnassigned);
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
        const rs = await packBatch(plan.drafts, options, dir);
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
    [options, pushToast, t],
  );

  /** 统一入口：当前任务按话导出；有未分组页时先弹确认，避免静默漏页。 */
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
    if (plan.unassignedPages > 0) {
      setExportDialog({ kind: "current" });
      return;
    }
    void exportAllChapters(activeTask, false);
  }, [activeTask, exportAllChapters, pushToast, t]);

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
      ? planTaskExport(activeTask, false)
      : null;
  const batchExportInfo = useMemo(() => {
    if (exportDialog?.kind !== "batch") return null;
    const valid = tasks.filter((t) => t.pages.length > 0);
    const chaptered = valid.filter((t) => hasUsableChapters(t.chapters));
    const unassigned = chaptered.reduce(
      (n, t) => n + planTaskExport(t, false).unassignedPages,
      0,
    );
    return { chapteredCount: chaptered.length, unassigned };
  }, [exportDialog, tasks]);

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
              onCropPages={handleCropPages}
              onRenameChapter={handleRenameChapter}
              onRemoveChapter={handleRemoveChapter}
              onExportChapter={handleExportChapter}
              onExportAllChapters={handleRequestExportAllChapters}
              onToast={pushToast}
              chapterViewerScope={chapterViewerScope}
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
        {activeTask && hasUsableChapters(activeTask.chapters) ? (
          <>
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
              title={t("按话分别导出为 CBZ（如有未分组页会先确认）")}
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
        onInstall={() => void updater.install()}
        onRelaunch={() => void updater.relaunchApp()}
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
        onInstallUpdate={() => void updater.install()}
        onRelaunch={() => void updater.relaunchApp()}
        taskCount={tasks.length}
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
      />

      <AddSourceDialog
        open={addSourceOpen}
        onClose={() => setAddSourceOpen(false)}
        onPickImages={handlePickAddImages}
        onPickFolder={handlePickAddFolder}
      />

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
          message={t(
            "「{{title}}」已分 {{chapters}} 话，另有 {{pages}} 页未分组，按话导出时不会包含在这些话中。",
            {
              title: activeTask.title,
              chapters: currentExportPlan.chapterCount,
              pages: currentExportPlan.unassignedPages,
            },
          )}
          hint={t(
            "每话输出为「书名-话名.cbz」；也可将未分组页另存为「{{stem}}-未分组.cbz」。之后仍可用底部「整本打包」导出全部页面。",
            { stem: sanitizeFilename(activeTask.title) },
          )}
          onlyLabel={t("仅导出分话")}
          includeLabel={t("未分组另存")}
          busy={busy}
          onCancel={() => setExportDialog(null)}
          onConfirm={(include) => {
            const task = activeTask;
            setExportDialog(null);
            void exportAllChapters(task, include);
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
          hint={t(
            "已分话任务每话输出「书名-话名.cbz」；选择另存后，每本含未分组页的书会额外输出「书名-未分组.cbz」。",
          )}
          onlyLabel={t("忽略未分组页")}
          includeLabel={t("未分组页一并另存")}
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
