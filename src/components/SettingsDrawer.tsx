import { useEffect } from "react";
import Switch from "./Switch";
import type { ComicTask, PackOptions, ReadingDirection } from "@/types";

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  task: ComicTask;
  options: PackOptions;
  onChange: (patch: Partial<ComicTask>) => void;
  onOptionsChange: (patch: Partial<PackOptions>) => void;
}

const DIR_OPTIONS: { value: ReadingDirection; label: string }[] = [
  { value: "LeftToRight", label: "从左往右" },
  { value: "RightToLeft", label: "从右往左（日漫）" },
];

/** 右侧滑出抽屉：书籍信息 + 打包选项，不挤压页序布局。 */
export default function SettingsDrawer({
  open,
  onClose,
  task,
  options,
  onChange,
  onOptionsChange,
}: SettingsDrawerProps) {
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
        aria-label="书籍信息与打包选项"
      >
        <header className="drawer-head">
          <div className="card-title" style={{ marginBottom: 0 }}>
            <span className="dot" />
            书籍信息 · 打包选项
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
              <label>书名（同时作为输出文件名）</label>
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
            <div className="drawer-section-title">打包选项</div>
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
