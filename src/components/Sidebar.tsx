import { useEffect, useRef, useState } from "react";
import type { ComicTask } from "@/types";
import { CollapseIcon, ExpandIcon, PencilIcon, PlusIcon, ScanIcon } from "./Icons";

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
  onRemove: (id: string) => void;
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
  onRemove,
}: SidebarProps) {
  const toggleLabel = collapsed ? "展开任务队列" : "收起任务队列";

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
          {!collapsed && <div className="sidebar-title">任务队列 · {tasks.length}</div>}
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
            title="扫描文件夹（每个子目录一本）"
            aria-label="扫描文件夹"
          >
            {collapsed ? <ScanIcon size={16} /> : "扫描文件夹"}
          </button>
          <button
            className={`btn btn-ghost btn-sm ${collapsed ? "rail-btn" : ""}`}
            onClick={onCreateTask}
            disabled={busy}
            title="创建任务（选择文件夹或图片）"
            aria-label="创建任务"
          >
            {collapsed ? <PlusIcon size={16} /> : "创建任务"}
          </button>
        </div>
      </div>

      {collapsed ? (
        <div className="sidebar-rail">
          {tasks.map((t) => (
            <button
              key={t.id}
              className={`rail-dot ${t.id === activeId ? "active" : ""}`}
              onClick={() => onSelect(t.id)}
              title={`${t.title || "未命名"} · ${t.pages.length} 页`}
              aria-label={`${t.title || "未命名"}，${t.pages.length} 页`}
              aria-current={t.id === activeId ? "true" : undefined}
            >
              {t.pages.length}
            </button>
          ))}
        </div>
      ) : (
        <div className="task-list">
          {tasks.length === 0 ? (
            <div className="sidebar-empty">
              还没有任务。
              <br />
              扫描文件夹自动生成多本，
              <br />
              或创建任务新建一本。
            </div>
          ) : (
            tasks.map((t) => (
              <div
                key={t.id}
                className={`task-item ${t.id === activeId ? "active" : ""}`}
                onClick={() => onSelect(t.id)}
                role="button"
                tabIndex={0}
              >
                {t.id === editingId ? (
                  <input
                    ref={inputRef}
                    className="task-rename-input"
                    value={draftTitle}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onBlur={() => commitRename(t)}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitRename(t);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                    aria-label="重命名任务"
                  />
                ) : (
                  <span
                    className="t-title"
                    title={t.title}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      startRename(t);
                    }}
                  >
                    {t.title || "未命名"}
                  </span>
                )}
                {t.id !== editingId && <span className="t-count">{t.pages.length}p</span>}
                {t.id !== editingId && (
                  <>
                    <button
                      className="t-edit"
                      title="重命名"
                      aria-label={`重命名任务 ${t.title || "未命名"}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        startRename(t);
                      }}
                    >
                      <PencilIcon size={13} />
                    </button>
                    <button
                      className="t-del"
                      title="移除任务"
                      aria-label={`移除任务 ${t.title || "未命名"}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemove(t.id);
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
    </aside>
  );
}
