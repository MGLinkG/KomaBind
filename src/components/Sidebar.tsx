import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import type { ComicTask } from "@/types";
import {
  ArchiveIcon,
  CollapseIcon,
  ExpandIcon,
  PencilIcon,
  PlusIcon,
  ScanIcon,
  TrashIcon,
} from "./Icons";

interface SidebarProps {
  tasks: ComicTask[];
  activeId: string | null;
  busy: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
  onRenameTask: (id: string, title: string) => void;
  onScan: () => void;
  onCreateTask: () => void;
  /** 导入 CBZ 漫画包（可多选，每本一个任务） */
  onImportCbz: () => void;
  onRemove: (id: string) => void;
  /** 回收站记录数：底部入口的数量角标 */
  recycleCount: number;
  onOpenRecycle: () => void;
}

/** 左侧任务队列：可展开/收起，收起态为图标条；任务名支持行内重命名。 */
export default function Sidebar({
  tasks,
  activeId,
  busy,
  collapsed,
  onToggle,
  onSelect,
  onRenameTask,
  onScan,
  onCreateTask,
  onImportCbz,
  onRemove,
  recycleCount,
  onOpenRecycle,
}: SidebarProps) {
  const tr = useT();
  const toggleLabel = collapsed ? tr("展开任务队列") : tr("收起任务队列");

  // 任务名行内重命名状态
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    if (!editingId) return;
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
  }, [editingId]);

  const startRename = (task: ComicTask) => {
    doneRef.current = false;
    setDraftTitle(task.title || "");
    setEditingId(task.id);
  };

  const commitRename = (task: ComicTask) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const next = draftTitle.trim();
    setEditingId(null);
    if (!next || next === (task.title || "")) return;
    onRenameTask(task.id, next);
  };

  const cancelRename = () => {
    doneRef.current = true;
    setEditingId(null);
  };

  return (
    <aside className={`sidebar ${collapsed ? "collapsed" : ""}`}>
      <div className="sidebar-head">
        <div className="sidebar-toprow">
          {!collapsed && (
            <div className="sidebar-title">{tr("任务队列 · {{n}}", { n: tasks.length })}</div>
          )}
          <button
            className="btn btn-icon btn-ghost sidebar-toggle"
            onClick={onToggle}
            title={toggleLabel}
            aria-label={toggleLabel}
            aria-expanded={!collapsed}
          >
            {collapsed ? <ExpandIcon size={15} /> : <CollapseIcon size={15} />}
          </button>
        </div>
        <div className={`row ${collapsed ? "col" : ""}`}>
          <button
            className={`btn btn-tonal btn-sm ${collapsed ? "rail-btn" : ""}`}
            onClick={onScan}
            disabled={busy}
            title={tr("扫描文件夹（每个子目录一本）")}
            aria-label={tr("扫描文件夹")}
          >
            {collapsed ? <ScanIcon size={16} /> : tr("扫描文件夹")}
          </button>
          <button
            className={`btn btn-ghost btn-sm ${collapsed ? "rail-btn" : ""}`}
            onClick={onCreateTask}
            disabled={busy}
            title={tr("创建任务（选择文件夹或图片）")}
            aria-label={tr("创建任务")}
          >
            {collapsed ? <PlusIcon size={16} /> : tr("创建任务")}
          </button>
        </div>
        <div className={`row ${collapsed ? "col" : ""}`}>
          <button
            className={`btn btn-ghost btn-sm ${collapsed ? "rail-btn" : ""}`}
            onClick={onImportCbz}
            disabled={busy}
            title={tr("导入 CBZ 漫画包（可多选，每本一个任务）")}
            aria-label={tr("导入 CBZ")}
          >
            {collapsed ? <ArchiveIcon size={16} /> : (
              <>
                <ArchiveIcon size={14} />
                {tr("导入 CBZ")}
              </>
            )}
          </button>
        </div>
      </div>

      {collapsed ? (
        <div className="sidebar-rail">
          {tasks.map((task) => (
            <button
              key={task.id}
              className={`rail-dot ${task.id === activeId ? "active" : ""}`}
              onClick={() => onSelect(task.id)}
              title={tr("{{title}} · {{n}} 页", {
                title: task.title || tr("未命名"),
                n: task.pages.length,
              })}
              aria-label={tr("{{title}}，{{n}} 页", {
                title: task.title || tr("未命名"),
                n: task.pages.length,
              })}
              aria-current={task.id === activeId ? "true" : undefined}
            >
              {task.pages.length}
            </button>
          ))}
        </div>
      ) : (
        <div className="task-list">
          {tasks.length === 0 ? (
            <div className="sidebar-empty">
              {tr("还没有任务。")}
              <br />
              {tr("扫描文件夹自动生成多本，")}
              <br />
              {tr("或创建任务新建一本。")}
            </div>
          ) : (
            tasks.map((task) => (
              <div
                key={task.id}
                className={`task-item ${task.id === activeId ? "active" : ""}`}
                onClick={() => onSelect(task.id)}
                role="button"
                tabIndex={0}
              >
                {task.id === editingId ? (
                  <input
                    ref={inputRef}
                    className="task-rename-input"
                    value={draftTitle}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onBlur={() => commitRename(task)}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitRename(task);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                    aria-label={tr("重命名任务")}
                  />
                ) : (
                  <span
                    className="t-title"
                    title={task.title}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      startRename(task);
                    }}
                  >
                    {task.title || tr("未命名")}
                  </span>
                )}
                {task.id !== editingId && <span className="t-count">{task.pages.length}p</span>}
                {task.id !== editingId && (
                  <>
                    <button
                      className="t-edit"
                      title={tr("重命名")}
                      aria-label={tr("重命名任务 {{title}}", {
                        title: task.title || tr("未命名"),
                      })}
                      onClick={(e) => {
                        e.stopPropagation();
                        startRename(task);
                      }}
                    >
                      <PencilIcon size={13} />
                    </button>
                    <button
                      className="t-del"
                      title={tr("移除任务")}
                      aria-label={tr("移除任务 {{title}}", {
                        title: task.title || tr("未命名"),
                      })}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemove(task.id);
                      }}
                    >
                      ×
                    </button>
                  </>
                )}
              </div>
            ))
          )}
        </div>
      )}

      <div className="sidebar-foot">
        <button
          type="button"
          className={`btn btn-ghost btn-sm sidebar-recycle${collapsed ? " rail-btn" : ""}`}
          onClick={onOpenRecycle}
          title={
            recycleCount > 0
              ? tr("回收站（{{n}} 项）", { n: recycleCount })
              : tr("回收站")
          }
          aria-label={
            recycleCount > 0
              ? tr("回收站（{{n}} 项）", { n: recycleCount })
              : tr("回收站")
          }
        >
          <TrashIcon size={15} />
          {!collapsed && (
            <span className="sidebar-recycle-label">{tr("回收站")}</span>
          )}
          {recycleCount > 0 && (
            <span className="recycle-badge" aria-hidden="true">
              {recycleCount > 99 ? "99+" : recycleCount}
            </span>
          )}
        </button>
      </div>
    </aside>
  );
}
