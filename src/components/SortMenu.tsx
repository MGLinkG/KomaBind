import { useEffect, useRef, useState } from "react";
import { useT, type TKey } from "@/i18n";
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, ChevronDownIcon } from "./Icons";

export type SortKey = "filename" | "modified" | "created" | "size" | "original";
export type SortDir = "asc" | "desc";

export interface SortState {
  key: SortKey;
  dir: SortDir;
}

export const DEFAULT_SORT: SortState = { key: "filename", dir: "asc" };

export const SORT_OPTIONS: { key: SortKey; label: string; hint?: string }[] = [
  { key: "filename", label: "文件名", hint: "自然排序" },
  { key: "modified", label: "修改时间" },
  { key: "created", label: "创建时间" },
  { key: "size", label: "文件大小" },
  { key: "original", label: "原始顺序", hint: "扫描时" },
];

/** 校验从 localStorage 读出的排序偏好是否合法。 */
export function isValidSortState(v: unknown): v is SortState {
  if (!v || typeof v !== "object") return false;
  const { key, dir } = v as { key?: unknown; dir?: unknown };
  return (
    SORT_OPTIONS.some((o) => o.key === key) && (dir === "asc" || dir === "desc")
  );
}

interface SortMenuProps {
  value: SortState;
  disabled?: boolean;
  /** 选择排序字段（点击当前已选项时由调用方忽略，仅关闭菜单） */
  onSelect: (key: SortKey) => void;
  /** 点击右侧箭头：立即翻转正/倒序 */
  onToggleDir: () => void;
}

/**
 * 排序分段胶囊：
 * - 左半「字段名 ▾」：点击展开菜单选择排序字段；
 * - 右半「↑/↓」：单独的方向按钮，点一下立即翻转正/倒序（悬停有文字提示气泡）；
 * - 菜单内点击任意项只关闭菜单，不再负责翻转方向。
 */
export default function SortMenu({
  value,
  disabled,
  onSelect,
  onToggleDir,
}: SortMenuProps) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = SORT_OPTIONS.find((o) => o.key === value.key) ?? SORT_OPTIONS[0];
  const DirIcon = value.dir === "asc" ? ArrowUpIcon : ArrowDownIcon;
  const dirTip =
    value.dir === "asc"
      ? tr("当前正序，点击切换为倒序")
      : tr("当前倒序，点击切换为正序");

  // 点击外部 / Esc 关闭菜单
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className={`sort-menu ${open ? "open" : ""}`} ref={rootRef}>
      <div className="sort-capsule" role="group" aria-label={tr("排序方式与方向")}>
        <button
          type="button"
          className="sort-field-btn"
          disabled={disabled}
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="listbox"
          aria-expanded={open}
          title={tr("选择排序字段")}
        >
          <span className="sort-field-label">{tr(current.label as TKey)}</span>
          <ChevronDownIcon size={12} />
        </button>
        <span className="sort-divider" aria-hidden="true" />
        <button
          type="button"
          className="sort-dir-btn"
          disabled={disabled}
          onClick={() => {
            setOpen(false);
            onToggleDir();
          }}
          data-tip={dirTip}
          aria-label={dirTip}
        >
          <DirIcon size={14} />
        </button>
      </div>

      {open && (
        <div className="sort-pop" role="listbox" aria-label={tr("排序字段")}>
          {SORT_OPTIONS.map((o) => {
            const active = o.key === value.key;
            return (
              <button
                key={o.key}
                type="button"
                role="option"
                aria-selected={active}
                className={`sort-item ${active ? "active" : ""}`}
                onClick={() => {
                  setOpen(false);
                  onSelect(o.key);
                }}
              >
                <span className="sort-item-main">
                  <span className="sort-item-label">{tr(o.label as TKey)}</span>
                  {o.hint && <span className="sort-item-hint">{tr(o.hint as TKey)}</span>}
                </span>
                {active && <CheckIcon size={13} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
