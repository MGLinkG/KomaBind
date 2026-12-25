import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import { hasNameConflict, uniqueNameWithSuffix } from "@/lib/nameConflicts";

export interface NameConflictDialogProps {
  /** 重名对象类型：任务（书名）或话（章节） */
  kind: "task" | "chapter";
  /** 触发冲突的名称（用于提示已存在同名对象） */
  initialName: string;
  /** 同级已有名称列表（用于实时判断与生成后缀，不含自身） */
  existingNames: readonly string[];
  onCancel: () => void;
  /** 返回确认后的最终名称：已改名为不重复名称时原样返回，仍重名时返回自动追加后缀后的名称 */
  onConfirm: (finalName: string) => void;
}

/**
 * 重名冲突弹窗：
 * - 提示已存在同名任务/话，提供输入框直接改名；
 * - 实时展示结果：新名称可用则使用新名称；未修改或仍重名时自动追加 ` (2)`、` (3)`… 后缀。
 */
export default function NameConflictDialog({
  kind,
  initialName,
  existingNames,
  onCancel,
  onConfirm,
}: NameConflictDialogProps) {
  const t = useT();
  const [draft, setDraft] = useState(initialName);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  useEffect(() => {
    // 捕获阶段拦截 Esc：避免同时关闭下层仍打开的任务命名 / 章节命名等弹窗
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKey, true);
    const el = inputRef.current;
    if (el) {
      el.focus();
      el.select();
    }
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const trimmed = draft.trim();
  const duplicate = trimmed !== "" && hasNameConflict(existingNames, trimmed);
  const finalName = trimmed
    ? duplicate
      ? uniqueNameWithSuffix(trimmed, existingNames)
      : trimmed
    : "";
  const submit = () => {
    if (!finalName) return;
    onConfirm(finalName);
  };

  const title = kind === "task" ? t("任务名称重复") : t("话名重复");
  const desc =
    kind === "task"
      ? t("已存在同名任务「{{name}}」，请修改名称。", { name: initialName })
      : t("已存在同名话「{{name}}」，请修改名称。", { name: initialName });
  const label = kind === "task" ? t("任务名") : t("话名");
  const hint = !trimmed
    ? t("请输入名称。")
    : duplicate
      ? t("当前名称仍重复，继续后将自动改为「{{name}}」。", { name: finalName })
      : t("名称可用，继续后将使用「{{name}}」。", { name: finalName });

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="create-dialog name-conflict-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="name-conflict-title"
        aria-describedby="name-conflict-desc"
      >
        <header className="create-head">
          <div className="create-title" id="name-conflict-title">
            {title}
          </div>
          <button
            className="btn btn-icon btn-ghost"
            onClick={onCancel}
            title={t("关闭（Esc）")}
            aria-label={t("关闭")}
          >
            ✕
          </button>
        </header>

        <div className="create-body">
          <div className="create-desc name-conflict-desc" id="name-conflict-desc">
            {desc}
          </div>

          <div className="field">
            <label htmlFor="name-conflict-input">{label}</label>
            <input
              id="name-conflict-input"
              ref={inputRef}
              className="input"
              value={draft}
              placeholder={initialName}
              aria-invalid={duplicate || !trimmed}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  submit();
                }
              }}
            />
          </div>

          <div
            className={`name-conflict-hint${duplicate || !trimmed ? " warn" : " ok"}`}
            role="status"
          >
            {hint}
          </div>

          <div className="create-hint">
            {t("重名比较会忽略首尾空白与大小写。")}
          </div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onCancel}>
            {t("取消")}
          </button>
          <button
            className="btn btn-primary"
            onClick={submit}
            disabled={!trimmed}
            title={
              duplicate
                ? t("当前名称仍重复，继续后将自动改为「{{name}}」。", {
                    name: finalName,
                  })
                : undefined
            }
          >
            {t("确认")}
          </button>
        </footer>
      </div>
    </div>
  );
}
