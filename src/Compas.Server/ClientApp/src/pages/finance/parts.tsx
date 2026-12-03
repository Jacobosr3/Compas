import { useEffect, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { centsToInput, parseAmount } from "../../utils/money";
import { SWATCHES } from "./helpers";

/** Modal con formulario: Escape cierra, el contenido va en un portal sobre <body>. */
export function FinModal({
  title,
  children,
  onClose,
  wide,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div
        className={"modal fin-modal" + (wide ? " fin-modal-wide" : "")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Campo de importe en euros que guarda céntimos. Acepta coma o punto decimal. */
export function MoneyField({
  label,
  cents,
  onChange,
  allowNegative,
  autoFocus,
  hint,
  big,
}: {
  label: string;
  cents: number | null;
  onChange: (cents: number | null) => void;
  allowNegative?: boolean;
  autoFocus?: boolean;
  hint?: string;
  big?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(centsToInput(cents));
  // Si el valor cambia desde fuera (p. ej. al reiniciar el formulario), se refleja en el texto.
  useEffect(() => {
    if (parseAmount(text) !== cents) setText(centsToInput(cents));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cents]);
  return (
    <div className={"field" + (big ? " fin-money-big" : "")}>
      <label htmlFor={id}>{label}</label>
      <div className="fin-money-input">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          autoFocus={autoFocus}
          placeholder="0,00"
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            const parsed = parseAmount(v);
            onChange(parsed == null ? null : allowNegative ? parsed : Math.abs(parsed));
          }}
        />
        <span aria-hidden="true">€</span>
      </div>
      {hint && <div className="fin-hint">{hint}</div>}
    </div>
  );
}

export function ColorSwatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="fin-swatches" role="radiogroup" aria-label="Color">
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          className={"fin-swatch" + (value === c ? " on" : "")}
          style={{ background: c }}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  );
}

/** Barra de progreso con estados: normal, cerca del límite (≥ 85 %) y pasado. */
export function ProgressBar({ value, max, color }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? value / max : 0;
  const state = pct > 1 ? "over" : pct >= 0.85 ? "near" : "ok";
  return (
    <div className={"fin-progress " + state} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct * 100)}>
      <span style={{ width: `${Math.min(100, pct * 100)}%`, ...(state === "ok" && color ? { background: color } : {}) }} />
    </div>
  );
}

/** Línea simple (SVG) para el histórico de patrimonio. */
export function Sparkline({ values, height = 56 }: { values: number[]; height?: number }) {
  if (values.length < 2) return null;
  const w = 300;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, height - 4 - ((v - min) / span) * (height - 8)] as const);
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${d} L${w},${height} L0,${height} Z`;
  const up = values[values.length - 1] >= values[0];
  return (
    <svg className={"fin-spark " + (up ? "up" : "down")} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="fin-spark-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#fin-spark-fill)" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Botones de guardar/cancelar/eliminar de los formularios, con el error de la API debajo. */
export function FormActions({
  saving,
  error,
  onCancel,
  onDelete,
  saveLabel = "Guardar",
  disabled,
}: {
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onDelete?: () => void;
  saveLabel?: string;
  disabled?: boolean;
}) {
  return (
    <>
      {error && <p className="fin-error">{error}</p>}
      <div className="modal-actions">
        {onDelete && (
          <button type="button" className="btn-danger modal-delete" onClick={onDelete} disabled={saving}>
            Eliminar
          </button>
        )}
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
        <button type="submit" className="btn-primary" disabled={saving || disabled}>
          {saving ? "Guardando…" : saveLabel}
        </button>
      </div>
    </>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state fin-empty">
      <p>{children}</p>
      {action}
    </div>
  );
}
