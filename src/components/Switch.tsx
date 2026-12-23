interface SwitchProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  desc: string;
  /** 置灰不可操作（仍保留既有状态，仅阻止交互）。 */
  disabled?: boolean;
}

/** 带说明文字的开关行。 */
export default function Switch({ checked, onChange, title, desc, disabled = false }: SwitchProps) {
  return (
    <div className={`switch-row ${disabled ? "disabled" : ""}`}>
      <div className="txt">
        <div className="t">{title}</div>
        <div className="d">{desc}</div>
      </div>
      <button
        type="button"
        className={`switch ${checked ? "on" : ""}`}
        role="switch"
        aria-checked={checked}
        aria-label={title}
        aria-disabled={disabled || undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      />
    </div>
  );
}
