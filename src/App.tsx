import { useCallback, useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import Sidebar from "@/components/Sidebar";
import TaskEditor from "@/components/TaskEditor";
import EmptyState from "@/components/EmptyState";
import SettingsModal from "@/components/SettingsModal";
import {
  CreateSourceDialog,
  TaskNameDialog,
  type CreatePreview,
} from "@/components/CreateTaskDialog";
import { GearIcon } from "@/components/Icons";
import {
  DEFAULT_SORT,
  isValidSortState,
  type SortDir,
  type SortKey,
  type SortState,
} from "@/components/SortMenu";
import {
  collectPages,
  createTask,
  packBatch,
  packCbz,
  pickDirectory,
  pickImportPaths,
  pickSavePath,
  renamePage,
  scanDirectory,
  sortPages,
} from "@/lib/api";
import { useAppearance } from "@/lib/appearance";
import {
  basename,
  fileStem,
  naturalCompare,
  sanitizeFilename,
} from "@/lib/filename";
import { usePersistentState } from "@/lib/storage";
import { GITHUB_REPO, GITHUB_RELEASES } from "@/lib/updates";
import type { PageViewMode } from "@/components/PageList";
import type { ComicTask, PackOptions, PageImage } from "@/types";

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

/** 为页面补上原始序号（不覆盖已有 origIndex），用于「原始顺序」排序。 */
function withOriginalOrder(pages: PageImage[]): PageImage[] {
  return pages.map((p, i) => (p.origIndex === undefined ? { ...p, origIndex: i } : p));
}

export default function App() {
  const appearance = useAppearance();
  const [tasks, setTasks] = useState<ComicTask[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [options, setOptions] = useState<PackOptions>({
    padZeroes: true,
    writeComicinfo: true,
  });
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 创建任务流程：来源选择弹窗 → 命名弹窗（含页数预览）
  const [createChooserOpen, setCreateChooserOpen] = useState(false);
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(null);
  // 布局偏好：默认展开任务队列、默认列表视图，且记忆用户选择。
  const [sidebarCollapsed, setSidebarCollapsed] = usePersistentState(
    "komabind.sidebarCollapsed",
    false,
  );
  const [viewMode, setViewMode] = usePersistentState<PageViewMode>(
    "komabind.viewMode",
    "list",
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

  const pushToast = useCallback(
    (kind: "ok" | "err", text: string, action?: ToastAction) => {
      const id = Math.random().toString(36).slice(2);
      setToasts((t) => [
        ...t,
        { id, kind, text, actionLabel: action?.label, action: action?.onClick },
      ]);
      // 带「撤销」等操作的提示多停留一会
      window.setTimeout(
        () => setToasts((t) => t.filter((x) => x.id !== id)),
        action ? 6500 : 4000,
      );
    },
    [],
  );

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
  const handleScan = useCallback(async () => {
    const dir = await pickDirectory("选择漫画根目录（每个子目录 = 一本）");
    if (!dir) return;
    setBusy(true);
    try {
      const scanned = await scanDirectory(dir);
      if (scanned.length === 0) {
        pushToast("err", "该目录下没有找到可打包的图片");
      } else {
        // 先记录扫描时的原始顺序，再按记住的排序偏好排列
        const prepared = await Promise.all(
          scanned.map(async (t) => ({
            ...t,
            pages: await applyPreferredSort(withOriginalOrder(t.pages)),
          })),
        );
        setTasks((prev) => [...prev, ...prepared]);
        setActiveId(prepared[0].id);
        pushToast("ok", `扫描完成，新增 ${prepared.length} 本`);
      }
    } catch (e) {
      pushToast("err", String(e));
    } finally {
      setBusy(false);
    }
  }, [pushToast, applyPreferredSort]);

  // ---------- 入口：创建任务（选择文件夹 / 图片 → 页数预览 → 命名创建） ----------
  const openCreateTask = useCallback(() => setCreateChooserOpen(true), []);

  const handlePickCreateFolder = useCallback(async () => {
    setCreateChooserOpen(false);
    const dir = await pickDirectory("选择要创建任务的文件夹");
    if (!dir) return;
    setBusy(true);
    try {
      // 只扫描一次：拿到页面与页数后再弹命名窗
      const pages = await collectPages([dir]);
      setPendingCreate({
        pages,
        sourceDir: dir,
        pageCount: pages.length,
        defaultTitle: basename(dir) || "新建任务",
        nameHint: "文件夹名称",
        sourceLabel: `文件夹：${dir}`,
      });
    } catch (e) {
      pushToast("err", String(e));
    } finally {
      setBusy(false);
    }
  }, [pushToast]);

  const handlePickCreateImages = useCallback(async () => {
    setCreateChooserOpen(false);
    const paths = await pickImportPaths("选择图片（可多选，第一张的名称作为默认任务名）");
    if (paths.length === 0) return;
    setBusy(true);
    try {
      const pages = await collectPages(paths);
      const firstName = basename(paths[0] ?? "");
      setPendingCreate({
        pages,
        sourceDir: null,
        pageCount: pages.length,
        defaultTitle: fileStem(firstName) || "新建任务",
        nameHint: paths.length > 1 ? "第一张图片名称" : "图片名称",
        sourceLabel:
          paths.length === 1
            ? `图片：${firstName}`
            : `已选 ${paths.length} 张图片（首张：${firstName}）`,
      });
    } catch (e) {
      pushToast("err", String(e));
    } finally {
      setBusy(false);
    }
  }, [pushToast]);

  const handleConfirmCreate = useCallback(
    async (title: string) => {
      if (!pendingCreate) return;
      setBusy(true);
      try {
        const task = await createTask(title, pendingCreate.pages, pendingCreate.sourceDir);
        const pages = await applyPreferredSort(withOriginalOrder(task.pages));
        const created = { ...task, pages };
        setTasks((prev) => [...prev, created]);
        setActiveId(created.id);
        setPendingCreate(null);
        pushToast("ok", `已创建「${created.title}」，共 ${created.pages.length} 页`);
      } catch (e) {
        pushToast("err", String(e));
      } finally {
        setBusy(false);
      }
    },
    [pendingCreate, pushToast, applyPreferredSort],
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
      pushToast("ok", `已重命名为「${title}」`);
    },
    [pushToast],
  );

  /** 重命名单页图片文件（同步重命名磁盘文件），成功后更新任务中的页面信息。 */
  const handleRenamePage = useCallback(
    async (index: number, newStem: string) => {
      if (!activeTask) return;
      const page = activeTask.pages[index];
      if (!page) return;
      try {
        const renamed = await renamePage(page.path, newStem);
        // 同一磁盘文件可能被多个任务引用：同步更新所有引用该路径的任务
        setTasks((prev) =>
          prev.map((t) =>
            t.pages.some((p) => p.path === page.path)
              ? {
                  ...t,
                  pages: t.pages.map((p) =>
                    p.path === page.path ? { ...renamed, origIndex: p.origIndex } : p,
                  ),
                }
              : t,
          ),
        );
        pushToast("ok", `已重命名为「${renamed.filename}」`);
      } catch (e) {
        pushToast("err", String(e));
      }
    },
    [activeTask, pushToast],
  );

  /** 从当前任务移除一页（仅移出打包列表，不动磁盘文件），并提供撤销。 */
  const handleRemovePage = useCallback(
    (index: number) => {
      if (!activeTask) return;
      const page = activeTask.pages[index];
      if (!page) return;
      const taskId = activeTask.id;
      updateActive({ pages: activeTask.pages.filter((_, i) => i !== index) });
      pushToast("ok", `已移除「${page.filename}」`, {
        label: "撤销",
        onClick: () => {
          setTasks((prev) =>
            prev.map((t) => {
              if (t.id !== taskId || t.pages.some((p) => p.path === page.path)) return t;
              const next = [...t.pages];
              next.splice(Math.min(index, next.length), 0, page);
              return { ...t, pages: next };
            }),
          );
        },
      });
    },
    [activeTask, updateActive, pushToast],
  );

  /** 向当前任务追加图片（可多选），按路径去重后追加到页序末尾。 */
  const handleAddImages = useCallback(async () => {
    if (!activeTask) return;
    const paths = await pickImportPaths("选择要添加的漫画图片（可多选）");
    if (paths.length === 0) return;
    setBusy(true);
    try {
      const incoming = await collectPages(paths);
      const taskId = activeTask.id;
      const existing = new Set(activeTask.pages.map((p) => p.path));
      const fresh = incoming.filter((p) => {
        if (existing.has(p.path)) return false;
        existing.add(p.path);
        return true;
      });
      const skipped = incoming.length - fresh.length;
      if (fresh.length === 0) {
        pushToast("ok", "所选图片已全部在页序中，已跳过重复");
      } else {
        // 追加的图片原始序号接在已有页面之后
        const nextOrig =
          activeTask.pages.reduce((m, p) => Math.max(m, p.origIndex ?? -1), -1) + 1;
        const freshOrdered = fresh.map((p, i) => ({
          ...p,
          origIndex: nextOrig + i,
        }));
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, pages: [...t.pages, ...freshOrdered] } : t,
          ),
        );
        pushToast(
          "ok",
          skipped > 0
            ? `已添加 ${fresh.length} 页（跳过 ${skipped} 页重复图片）`
            : `已添加 ${fresh.length} 页`,
        );
      }
    } catch (e) {
      pushToast("err", String(e));
    } finally {
      setBusy(false);
    }
  }, [activeTask, pushToast]);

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

  const handleRemove = useCallback(
    (id: string) => {
      setTasks((prev) => prev.filter((t) => t.id !== id));
      if (id === activeId) {
        // 选中项被移除时切到剩余第一本（不在 setTasks 的更新函数内调用 setState）
        setActiveId(tasks.find((t) => t.id !== id)?.id ?? null);
      }
    },
    [activeId, tasks],
  );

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
      const r = await packCbz(activeTask, options, out);
      pushToast("ok", `已导出：${r.outputPath}`);
    } catch (e) {
      pushToast("err", String(e));
    } finally {
      setBusy(false);
    }
  }, [activeTask, options, pushToast]);

  const handlePackAll = useCallback(async () => {
    const valid = tasks.filter((t) => t.pages.length > 0);
    if (valid.length === 0) return;
    const dir = await pickDirectory("选择批量输出目录");
    if (!dir) return;
    setBusy(true);
    try {
      const rs = await packBatch(valid, options, dir);
      pushToast("ok", `批量导出完成，共 ${rs.length} 本 → ${dir}`);
    } catch (e) {
      pushToast("err", String(e));
    } finally {
      setBusy(false);
    }
  }, [tasks, options, pushToast]);

  const openExternal = useCallback(
    (url: string) => {
      openUrl(url).catch((e) => pushToast("err", String(e)));
    },
    [pushToast],
  );

  return (
    <div className="app">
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
        />

        <main className="main">
          {activeTask ? (
            <TaskEditor
              task={activeTask}
              options={options}
              viewMode={viewMode}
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
            />
          ) : (
            <EmptyState onScan={handleScan} onCreateTask={openCreateTask} />
          )}
        </main>
      </div>

      <footer className="footer-bar">
        <button
          className="btn btn-ghost btn-sm footer-settings"
          onClick={() => setSettingsOpen(true)}
          title="设置"
          aria-label="设置"
        >
          <GearIcon size={14} />
          设置
        </button>
        <span className="summary">
          共 <b>{tasks.length}</b> 本 · <b>{totalPages}</b> 页
        </span>
        <span className="spacer" />
        <button
          className="btn btn-ghost"
          onClick={handlePackAll}
          disabled={busy || tasks.length === 0}
        >
          {busy ? "处理中…" : "批量打包全部"}
        </button>
        <button
          className="btn btn-primary"
          onClick={handlePackCurrent}
          disabled={busy || !activeTask || activeTask.pages.length === 0}
        >
          {busy ? "处理中…" : "打包当前为 CBZ"}
        </button>
      </footer>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        appearance={appearance}
        onOpenReleases={() => openExternal(GITHUB_RELEASES)}
        onOpenUrl={(url) => openExternal(url)}
        onOpenRepo={() => openExternal(GITHUB_REPO)}
      />

      <CreateSourceDialog
        open={createChooserOpen}
        onClose={() => setCreateChooserOpen(false)}
        onPickFolder={handlePickCreateFolder}
        onPickImages={handlePickCreateImages}
      />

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
    </div>
  );
}
