import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trans } from "react-i18next";
import PageList, { type ChapterBadge, type PageViewMode } from "./PageList";
import { useT } from "@/i18n";
import ChapterView from "./ChapterView";
import MoveToChapterDialog from "./MoveToChapterDialog";
import SettingsDrawer from "./SettingsDrawer";
import SortMenu, { type SortKey, type SortState } from "./SortMenu";
import { PlusIcon } from "./Icons";
import { usePersistentState } from "@/lib/storage";
import { usePrewarmProgress } from "@/lib/thumbnails";
import {
  CHAPTER_COLORS,
  chapterDisplayName,
  chapterFileStem,
  chapterNumberPrefix,
  defaultChapterName,
  hasChapterNumbering,
  pagesOfChapter,
  selectionChapterImpact,
  type ChapterMoveTarget,
  type ChapterSelectionImpact,
} from "@/lib/chapters";
import { availableMoveTargets } from "@/lib/chapterMenu";
import { invertChapterSelection } from "@/lib/chapterSelection";
import {
  clampZoomIndex,
  defaultZoomIndex,
  sanitizeZoomIndex,
  zoomLevels,
  zoomPercentLabel,
  type ZoomView,
} from "@/lib/zoom";
import type { CropScope } from "@/lib/crop";
import type { ChapterViewerScope } from "@/lib/chapterViewerScope";
import type { ComicTask, CropRect, PackOptions, PageImage } from "@/types";

/** 编辑区视图：列表 / 网格 / 分话（按话分组展示与导出）。 */
export type EditorView = PageViewMode | "chapters";

interface TaskEditorProps {
  task: ComicTask;
  options: PackOptions;
  viewMode: EditorView;
  /** 全量渲染上限（页）：≤ 上限时一次性渲染全部页面，超过回退虚拟滚动 */
  renderLimit: number;
  busy: boolean;
  sortState: SortState;
  onViewModeChange: (mode: EditorView) => void;
  onChange: (patch: Partial<ComicTask>) => void;
  onPagesChange: (pages: PageImage[]) => void;
  onSortSelect: (key: SortKey) => void;
  onSortToggleDir: () => void;
  onAddImages: () => void;
  onRemovePage: (index: number) => void;
  onRenamePage: (index: number, newStem: string) => void;
  onOptionsChange: (patch: Partial<PackOptions>) => void;
  /** 创建一话：name 话名，paths 选中页路径（整本页序），exportNow 是否立即导出 CBZ；
   *  autoNamed 为 true 时标记为系统默认名（排序后参与自动重编号）；返回新话 id */
  onCreateChapter: (
    name: string,
    paths: string[],
    exportNow: boolean,
    autoNamed?: boolean,
  ) => Promise<string | null>;
  /** 分话视图拖拽调整页归属：移入目标话、移出为未分组，可同时传入调整后的整本页序 */
  onMoveChapterPages: (
    paths: string[],
    target: ChapterMoveTarget,
    nextPages?: PageImage[],
  ) => void;
  /** 话排序（拖拽手柄或右键上移/下移）：由上层调整顺序、自动重命名默认话并支持撤销 */
  onReorderChapters: (activeId: string, overId: string) => void;
  /** 按话名整理话顺序：由上层自然排序 / 倒序排序、自动重命名默认话并支持撤销 */
  onSortChaptersByName: (dir: "asc" | "desc") => void;
  /** 按当前排序为全部话添加或移除序号前缀（只改展示前缀，不改原名，可撤销） */
  onSetChapterNumbering: (enabled: boolean) => void;
  /** 分话视图大图翻页范围（设置 → 更多选项） */
  chapterViewerScope: ChapterViewerScope;
  /** 分话导出文件名与包内标题不带书名前缀（分话工具条开关，持久化） */
  chapterNoBookPrefix: boolean;
  onToggleChapterNoBookPrefix: () => void;
  /** 应用非破坏性裁剪到指定页面集合（crop 为 null 表示恢复原图） */
  onCropPages: (paths: string[], crop: CropRect | null) => void;
  onRenameChapter: (id: string, name: string) => void;
  onRemoveChapter: (id: string) => void;
  onExportChapter: (id: string) => void;
  onExportAllChapters: () => void;
  /** 合并话：把 sourceIds 话并入 targetId 话，name 为最终话名 */
  onMergeChapters: (targetId: string, sourceIds: string[], name: string) => void;
  /** 轻量提示（如「未选择页面，已退出分话选择」） */
  onToast: (kind: "ok" | "err", text: string) => void;
}

/** 工具条上的缩略图预热进度：仅在预热进行中显示，全部完成自动隐藏。 */
function PrewarmIndicator() {
  const t = useT();
  const progress = usePrewarmProgress();
  if (!progress.running || progress.total === 0) return null;
  return (
    <span
      className="fb-prewarm"
      role="status"
      aria-live="polite"
      title={t("正在准备全部缩略图（{{done}}/{{total}}），完成后滚动即可直接浏览", {
        done: progress.done,
        total: progress.total,
      })}
    >
      <span className="fb-prewarm-spin" aria-hidden="true" />
      {t("准备缩略图 {{done}}/{{total}}", {
        done: progress.done,
        total: progress.total,
      })}
    </span>
  );
}

/** 创建话弹窗：输入话名，可仅保存分组或保存并导出 CBZ。 */
function ChapterNameDialog({
  pageCount,
  bookTitle,
  defaultName,
  numberPrefix,
  impacts,
  busy,
  noBookPrefix,
  onCancel,
  onConfirm,
}: {
  pageCount: number;
  bookTitle: string;
  defaultName: string;
  /** 分话导出是否不带书名前缀（影响文件名预览与字段说明） */
  noBookPrefix: boolean;
  /** 任务已启用序号前缀时新话的展示前缀（如 `4. `），仅用于导出文件名预览 */
  numberPrefix: string;
  /** 选中页从已有话移出 / 移空的影响 */
  impacts: ChapterSelectionImpact[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: (name: string, exportNow: boolean) => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(defaultName);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) {
        e.preventDefault();
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const trimmed = draft.trim();
  const fileName = `${chapterFileStem(
    bookTitle,
    `${numberPrefix}${trimmed || defaultName}`,
    !noBookPrefix,
  )}.cbz`;
  const disabled = busy || !trimmed;

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="create-dialog chapter-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="chapter-dialog-title"
      >
        <header className="create-head">
          <div className="create-title" id="chapter-dialog-title">
            {t("打包为 1 话")}
          </div>
          <button
            className="btn btn-icon btn-ghost"
            onClick={onCancel}
            disabled={busy}
            title={t("关闭（Esc）")}
            aria-label={t("关闭")}
          >
            ✕
          </button>
        </header>

        <div className="create-body">
          <div className="create-preview">
            <span className="cp-source">
              {t("已选 {{count}} 页", { count: pageCount })}
            </span>
            <span className="cp-pages" title={fileName}>
              {fileName}
            </span>
          </div>

          <div className="field">
            <label htmlFor="chapter-name">
              {noBookPrefix
                ? t("话名（导出文件为「话名.cbz」）")
                : t("话名（导出文件为「书名-话名.cbz」）")}
            </label>
            <input
              id="chapter-name"
              ref={inputRef}
              className="input"
              value={draft}
              placeholder={defaultName}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (!disabled) onConfirm(trimmed, true);
                }
              }}
            />
          </div>

          {impacts.length > 0 && (
            <div className="chapter-impact" role="note">
              {t("选中页面中有")}{" "}
              {impacts.map((item, idx) => (
                <span key={`${item.name}-${idx}`}>
                  {idx > 0 ? t("、") : ""}
                  {t("{{n}} 页原属「{{name}}」", {
                    n: item.moved,
                    name: item.name,
                  })}
                  {item.emptied ? t("（原话将被移空并自动移除）") : ""}
                </span>
              ))}
              {t("，保存后将移入本话。")}
            </div>
          )}

          <div className="create-hint">
            {t(
              "话内页序遵循当前整本页序；保存后可在「分话」视图继续重命名、删除或单独导出。",
            )}
          </div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {t("取消")}
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => onConfirm(trimmed, false)}
            disabled={disabled}
            title={t("只保存分组，稍后再导出")}
          >
            {t("仅保存")}
          </button>
          <button
            className="btn btn-primary"
            onClick={() => onConfirm(trimmed, true)}
            disabled={disabled}
            title={t("保存分组并选择保存路径导出 CBZ")}
          >
            {t("保存并导出 CBZ")}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** 主编辑区：全屏沉浸式页序 + 悬浮工具条 + 分话视图 + 悬浮设置按钮/右侧抽屉。 */
export default function TaskEditor({
  task,
  options,
  viewMode,
  renderLimit,
  busy,
  sortState,
  onViewModeChange,
  onChange,
  onPagesChange,
  onSortSelect,
  onSortToggleDir,
  onAddImages,
  onRemovePage,
  onRenamePage,
  onOptionsChange,
  onCreateChapter,
  onMoveChapterPages,
  onReorderChapters,
  onSortChaptersByName,
  onSetChapterNumbering,
  onCropPages,
  onRenameChapter,
  onRemoveChapter,
  onExportChapter,
  onExportAllChapters,
  onMergeChapters,
  onToast,
  chapterViewerScope,
  chapterNoBookPrefix,
  onToggleChapterNoBookPrefix,
}: TaskEditorProps) {
  const t = useT();
  const [drawerOpen, setDrawerOpen] = useState(false);
  // 分话选择模式：页序区点击页面切换选中（拖拽禁用），工具条切换为选择操作条
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [chapterDialogOpen, setChapterDialogOpen] = useState(false);
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  // 拖拽新建话后需要自动进入话名编辑的话 id
  const [pendingRenameId, setPendingRenameId] = useState<string | null>(null);
  const clearPendingRename = useCallback(() => setPendingRenameId(null), []);

  // 缩放档位：列表、网格与分话视图各自记忆，默认 100%
  const [rawGridZoom, setGridZoom] = usePersistentState<number>(
    "komabind.zoom.grid",
    defaultZoomIndex("grid"),
  );
  const [rawListZoom, setListZoom] = usePersistentState<number>(
    "komabind.zoom.list",
    defaultZoomIndex("list"),
  );
  const [rawChapterZoom, setChapterZoom] = usePersistentState<number>(
    "komabind.zoom.chapters",
    defaultZoomIndex("chapters"),
  );
  const zoomView: ZoomView =
    viewMode === "chapters" ? "chapters" : viewMode === "grid" ? "grid" : "list";
  const gridZoomIdx = sanitizeZoomIndex("grid", rawGridZoom);
  const listZoomIdx = sanitizeZoomIndex("list", rawListZoom);
  const chapterZoomIdx = sanitizeZoomIndex("chapters", rawChapterZoom);
  const zoomIdx =
    zoomView === "chapters"
      ? chapterZoomIdx
      : zoomView === "grid"
        ? gridZoomIdx
        : listZoomIdx;
  const levels = zoomLevels(zoomView);
  const zoom = levels[zoomIdx];
  const zoomPct = zoomPercentLabel(zoom);

  const setZoomIndex = (idx: number) => {
    const next = clampZoomIndex(zoomView, idx);
    if (zoomView === "chapters") setChapterZoom(next);
    else if (zoomView === "grid") setGridZoom(next);
    else setListZoom(next);
  };
  const zoomStep = (dir: -1 | 1) => setZoomIndex(zoomIdx + dir);
  const resetZoom = () => setZoomIndex(defaultZoomIndex(zoomView));

  // 切换任务或切换视图时退出选择、清空勾选并关闭弹窗，避免选中状态跨视图残留
  useEffect(() => {
    setSelectMode(false);
    setSelected(new Set());
    setChapterDialogOpen(false);
    setMoveDialogOpen(false);
    setPendingRenameId(null);
  }, [task.id, viewMode]);

  // 选择被清空（清空/移动/删除等）后关闭移动到话弹窗
  useEffect(() => {
    if (selected.size === 0) setMoveDialogOpen(false);
  }, [selected.size]);

  // 页序变化（删除/重命名等）后清理已不存在的选中路径
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const alive = new Set(task.pages.map((p) => p.path));
      let changed = false;
      const next = new Set<string>();
      for (const p of prev) {
        if (alive.has(p)) next.add(p);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [task.pages]);

  // 页序 / 网格中每页的话徽标信息（话颜色按话序号循环）
  const chapterBadges = useMemo(() => {
    const map = new Map<string, ChapterBadge>();
    task.chapters.forEach((c, i) => {
      const color = i % CHAPTER_COLORS;
      const displayName = chapterDisplayName(task.chapters, c);
      for (const p of c.paths) map.set(p, { name: displayName, color });
    });
    return map;
  }, [task.chapters]);

  /**
   * 点「完成」：已选页面时打开打包弹窗（取消返回选择模式并保留勾选）；
   * 未选页面时直接退出并给出轻提示，避免勾选结果静默丢失。
   */
  const finishSelect = () => {
    if (selected.size === 0) {
      setSelectMode(false);
      onToast("ok", t("未选择页面，已退出分话选择"));
      return;
    }
    setChapterDialogOpen(true);
  };

  // 当前选中页对已有分话的影响（创建话弹窗中提示）
  const selectionImpacts = useMemo(
    () => selectionChapterImpact(task.chapters, selected),
    [task.chapters, selected],
  );

  // 已选页面路径（按整本页序）：用于移动到话目标与批量操作
  const selectedPaths = useMemo(
    () => task.pages.filter((p) => selected.has(p.path)).map((p) => p.path),
    [task.pages, selected],
  );
  const ownerByPath = useMemo(() => {
    const owners = new Map<string, string>();
    for (const chapter of task.chapters) {
      for (const path of chapter.paths) owners.set(path, chapter.id);
    }
    return owners;
  }, [task.chapters]);
  /** 移动到话的可选目标：包含空话，排除已包含全部所选页的话 */
  const moveTargets = useMemo(
    () =>
      availableMoveTargets(task.chapters, selectedPaths, ownerByPath).map(
        (chapter) => ({
          chapter,
          count: pagesOfChapter(task.pages, chapter).length,
        }),
      ),
    [task.chapters, selectedPaths, ownerByPath, task.pages],
  );

  const enterSelect = () => {
    setSelected(new Set());
    setSelectMode(true);
  };

  /** 从分话视图进入选择：停留在分话视图并开启选择模式 */
  const startSelect = () => {
    enterSelect();
  };

  /** 退出分话选择模式并清空勾选（右键「新建话并移入」后让新话可自动进入改名） */
  const exitSelectMode = () => {
    setSelectMode(false);
    setSelected(new Set());
  };

  /**
   * 查看器应用裁剪：按所选范围解析目标页面（仅当前页 / 本话 / 已选页 / 全部），
   * 交给上层写入每个页面的 crop（不改磁盘文件、不触碰话归属）。
   */
  const handleCrop = (index: number, crop: CropRect | null, scope: CropScope) => {
    const page = task.pages[index];
    if (!page) return;
    let targets: string[];
    if (scope === "all") {
      targets = task.pages.map((p) => p.path);
    } else if (scope === "chapter") {
      const chapter = task.chapters.find((c) => c.paths.includes(page.path));
      targets = chapter
        ? task.pages.filter((p) => chapter.paths.includes(p.path)).map((p) => p.path)
        : [page.path];
    } else if (scope === "selected") {
      targets = task.pages.filter((p) => selected.has(p.path)).map((p) => p.path);
      if (targets.length === 0) targets = [page.path];
    } else {
      targets = [page.path];
    }
    onCropPages(targets, crop);
  };

  const handleViewChange = (next: EditorView) => {
    onViewModeChange(next);
  };

  const selectAll = () => setSelected(new Set(task.pages.map((p) => p.path)));
  const invertSelection = () =>
    setSelected(invertChapterSelection(selected, task.pages.map((p) => p.path)));
  const clearSelection = () => setSelected(new Set());

  /** 分话视图点击选图后黏住选择条：即使逐张取消到 0 页也保留操作条，按「完成」或 Esc 才退出。 */
  const handleChapterSelectionChange = useCallback((next: Set<string>) => {
    setSelected(next);
    if (next.size > 0) setSelectMode(true);
  }, []);

  // 选择模式下按 Esc 退出（弹窗 / 抽屉打开时由它们自行处理；分话视图由 ChapterView 统一处理）
  useEffect(() => {
    if (
      viewMode === "chapters" ||
      !selectMode ||
      chapterDialogOpen ||
      moveDialogOpen ||
      drawerOpen
    ) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setSelectMode(false);
        setSelected(new Set());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewMode, selectMode, chapterDialogOpen, moveDialogOpen, drawerOpen]);

  const handleCreateChapter = (name: string, exportNow: boolean) => {
    const paths = task.pages.filter((p) => selected.has(p.path)).map((p) => p.path);
    if (paths.length === 0) {
      setChapterDialogOpen(false);
      return;
    }
    // 弹窗内保持默认话名视为未改名的默认名（后续排序可自动重编号）；输入其他名称视为自定义名
    const autoNamed = name.trim() === defaultChapterName(task.chapters);
    // 重名时由上层弹出冲突弹窗；取消时返回 null，保留当前命名弹窗与勾选
    void onCreateChapter(name, paths, exportNow, autoNamed).then((id) => {
      if (!id) return;
      setChapterDialogOpen(false);
      setSelectMode(false);
      setSelected(new Set());
    });
  };

  /** 分话视图拖拽新建：用默认话名立即创建，创建成功后自动进入新话的话名编辑。 */
  const handleCreateChapterFromDrag = useCallback(
    (name: string, paths: string[]) => {
      if (paths.length === 0) return;
      void onCreateChapter(name, paths, false, true).then((id) => {
        if (id) setPendingRenameId(id);
      });
    },
    [onCreateChapter],
  );

  /** 操作条「移动到话…」确认：把已选页面移入目标话并清空选择（上层支持撤销） */
  const handleMoveSelectedToChapter = (chapterId: string) => {
    setMoveDialogOpen(false);
    if (selectedPaths.length === 0) return;
    onMoveChapterPages(selectedPaths, { type: "chapter", id: chapterId });
    setSelected(new Set());
  };

  /** 未分组快捷入口：新建 0 页空话并自动进入话名编辑。 */
  const handleCreateEmptyChapter = useCallback(() => {
    void onCreateChapter(defaultChapterName(task.chapters), [], false, true).then((id) => {
      if (id) setPendingRenameId(id);
    });
  }, [onCreateChapter, task.chapters]);

  const hasPages = task.pages.length > 0;
  // 列表/网格沿用选择模式；分话视图直接点击选择，已有选中页即显示操作条
  const selecting =
    hasPages && (selectMode || (viewMode === "chapters" && selected.size > 0));

  return (
    <div className="stage">
      {selecting ? (
        /* 选择模式操作条：替换常规工具条 */
        <div
          className="float-bar select-bar"
          role="toolbar"
          aria-label={t("分话选择")}
        >
          <span className="sb-badge">{t("分话选择")}</span>
          <span className="sb-hint">
            {viewMode === "chapters"
              ? t("单击勾选/取消 · Ctrl/⌘ 单选 · Shift 连选 · 拖动已选页移动")
              : t("点击勾选 · Shift 连选")}
          </span>
          <span className="sb-count">
            <Trans
              i18nKey="已选 <b>{{count}}</b> 页"
              count={selected.size}
              components={{ b: <b /> }}
            />
          </span>
          <span className="sb-spacer" />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={selectAll}
            disabled={busy || selected.size === task.pages.length}
          >
            {t("全选")}
          </button>
          {viewMode === "chapters" && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={invertSelection}
              disabled={busy}
              title={t("反转全部页面的勾选状态")}
            >
              {t("反选")}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={clearSelection}
            disabled={busy || selected.size === 0}
          >
            {t("清除")}
          </button>
          {viewMode === "chapters" ? (
            <>
              <button
                type="button"
                className="btn btn-tonal btn-sm"
                onClick={() => setMoveDialogOpen(true)}
                disabled={busy || selected.size === 0 || moveTargets.length === 0}
                title={
                  selected.size === 0
                    ? t("请先选择页面")
                    : moveTargets.length === 0
                      ? t("没有可移动的话")
                      : t("把已选页面移入其他话")
                }
              >
                {t("移动到话…")}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setChapterDialogOpen(true)}
                disabled={busy || selected.size === 0}
                title={
                  selected.size > 0
                    ? t("把已选页面打包为 1 话")
                    : t("请先选择页面")
                }
              >
                {t("新建话…")}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={exitSelectMode}
                disabled={busy}
                title={t("退出分话选择（Esc）")}
              >
                {t("完成")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-tonal btn-sm"
                onClick={() => setChapterDialogOpen(true)}
                disabled={busy || selected.size === 0}
                title={t("把已选页面打包为 1 话")}
              >
                {t("打包为 1 话")}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={finishSelect}
                disabled={busy}
                title={
                  selected.size > 0
                    ? t("保存已选的 {{n}} 页为 1 话", { n: selected.size })
                    : t("退出分话选择（Esc）")
                }
              >
                {t("完成")}
              </button>
            </>
          )}
        </div>
      ) : (
        /* 悬浮工具条：当前书名、页数、视图切换、排序、缩放、选择、添加图片 */
        <div className="float-bar">
          <span className="fb-title" title={task.title}>
            {task.title || t("未命名")}
          </span>
          <span className="fb-count">
            {t("{{n}} 页", { n: task.pages.length })}
            {task.chapters.length > 0
              ? t(" · {{n}} 话", { n: task.chapters.length })
              : ""}
          </span>
          <PrewarmIndicator />
          <span className="fb-sep" />
          <div
            className="view-toggle"
            role="group"
            aria-label={t("图片展示方式")}
          >
            <button
              className={viewMode === "list" ? "active" : ""}
              onClick={() => handleViewChange("list")}
              title={t("列表视图")}
            >
              {t("☰ 列表")}
            </button>
            <button
              className={viewMode === "grid" ? "active" : ""}
              onClick={() => handleViewChange("grid")}
              title={t("网格视图")}
            >
              {t("▦ 网格")}
            </button>
            <button
              className={viewMode === "chapters" ? "active" : ""}
              onClick={() => handleViewChange("chapters")}
              title={t("分话视图：按话分组查看、管理与导出")}
            >
              {t("▤ 分话")}
            </button>
          </div>
          <SortMenu
            value={sortState}
            disabled={busy || viewMode === "chapters"}
            onSelect={onSortSelect}
            onToggleDir={onSortToggleDir}
          />
          {hasPages && (
            <div className="zoom-ctl" role="group" aria-label={t("图片缩放")}>
              <button
                type="button"
                className="zoom-btn"
                onClick={() => zoomStep(-1)}
                disabled={zoomIdx <= 0}
                title={t("缩小（Ctrl/⌘ + 滚轮向下）")}
                aria-label={t("缩小")}
              >
                −
              </button>
              <input
                className="zoom-range"
                type="range"
                min={0}
                max={levels.length - 1}
                step={1}
                value={zoomIdx}
                onChange={(e) => setZoomIndex(Number(e.target.value))}
                aria-label={t("缩放档位")}
                aria-valuetext={zoomPct}
                title={t("拖动调整图片大小（也可 Ctrl/⌘ + 滚轮）")}
              />
              <button
                type="button"
                className="zoom-btn"
                onClick={() => zoomStep(1)}
                disabled={zoomIdx >= levels.length - 1}
                title={t("放大（Ctrl/⌘ + 滚轮向上）")}
                aria-label={t("放大")}
              >
                +
              </button>
              <button
                type="button"
                className="zoom-pct"
                onClick={resetZoom}
                title={t("重置为 100%")}
                aria-label={t("当前缩放 {{pct}}，点击重置为 100%", { pct: zoomPct })}
              >
                {zoomPct}
              </button>
            </div>
          )}
          {hasPages && viewMode !== "chapters" && (
            <button
              type="button"
              className="btn btn-ghost btn-sm fb-select"
              onClick={enterSelect}
              disabled={busy}
              title={t("勾选部分页面打包为 1 话")}
            >
              {t("选择分话")}
            </button>
          )}
          <button
            className="btn btn-tonal btn-sm fb-add"
            onClick={onAddImages}
            disabled={busy}
            title={t("向当前任务追加图片（可多选）")}
          >
            <PlusIcon size={13} />
            {t("添加图片")}
          </button>
        </div>
      )}

      {/* 页序占满整个舞台；无页时显示占位提示 */}
      {!hasPages ? (
        <div className="stage-empty">
          <div className="se-icon" aria-hidden="true">
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <circle cx="8.5" cy="9.5" r="1.5" />
              <path d="M4 17l4.5-4.5 3 3L15 12l4.5 4.5" />
            </svg>
          </div>
          <div className="se-title">{t("这本书还没有图片")}</div>
          <div className="se-desc">
            {t("点击下方按钮向当前任务追加图片，支持一次多选。")}
            <br />
            {t("删除的图片可通过提示条上的「撤销」恢复。")}
          </div>
          <button className="btn btn-tonal btn-sm" onClick={onAddImages}>
            <PlusIcon size={13} />
            {t("添加图片")}
          </button>
        </div>
      ) : viewMode === "chapters" ? (
        <ChapterView
          task={task}
          busy={busy}
          selectMode={selectMode}
          selectedPaths={selected}
          onSelectionChange={handleChapterSelectionChange}
          onExitSelectMode={exitSelectMode}
          onMovePages={onMoveChapterPages}
          onReorderPages={onPagesChange}
          onReorderChapters={onReorderChapters}
          onSortChaptersByName={onSortChaptersByName}
          onSetChapterNumbering={onSetChapterNumbering}
          onRemovePage={onRemovePage}
          onRenamePage={onRenamePage}
          onCropPage={handleCrop}
          onCreateChapterFromDrag={handleCreateChapterFromDrag}
          onCreateEmptyChapter={handleCreateEmptyChapter}
          pendingRenameId={pendingRenameId}
          onPendingRenameConsumed={clearPendingRename}
          viewerScope={chapterViewerScope}
          onRenameChapter={onRenameChapter}
          onRemoveChapter={onRemoveChapter}
          onExportChapter={onExportChapter}
          onExportAllChapters={onExportAllChapters}
          onMergeChapters={onMergeChapters}
          onStartSelect={startSelect}
          zoom={zoom}
          onZoomStep={zoomStep}
          chapterNoBookPrefix={chapterNoBookPrefix}
          onToggleChapterNoBookPrefix={onToggleChapterNoBookPrefix}
        />
      ) : (
        <PageList
          pages={task.pages}
          onReorder={onPagesChange}
          onRemove={onRemovePage}
          onRename={onRenamePage}
          viewMode={viewMode}
          renderLimit={renderLimit}
          zoom={zoom}
          onZoomStep={zoomStep}
          chapterBadges={task.chapters.length > 0 ? chapterBadges : undefined}
          selectMode={selectMode}
          selectedPaths={selected}
          onSelectionChange={setSelected}
          onCrop={handleCrop}
        />
      )}

      {/* 右下角悬浮入口：打开「打包信息」抽屉 */}
      <button
        className="fab"
        onClick={() => setDrawerOpen(true)}
        title={t("打包信息")}
        aria-label={t("打包信息")}
        aria-expanded={drawerOpen}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M4 6h8M16 6h4M4 12h3M11 12h9M4 18h8M16 18h4" />
          <circle cx="14" cy="6" r="2" fill="currentColor" stroke="none" />
          <circle cx="9" cy="12" r="2" fill="currentColor" stroke="none" />
          <circle cx="14" cy="18" r="2" fill="currentColor" stroke="none" />
        </svg>
        {t("打包信息")}
      </button>

      <SettingsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        task={task}
        options={options}
        busy={busy}
        onChange={onChange}
        onOptionsChange={onOptionsChange}
        onExportAllChapters={onExportAllChapters}
        chapterNoBookPrefix={chapterNoBookPrefix}
        onToggleChapterNoBookPrefix={onToggleChapterNoBookPrefix}
        onManageChapters={() => {
          setDrawerOpen(false);
          onViewModeChange("chapters");
        }}
      />

      {moveDialogOpen && selected.size > 0 && (
        <MoveToChapterDialog
          chapters={task.chapters}
          targets={moveTargets}
          selectedCount={selected.size}
          onCancel={() => setMoveDialogOpen(false)}
          onConfirm={handleMoveSelectedToChapter}
        />
      )}

      {chapterDialogOpen && (
        <ChapterNameDialog
          pageCount={selected.size}
          bookTitle={task.title}
          defaultName={defaultChapterName(task.chapters)}
          numberPrefix={
            hasChapterNumbering(task.chapters)
              ? chapterNumberPrefix(task.chapters.length, true)
              : ""
          }
          impacts={selectionImpacts}
          busy={busy}
          noBookPrefix={chapterNoBookPrefix}
          onCancel={() => setChapterDialogOpen(false)}
          onConfirm={handleCreateChapter}
        />
      )}
    </div>
  );
}
