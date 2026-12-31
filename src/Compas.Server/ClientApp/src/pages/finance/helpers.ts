import { useState } from "react";
import { errorText } from "../../utils/errors";
import { centsToInput, parseAmount } from "../../utils/money";
import type { FinanceAccountType, FinanceFrequency, FinanceHoldingKind } from "../../api/types";

// Etiquetas, formatos y utilidades compartidas por las pantallas de Finanzas.

export const ACCOUNT_TYPES: { value: FinanceAccountType; label: string; icon: string }[] = [
  { value: "bank", label: "Cuenta bancaria", icon: "🏦" },
  { value: "savings", label: "Ahorro", icon: "🐖" },
  { value: "cash", label: "Efectivo", icon: "💵" },
  { value: "investment", label: "Inversión", icon: "📈" },
  { value: "other", label: "Otra", icon: "💳" },
];
export const ACCOUNT_LABEL = Object.fromEntries(ACCOUNT_TYPES.map((t) => [t.value, t.label])) as Record<string, string>;
export const ACCOUNT_ICON = Object.fromEntries(ACCOUNT_TYPES.map((t) => [t.value, t.icon])) as Record<string, string>;

export const HOLDING_KINDS: { value: FinanceHoldingKind; label: string }[] = [
  { value: "fund", label: "Fondo" },
  { value: "etf", label: "ETF" },
  { value: "stock", label: "Acción" },
  { value: "crypto", label: "Cripto" },
  { value: "savings", label: "Cuenta remunerada" },
  { value: "other", label: "Otro" },
];
export const HOLDING_LABEL = Object.fromEntries(HOLDING_KINDS.map((t) => [t.value, t.label])) as Record<string, string>;

export const FREQUENCIES: { value: FinanceFrequency; label: string; every: string }[] = [
  { value: "monthly", label: "Mensual", every: "cada mes" },
  { value: "weekly", label: "Semanal", every: "cada semana" },
  { value: "yearly", label: "Anual", every: "cada año" },
];
export const FREQ_EVERY = Object.fromEntries(FREQUENCIES.map((f) => [f.value, f.every])) as Record<string, string>;

export const SWATCHES = ["#22d3ee", "#38bdf8", "#6366f1", "#a855f7", "#ec4899", "#f43f5e", "#f97316", "#eab308", "#22c55e", "#10b981", "#94a3b8"];

/** "2026-12-03" → "3 dic" (o con año si no es el actual). */
export function fmtShortDate(date: string): string {
  const d = new Date(date + "T00:00:00");
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

export function fmtMonthLabel(month: string, long = false): string {
  const d = new Date(month + "-01T00:00:00");
  const s = d.toLocaleDateString("es-ES", { month: long ? "long" : "short", year: long ? "numeric" : undefined });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Envuelve una acción async con estado de guardado y mensaje de error limpio. */
export function useSaver() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<unknown>, onDone?: () => void) {
    setSaving(true);
    setError(null);
    try {
      await action();
      onDone?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }
  return { saving, error, setError, run };
}


// ---- gastos compartidos ----

export interface ShareDraft {
  key: number;
  name: string;
  amountText: string;
}

let nextKey = 1;
export const newShareDraft = (name = "", amountCents: number | null = null): ShareDraft => ({
  key: nextKey++,
  name,
  amountText: amountCents == null ? "" : centsToInput(amountCents),
});

/** Convierte el borrador a lo que espera la API (o lanza un error legible). */
export function sharesFromDrafts(drafts: ShareDraft[]) {
  return drafts
    .filter((d) => d.name.trim() || d.amountText.trim())
    .map((d) => {
      const name = d.name.trim();
      const cents = parseAmount(d.amountText);
      if (!name) throw new Error("Falta el nombre de alguna persona.");
      if (!cents || cents <= 0) throw new Error(`Indica cuánto le toca a ${name}.`);
      return { name, amountCents: Math.abs(cents) };
    });
}

