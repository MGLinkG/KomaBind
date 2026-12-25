import { useEffect, useMemo, useRef, useState } from "react";
import { dateLocale, useT } from "@/i18n";
import { CHAPTER_COLORS, chapterDisplayName } from "@/lib/chapters";
import {
  entriesOfGroup,
  groupRecycleEntries,
  type RecyclePageEntry,
  type RecycleTaskEntry,
  type RecycleTaskGroup,
} from "@/lib/recycleBin";
import { useThumbnailSrc } from "@/lib/thumbnails";
import type { ComicTask, PageImage } from "@/types";
import { ChevronDownIcon, CloseIcon, ImageIcon, LayersIcon, TrashIcon } from "./Icons";

interface RecycleBinDialogProps {
  open: boolean;
  entries: import("@/lib/recycleBin").RecycleEntry[];
  /** 当前任务队列：用于解析实时书名与话名（任务已删则回退到快照） */
  tasks: ComicTask[];
  onClose: () => void;
  /** 还原指定条目（单页或整本快照），由上层写入任务队列并移出回收站 */
  onRestore: (ids: string[]) => void;
  /** 彻底删除指定条目（仅清除回收站记录，不动磁盘文件） */
  onPurge: (ids: string[]) => void;
  /** 清空回收站（二次确认后调用） */
  onClearAll: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString(dateLocale(), {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function formatFullTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString(dateLocale());
  } catch {
    return "";
  }
}

/** 回收站缩略图：只读预览，使用已缓存的 512px 缩略图；失败时回退占位图标。 */
function RecycleThumb({ page }: { page: PageImage }) {
  const src = useThumbnailSrc(page.path, page.crop);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [page.path]);
  return (
    <div className="rbin-thumb">
      {src && !broken ? (
        <img
          src={src}
          alt=""
          draggable={false}
          loading="lazy"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="rbin-thumb-fallback" aria-hidden="true">
          <ImageIcon size={16} />
        </span>
      )}
    </div>
  );
}

interface PreviewSection {
  key: string;
  name: string | null;
  color: number | null;
  pages: PageImage[];
}

/** 整本任务快照的只读预览：按原话分区展示页缩略图（空话不显示）。 */
function TaskPreview({
  entry,
  taskTitle,
}: {
  entry: RecycleTaskEntry;
  taskTitle: string;
}) {
  const t = useT();
  const snapshot = entry.task;
  const sections = useMemo<PreviewSection[]>(() => {
    const used = new Set<string>();
    const list: PreviewSection[] = [];
    snapshot.chapters.forEach((c, i) => {
      const pages = snapshot.pages.filter((p) => c.paths.includes(p.path));
      if (pages.length === 0) return;
      for (const p of pages) used.add(p.path);
      list.push({
        key: c.id,
        name: chapterDisplayName(snapshot.chapters, c),
        color: i % CHAPTER_COLORS,
        pages,
      });
    });
    const unassigned = snapshot.pages.filter((p) => !used.has(p.path));
    if (unassigned.length > 0) {
      list.push({
        key: "unassigned",
        name: null,
        color: null,
        pages: unassigned,
      });
    }
    return list;
  }, [snapshot]);

  if (snapshot.pages.length === 0) return null;
  return (
    <div
      className="rbin-task-preview"
      role="group"
      aria-label={t("「{{name}}」的页面预览", { name: taskTitle || t("未命名") })}
    >
      {sections.map((section) => (
        <div key={section.key} className="rbin-preview-section">
          <div className="rbin-preview-head">
            {section.color !== null && (
              <span
                className={`rbin-dot ch-${section.color}`}
                aria-hidden="true"
              />
            )}
            <span className="rbin-preview-name">
              {section.name ?? t("未分组")}
            </span>
            <span className="rbin-preview-count">
              {t("{{n}} 页", { n: section.pages.length })}
            </span>
          </div>
          <div className="rbin-preview-grid">
            {section.pages.map((p) => (
              <div
                key={p.path}
                className="rbin-preview-thumb"
                title={p.filename}
              >
                <RecycleThumb page={p} />
                <span className="rbin-preview-file">{p.filename}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

interface TaskEntryCardProps {
  entry: RecycleTaskEntry;
  groupTitle: string;
  expanded: boolean;
  onTogglePreview: () => void;
  onRestore: (ids: string[]) => void;
  onPurge: (ids: string[]) => void;
}

/** 整本任务卡片：置顶展示，可展开只读预览，支持还原整本与彻底删除。 */
function TaskEntryCard({
  entry,
  groupTitle,
  expanded,
  onTogglePreview,
  onRestore,
  onPurge,
}: TaskEntryCardProps) {
  const t = useT();
  const title = entry.task.title || groupTitle || t("未命名");
  const hasPages = entry.task.pages.length > 0;
  return (
    <article className="rbin-task-card">
      <div className="rbin-task-main">
        <span className="rbin-task-icon" aria-hidden="true">
          <LayersIcon size={15} />
        </span>
        <div className="rbin-task-info">
          <div className="rbin-task-title">{t("整本任务已移除")}</div>
          <div className="rbin-task-meta">
            {t("{{pages}} 页 · {{chapters}} 话 · 删除于 {{time}}", {
              pages: entry.task.pages.length,
              chapters: entry.task.chapters.length,
              time: formatTime(entry.deletedAt),
            })}
          </div>
        </div>
        <div className="rbin-row-actions">
          {hasPages && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onTogglePreview}
              aria-expanded={expanded}
            >
              {expanded ? t("收起预览") : t("展开预览")}
            </button>
          )}
          <button
            type="button"
            className="btn btn-tonal btn-sm"
            onClick={() => onRestore([entry.id])}
            aria-label={t("还原任务「{{name}}」", { name: title })}
          >
            {t("还原整本")}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm rbin-purge"
            onClick={() => onPurge([entry.id])}
            aria-label={t("彻底删除任务「{{name}}」", { name: title })}
          >
            {t("彻底删除")}
          </button>
        </div>
      </div>
      {expanded && hasPages && (
        <TaskPreview entry={entry} taskTitle={title} />
      )}
    </article>
  );
}

interface PageRowProps {
  entry: RecyclePageEntry;
  /** 所属小节的话名；null 表示未分组 */
  chapterName: string | null;
  /** 小节排序位置（用于话色点） */
  chapterOrder: number;
  showChapterTag: boolean;
  onRestore: (ids: string[]) => void;
  onPurge: (ids: string[]) => void;
}

/** 单页回收站行：缩略图、文件名、原话/原页位/删除时间标签、还原与彻底删除。 */
function PageRow({
  entry,
  chapterName,
  chapterOrder,
  showChapterTag,
  onRestore,
  onPurge,
}: PageRowProps) {
  const t = useT();
  const name = entry.page.filename;
  return (
    <div className="rbin-row">
      <RecycleThumb page={entry.page} />
      <div className="rbin-row-info">
        <div className="rbin-row-name" title={name}>
          {name}
        </div>
        <div className="rbin-row-tags">
          {showChapterTag && (
            <span className="rbin-tag rbin-tag-chapter">
              {chapterName !== null && (
                <span
                  className={`rbin-dot ch-${chapterOrder % CHAPTER_COLORS}`}
                  aria-hidden="true"
                />
              )}
              {chapterName !== null
                ? t("原属「{{name}}」", { name: chapterName })
                : t("未分组")}
            </span>
          )}
          <span className="rbin-tag">
            {t("原第 {{n}} 页", { n: entry.index + 1 })}
          </span>
          <span
            className="rbin-tag rbin-tag-time"
            title={formatFullTime(entry.deletedAt)}
          >
            {t("删除于 {{time}}", { time: formatTime(entry.deletedAt) })}
          </span>
        </div>
      </div>
      <div className="rbin-row-actions">
        <button
          type="button"
          className="btn btn-tonal btn-sm"
          onClick={() => onRestore([entry.id])}
          aria-label={t("还原「{{name}}」", { name })}
        >
          {t("还原")}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm rbin-purge"
          onClick={() => onPurge([entry.id])}
          aria-label={t("彻底删除「{{name}}」", { name })}
        >
          {t("彻底删除")}
        </button>
      </div>
    </div>
  );
}

interface GroupBlockProps {
  group: RecycleTaskGroup;
  entries: import("@/lib/recycleBin").RecycleEntry[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  previewIds: Set<string>;
  onTogglePreview: (id: string) => void;
  onRestore: (ids: string[]) => void;
  onPurge: (ids: string[]) => void;
}

/** 一级任务分组：头部可折叠与整组还原，组内整本快照置顶，单页按原话自适应分小节。 */
function GroupBlock({
  group,
  entries,
  collapsed,
  onToggleCollapse,
  previewIds,
  onTogglePreview,
  onRestore,
  onPurge,
}: GroupBlockProps) {
  const t = useT();
  const title = group.title || t("未命名");
  const groupIds = entriesOfGroup(entries, group.taskId).map((e) => e.id);
  const toggleLabel = collapsed ? t("展开任务分组") : t("收起任务分组");
  return (
    <section
      className={`rbin-group${collapsed ? " collapsed" : ""}`}
      aria-label={title}
    >
      <header className="rbin-group-head">
        <button
          type="button"
          className="rbin-group-toggle"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          aria-label={`${toggleLabel} · ${title}`}
        >
          <span className="rbin-group-chev" aria-hidden="true">
            <ChevronDownIcon size={13} />
          </span>
          <span className="rbin-group-title" title={title}>
            {title}
          </span>
          <span className="rbin-group-count">
            {t("{{n}} 项", { n: group.itemCount })}
          </span>
          <span
            className="rbin-group-time"
            title={formatFullTime(group.latestDeletedAt)}
          >
            {t("最近删除 {{time}}", { time: formatTime(group.latestDeletedAt) })}
          </span>
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm rbin-group-restore"
          onClick={() => onRestore(groupIds)}
          aria-label={`${t("还原本组全部")} · ${title}`}
        >
          {t("还原本组全部")}
        </button>
      </header>
      {!collapsed && (
        <div className="rbin-group-body">
          {group.taskEntries.map((te) => (
            <TaskEntryCard
              key={te.id}
              entry={te}
              groupTitle={title}
              expanded={previewIds.has(te.id)}
              onTogglePreview={() => onTogglePreview(te.id)}
              onRestore={onRestore}
              onPurge={onPurge}
            />
          ))}
          {group.sections.map((section) => (
            <div key={section.key} className="rbin-section">
              {group.showSections && (
                <div className="rbin-section-head">
                  {section.name !== null && (
                    <span
                      className={`rbin-dot ch-${section.order % CHAPTER_COLORS}`}
                      aria-hidden="true"
                    />
                  )}
                  <span className="rbin-section-name">
                    {section.name ?? t("未分组")}
                  </span>
                  <span className="rbin-section-count">
                    {t("{{n}} 项", { n: section.entries.length })}
                  </span>
                </div>
              )}
              <div className="rbin-rows">
                {section.entries.map((entry) => (
                  <PageRow
                    key={entry.id}
                    entry={entry}
                    chapterName={section.name}
                    chapterOrder={section.order}
                    showChapterTag={!group.showSections}
                    onRestore={onRestore}
                    onPurge={onPurge}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * 回收站弹窗：
 * - 一级按原任务折叠分组，组内整本任务卡片置顶（可展开只读预览），
 *   单页记录在来自 2 个及以上原话时自动按原话分小节，否则只显示原话标签；
 * - 单条/整本/整组还原、彻底删除（仅清记录不动磁盘文件）、清空回收站二次确认；
 * - Esc / 点击遮罩关闭，Tab 在弹窗内循环；条目变更后自动清理确认态。
 */
export default function RecycleBinDialog({
  open,
  entries,
  tasks,
  onClose,
  onRestore,
  onPurge,
  onClearAll,
}: RecycleBinDialogProps) {
  const t = useT();
  const cardRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [previewIds, setPreviewIds] = useState<Set<string>>(() => new Set());
  const [confirmClear, setConfirmClear] = useState(false);
  const confirmClearRef = useRef(confirmClear);
  confirmClearRef.current = confirmClear;

  const groups = useMemo(
    () => groupRecycleEntries(entries, tasks),
    [entries, tasks],
  );

  useEffect(() => {
    if (!open) return;
    setConfirmClear(false);
    closeRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (entries.length === 0 && confirmClear) setConfirmClear(false);
  }, [entries.length, confirmClear]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (confirmClearRef.current) setConfirmClear(false);
        else onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const card = cardRef.current;
      if (!card) return;
      const items = card.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && card.contains(active);
      if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  if (!open) return null;

  const toggleCollapsed = (taskId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };

  const togglePreview = (entryId: string) => {
    setPreviewIds((prev) => {
      const next = new Set(prev);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  const itemCount = entries.length;
  const empty = itemCount === 0;

  return (
    <div
      className="modal-overlay recycle-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={cardRef}
        className="recycle-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="recycle-title"
      >
        <header className="rbin-head">
          <span className="rbin-head-icon" aria-hidden="true">
            <TrashIcon size={19} />
          </span>
          <div className="rbin-heading">
            <h2 id="recycle-title" className="rbin-title">
              {t("回收站")}
            </h2>
            <p className="rbin-sub">
              {t("仅保留本次运行，退出后自动清空。")}
              {!empty && ` ${t("共 {{n}} 项待还原", { n: itemCount })}`}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            aria-label={t("关闭")}
            title={t("关闭（Esc）")}
          >
            <CloseIcon size={15} />
          </button>
        </header>

        {empty ? (
          <div className="rbin-empty">
            <span className="rbin-empty-icon" aria-hidden="true">
              <TrashIcon size={26} />
            </span>
            <div className="rbin-empty-title">{t("回收站是空的")}</div>
            <p className="rbin-empty-desc">
              {t("删除的图片与移除的任务会暂存在这里，可随时还原。")}
            </p>
          </div>
        ) : (
          <>
            <div
              className="rbin-list"
              role="region"
              aria-label={t("回收站内容")}
            >
              {groups.map((group) => (
                <GroupBlock
                  key={group.taskId}
                  group={group}
                  entries={entries}
                  collapsed={collapsedIds.has(group.taskId)}
                  onToggleCollapse={() => toggleCollapsed(group.taskId)}
                  previewIds={previewIds}
                  onTogglePreview={togglePreview}
                  onRestore={onRestore}
                  onPurge={onPurge}
                />
              ))}
            </div>
            <footer className="rbin-foot">
              {confirmClear ? (
                <>
                  <span className="rbin-confirm-text" role="alert">
                    {t(
                      "确定清空回收站？共 {{n}} 项，无法恢复，但不会删除磁盘原图。",
                      { n: itemCount },
                    )}
                  </span>
                  <span className="spacer" />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setConfirmClear(false)}
                  >
                    {t("取消")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm rbin-danger"
                    onClick={() => {
                      setConfirmClear(false);
                      onClearAll();
                    }}
                  >
                    {t("确认清空")}
                  </button>
                </>
              ) : (
                <>
                  <span className="rbin-foot-hint">
                    {t("不会删除磁盘原图，仅清除回收站记录")}
                  </span>
                  <span className="spacer" />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm rbin-purge"
                    onClick={() => setConfirmClear(true)}
                  >
                    <TrashIcon size={13} />
                    {t("清空回收站")}
                  </button>
                </>
              )}
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
