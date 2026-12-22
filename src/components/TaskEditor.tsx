import { useState } from "react";
import PageList, { type PageViewMode } from "./PageList";
import SettingsDrawer from "./SettingsDrawer";
import SortMenu, { type SortKey, type SortState } from "./SortMenu";
import { PlusIcon } from "./Icons";
import type { ComicTask, PackOptions, PageImage } from "@/types";

interface TaskEditorProps {
  task: ComicTask;
  options: PackOptions;
  viewMode: PageViewMode;
  busy: boolean;
  sortState: SortState;
  onViewModeChange: (mode: PageViewMode) => void;
  onChange: (patch: Partial<ComicTask>) => void;
  onPagesChange: (pages: PageImage[]) => void;
  onSortSelect: (key: SortKey) => void;
  onSortToggleDir: () => void;
  onAddImages: () => void;
  onRemovePage: (index: number) => void;
  onRenamePage: (index: number, newStem: string) => void;
  onOptionsChange: (patch: Partial<PackOptions>) => void;
}

/** 主编辑区：全屏沉浸式页序 + 悬浮工具条 + 悬浮设置按钮/右侧抽屉。 */
export default function TaskEditor({
  task,
  options,
  viewMode,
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
}: TaskEditorProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="stage">
      {/* 悬浮工具条：当前书名、页数、视图切换、排序下拉、添加图片 */}
      <div className="float-bar">
        <span className="fb-title" title={task.title}>
          {task.title || "未命名"}
        </span>
        <span className="fb-count">{task.pages.length} 页</span>
        <span className="fb-sep" />
        <div className="view-toggle" role="group" aria-label="图片展示方式">
          <button
            className={viewMode === "list" ? "active" : ""}
            onClick={() => onViewModeChange("list")}
            title="列表视图"
          >
            ☰ 列表
          </button>
          <button
            className={viewMode === "grid" ? "active" : ""}
            onClick={() => onViewModeChange("grid")}
            title="网格视图"
          >
            ▦ 网格
          </button>
        </div>
        <SortMenu
          value={sortState}
          disabled={busy}
          onSelect={onSortSelect}
          onToggleDir={onSortToggleDir}
        />
        <button
          className="btn btn-tonal btn-sm fb-add"
          onClick={onAddImages}
          disabled={busy}
          title="向当前任务追加图片（可多选）"
        >
          <PlusIcon size={13} />
          添加图片
        </button>
      </div>

      {/* 页序占满整个舞台；无页时显示占位提示 */}
      {task.pages.length === 0 ? (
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
          <div className="se-title">这本书还没有图片</div>
          <div className="se-desc">
            点击下方按钮向当前任务追加图片，支持一次多选。
            <br />
            删除的图片可通过提示条上的「撤销」恢复。
          </div>
          <button className="btn btn-tonal btn-sm" onClick={onAddImages}>
            <PlusIcon size={13} />
            添加图片
          </button>
        </div>
      ) : (
        <PageList
          pages={task.pages}
          onReorder={onPagesChange}
          onRemove={onRemovePage}
          onRename={onRenamePage}
          viewMode={viewMode}
        />
      )}

      {/* 右下角悬浮入口：打开书籍信息与打包选项抽屉 */}
      <button
        className="fab"
        onClick={() => setDrawerOpen(true)}
        title="书籍信息与打包选项"
        aria-label="书籍信息与打包选项"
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
        书籍信息 · 选项
      </button>

      <SettingsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        task={task}
        options={options}
        onChange={onChange}
        onOptionsChange={onOptionsChange}
      />
    </div>
  );
}
