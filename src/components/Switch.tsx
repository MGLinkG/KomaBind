interface SwitchProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  desc: string;
}

/** 带说明文字的开关行。 */
export default function Switch({ checked, onChange, title, desc }: SwitchProps) {
  return (
    <div className="switch-row">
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
        onClick={() => onChange(!checked)}
      />
    </div>
  );
}
