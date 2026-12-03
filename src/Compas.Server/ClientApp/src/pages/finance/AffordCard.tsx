import { useState } from "react";
import { financeApi } from "../../api";
import type { FinanceAffordResultDto } from "../../api/types";
import { fmtEur, fmtMonths, parseNumber } from "../../utils/money";
import { errorText } from "../../utils/errors";
import { MoneyField } from "./parts";

const VERDICT_ICON = { yes: "✓", tight: "!", no: "✕" } as const;

/**
 * «¿Me lo puedo permitir?»: el precio de algo, al contado o a plazos, contra tu dinero disponible,
 * tu colchón y lo que ahorras de media al mes. En modo completo deja ajustar colchón, plazo e interés.
 */
export function AffordCard({ full, hasData }: { full?: boolean; hasData: boolean }) {
  const [price, setPrice] = useState<number | null>(null);
  const [mode, setMode] = useState<"cash" | "financed">("cash");
  const [months, setMonths] = useState("24");
  const [rate, setRate] = useState("7");
  const [buffer, setBuffer] = useState("3");
  const [result, setResult] = useState<FinanceAffordResultDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    if (!price || price <= 0) return setError("Escribe cuánto cuesta.");
    setBusy(true);
    setError(null);
    try {
      setResult(
        await financeApi.afford({
          priceCents: price,
          mode,
          months: mode === "financed" ? Math.round(parseNumber(months) ?? 24) : null,
          interestRatePct: mode === "financed" ? (parseNumber(rate) ?? 0) : null,
          bufferMonths: Math.round(parseNumber(buffer) ?? 3),
        }),
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card fin-afford" aria-labelledby="afford-title">
      <h3 id="afford-title">
        ¿Me lo puedo permitir?
        <span>con tus números reales</span>
      </h3>
      <form onSubmit={check} className="fin-afford-form">
        <MoneyField label="¿Cuánto cuesta?" cents={price} onChange={(c) => { setPrice(c); setResult(null); }} />
        <div className="field">
          <label>¿Cómo lo pagarías?</label>
          <div className="segmented fin-seg">
            <button type="button" className={mode === "cash" ? "active" : ""} aria-pressed={mode === "cash"} onClick={() => { setMode("cash"); setResult(null); }}>
              De una vez
            </button>
            <button type="button" className={mode === "financed" ? "active" : ""} aria-pressed={mode === "financed"} onClick={() => { setMode("financed"); setResult(null); }}>
              A plazos
            </button>
          </div>
        </div>
        {mode === "financed" && (
          <div className="field-row">
            <div className="field">
              <label htmlFor="af-months">Plazo (meses)</label>
              <input id="af-months" inputMode="numeric" value={months} onChange={(e) => { setMonths(e.target.value); setResult(null); }} />
            </div>
            <div className="field">
              <label htmlFor="af-rate">Interés anual (%)</label>
              <input id="af-rate" inputMode="decimal" value={rate} onChange={(e) => { setRate(e.target.value); setResult(null); }} />
            </div>
          </div>
        )}
        {full && (
          <div className="field">
            <label htmlFor="af-buffer">Colchón que no quieres tocar (meses de gastos)</label>
            <input id="af-buffer" inputMode="numeric" value={buffer} onChange={(e) => { setBuffer(e.target.value); setResult(null); }} />
          </div>
        )}
        <button className="btn-primary fin-afford-btn" disabled={busy}>
          {busy ? "Calculando…" : "Comprobar"}
        </button>
      </form>
      {error && <p className="fin-error">{error}</p>}
      {!hasData && !result && (
        <p className="fin-hint">Funciona mejor cuando tienes tus cuentas y al menos un mes de movimientos.</p>
      )}

      {result && (
        <div className={"fin-verdict " + result.verdict} role="status">
          <div className="fin-verdict-head">
            <span className="fin-verdict-icon" aria-hidden="true">
              {VERDICT_ICON[result.verdict]}
            </span>
            <strong>{result.headline}</strong>
          </div>
          <ul>
            {result.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          <dl className="fin-verdict-nums">
            <div>
              <dt>Disponible hoy</dt>
              <dd>{fmtEur(result.liquidCents, true)}</dd>
            </div>
            {result.monthlyPaymentCents != null ? (
              <div>
                <dt>Cuota</dt>
                <dd>{fmtEur(result.monthlyPaymentCents)}/mes</dd>
              </div>
            ) : (
              <div>
                <dt>Te quedaría</dt>
                <dd>{fmtEur(result.liquidAfterCents, true)}</dd>
              </div>
            )}
            <div>
              <dt>Ahorras al mes</dt>
              <dd>{fmtEur(result.monthlyFreeCents, true)}</dd>
            </div>
            {result.monthsToSave != null && result.monthsToSave > 0 && (
              <div>
                <dt>Para comprarlo holgado</dt>
                <dd>{fmtMonths(result.monthsToSave)}</dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </section>
  );
}
