import { useEffect } from "react";
import Switch from "./Switch";
import {
  CHAPTER_COLORS,
  chapterRangeLabel,
  pagesOfChapter,
  unassignedPages,
} from "@/lib/chapters";
import type { ComicTask, PackOptions, ReadingDirection } from "@/types";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  task: ComicTask;
  options: PackOptions;
  busy: boolean;
  onChange: (patch: Partial<ComicTask>) => void;
  onOptionsChange: (patch: Partial<PackOptions>) => void;
  /** 按话导出（如有未分组页会先弹确认） */
  onExportAllChapters: () => void;
  /** 关闭抽屉并切到「分话」视图 */
  onManageChapters: () => void;
}

const DIR_OPTIONS: { value: ReadingDirection; label: string }[] = [
  { value: "LeftToRight", label: "从左往右" },
  { value: "RightToLeft", label: "从右往左（日漫）" },
];

/** 右侧滑出抽屉：「打包信息」（书籍信息 + 分话 + 打包选项），不挤压页序布局。 */
export default function SettingsDrawer({
  open,
  onClose,
  task,
  options,
  busy,
  onChange,
  onOptionsChange,
  onExportAllChapters,
  onManageChapters,
}: SettingsDrawerProps) {
  const unassignedCount = unassignedPages(task.pages, task.chapters).length;
  const assignedCount = task.pages.length - unassignedCount;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      <div
        className={`drawer-scrim ${open ? "open" : ""}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`drawer ${open ? "open" : ""}`}
        aria-hidden={!open}
        aria-label="打包信息"
      >
        <header className="drawer-head">
          <div className="card-title" style={{ marginBottom: 0 }}>
            <span className="dot" />
            打包信息
          </div>
          <button
            className="btn btn-icon btn-ghost"
            onClick={onClose}
            title="关闭（Esc）"
            aria-label="关闭"
          >
            ✕
          </button>
        </header>

        <div className="drawer-body">
          <section className="drawer-section">
            <div className="drawer-section-title">书籍信息</div>
            <div className="field">
              <label>书名（同时作为输出文件名；分话时为「书名-话名.cbz」）</label>
              <input
                className="input"
                value={task.title}
                placeholder="例如：海贼王 第01卷"
                onChange={(e) => onChange({ title: e.target.value })}
              />
            </div>
            <div className="form-grid">
              <div className="field">
                <label>作者</label>
                <input
                  className="input"
                  value={task.author}
                  placeholder="可选"
                  onChange={(e) => onChange({ author: e.target.value })}
                />
              </div>
              <div className="field">
                <label>系列</label>
                <input
                  className="input"
                  value={task.series}
                  placeholder="可选"
                  onChange={(e) => onChange({ series: e.target.value })}
                />
              </div>
              <div className="field">
                <label>卷号</label>
                <input
                  className="input"
                  value={task.volume}
                  placeholder="可选"
                  onChange={(e) => onChange({ volume: e.target.value })}
                />
              </div>
            </div>
            <div className="field">
              <label>阅读方向</label>
              <div className="seg">
                {DIR_OPTIONS.map((d) => (
                  <button
                    key={d.value}
                    className={task.readingDirection === d.value ? "active" : ""}
                    onClick={() => onChange({ readingDirection: d.value })}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="drawer-section">
            <div className="drawer-section-title">分话</div>
            {task.chapters.length > 0 ? (
              <>
                <div className="drawer-chapter-summary">
                  已分 <b>{task.chapters.length}</b> 话 · 已分话 <b>{assignedCount}</b> 页
                  {unassignedCount > 0 ? (
                    <>
                      {" "}
                      · 未分组 <b>{unassignedCount}</b> 页
                    </>
                  ) : null}
                </div>
                <ul className="drawer-chapter-list">
                  {task.chapters.map((c, i) => {
                    const count = pagesOfChapter(task.pages, c).length;
                    return (
                      <li
                        key={c.id}
                        className={`drawer-chapter-item ch-${i % CHAPTER_COLORS}`}
                      >
                        <span className="cg-dot" aria-hidden="true" />
                        <span className="dci-name" title={c.name}>
                          {c.name}
                        </span>
                        <span className="dci-meta">
                          {count} 页 · {chapterRangeLabel(task.pages, c)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <div className="drawer-note">
                  按话导出为「书名-话名.cbz」；未分组页不会自动进入任何话，导出前会提示是否另存为「书名-未分组.cbz」。
                </div>
                <div className="drawer-chapter-actions">
                  <button
                    type="button"
                    className="btn btn-tonal btn-sm"
                    onClick={onExportAllChapters}
                    disabled={busy}
                    title="按话分别导出为 CBZ（如有未分组页会先确认）"
                  >
                    导出全部话
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={onManageChapters}
                    disabled={busy}
                    title="打开「分话」视图，可重命名、删除或单独导出每话"
                  >
                    管理分话
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="drawer-note">
                  尚未分话。在页序区点击「选择分话」，勾选页面后可打包为 1 话；之后每话导出为「书名-话名.cbz」。
                </div>
                <div className="drawer-chapter-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={onManageChapters}
                    disabled={busy}
                  >
                    管理分话
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="drawer-section">
            <div className="drawer-section-title">打包选项</div>
            <div className="drawer-note">以下选项对整本打包与每个分话同样生效。</div>
            <Switch
              checked={options.padZeroes}
              onChange={(v) => onOptionsChange({ padZeroes: v })}
              title="补零重命名"
              desc="页面命名为 001、002…，避免阅读器把第 10 页排在第 2 页前。建议开启。"
            />
            <Switch
              checked={options.writeComicinfo}
              onChange={(v) => onOptionsChange({ writeComicinfo: v })}
              title="写入 ComicInfo.xml"
              desc="记录书名、作者、卷号、页数与阅读方向，媒体库可展示；日漫右翻依赖此文件。"
            />
          </section>
        </div>
      </aside>
    </>
  );
}
