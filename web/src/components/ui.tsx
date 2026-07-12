import type { ReactNode } from "react";

export function Card({
  title,
  desc,
  children,
  right,
}: {
  title?: string;
  desc?: string;
  children: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="card">
      {(title || right) && (
        <div className="row" style={{ marginBottom: desc ? 4 : 12 }}>
          {title && <h3>{title}</h3>}
          <div className="spacer" />
          {right}
        </div>
      )}
      {desc && <p className="card-desc">{desc}</p>}
      {children}
    </div>
  );
}

export function Stat({
  label,
  value,
  unit,
  sub,
  color,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: string;
  color?: string;
}) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="value" style={color ? { color } : undefined}>
        {value}
        {unit && <span className="unit">{unit}</span>}
      </div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
    </div>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <Field label={label}>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </Field>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button
          key={o.value}
          className={value === o.value ? "active" : ""}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Badge({ ok, children }: { ok?: boolean; children: ReactNode }) {
  const cls = ok === undefined ? "badge" : ok ? "badge ok" : "badge err";
  return (
    <span className={cls}>
      {ok !== undefined && <span className="dot" />}
      {children}
    </span>
  );
}

export function fmt(n: number, digits = 0): string {
  return n.toLocaleString("pt-BR", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
