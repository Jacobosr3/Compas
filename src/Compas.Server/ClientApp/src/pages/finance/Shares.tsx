import { useEffect, useState } from "react";
import { financeApi } from "../../api";
import type { FinanceShareItemDto } from "../../api/types";
import { errorText } from "../../utils/errors";
import { centsToInput, fmtEur, parseAmount } from "../../utils/money";
import { fmtShortDate, newShareDraft, type ShareDraft } from "./helpers";

/**
 * Editor de un gasto compartido: personas y lo que le toca a cada una.
 * «Repartir a partes iguales» divide el total entre ellas y tú; lo que sobra de redondeo lo pagas tú.
 */
export function SharesEditor({
  totalCents,
  shares,
  onChange,
}: {
  totalCents: number | null;
  shares: ShareDraft[];
  onChange: (shares: ShareDraft[]) => void;
}) {
  const total = totalCents ?? 0;
  const others = shares.reduce((s, x) => s + Math.abs(parseAmount(x.amountText) ?? 0), 0);
  const mine = total - others;

  function update(key: number, patch: Partial<ShareDraft>) {
    onChange(shares.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  }

  function splitEqually() {
    if (!total || shares.length === 0) return;
    const each = Math.floor(total / (shares.length + 1));
    onChange(shares.map((s) => ({ ...s, amountText: centsToInput(each) })));
  }

  return (
    <div className="fin-shares">
      {shares.map((s, i) => (
        <div key={s.key} className="fin-share-row">
          <input
            aria-label={`Nombre de la persona ${i + 1}`}
            placeholder="Nombre"
            maxLength={60}
            value={s.name}
            autoFocus={i === shares.length - 1 && !s.name}
            onChange={(e) => update(s.key, { name: e.target.value })}
          />
          <div className="fin-money-input">
            <input
              aria-label={`Lo que le toca a ${s.name || `la persona ${i + 1}`}`}
              inputMode="decimal"
              placeholder="0,00"
              value={s.amountText}
              onChange={(e) => update(s.key, { amountText: e.target.value })}
            />
            <span aria-hidden="true">€</span>
          </div>
          <button type="button" className="icon-btn" aria-label={`Quitar a ${s.name || "esta persona"}`} onClick={() => onChange(shares.filter((x) => x.key !== s.key))}>
            ✕
          </button>
        </div>
      ))}
      <div className="fin-share-actions">
        <button type="button" className="btn-ghost" onClick={() => onChange([...shares, newShareDraft()])}>
          + Persona
        </button>
        {shares.length > 0 && total > 0 && (
          <button type="button" className="btn-ghost" onClick={splitEqually}>
            Repartir a partes iguales
          </button>
        )}
      </div>
      {shares.length > 0 && (
        <p className={"fin-hint" + (mine < 0 ? " neg" : "")}>
          {mine < 0
            ? `Entre todos pagan ${fmtEur(-mine)} más que el total.`
            : `Se resta el total (${fmtEur(total)}) de la cuenta. Tu parte: ${fmtEur(mine)}; te deben ${fmtEur(others)} cada vez.`}
        </p>
      )}
    </div>
  );
}

/**
 * Lista de lo que te deben, agrupada por cargo. Marcar a una persona crea un ingreso con su parte en la cuenta
 * del gasto; desmarcarla lo borra.
 */
export function SharesChecklist({
  items,
  onChanged,
  grouped = true,
}: {
  items: FinanceShareItemDto[];
  onChanged: () => void;
  grouped?: boolean;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Cambio optimista: la casilla responde al momento y se deshace si la API falla.
  const [override, setOverride] = useState<Record<number, boolean>>({});
  useEffect(() => setOverride({}), [items]);
  const isPaid = (x: FinanceShareItemDto) => override[x.id] ?? x.paid;

  async function toggle(item: FinanceShareItemDto) {
    const paid = isPaid(item);
    setBusy(item.id);
    setError(null);
    setOverride((o) => ({ ...o, [item.id]: !paid }));
    try {
      await (paid ? financeApi.shareUnpaid(item.id) : financeApi.sharePaid(item.id));
      onChanged();
    } catch (err) {
      setOverride((o) => ({ ...o, [item.id]: paid }));
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  const groups = new Map<number, FinanceShareItemDto[]>();
  for (const it of items) groups.set(it.transactionId, [...(groups.get(it.transactionId) ?? []), it]);

  return (
    <>
      {error && <p className="fin-error">{error}</p>}
      <div className="fin-owed">
        {[...groups.values()].map((list) => {
          const first = list[0];
          const pending = list.filter((x) => !isPaid(x)).reduce((s, x) => s + x.amountCents, 0);
          return (
            <div key={first.transactionId} className="fin-owed-group">
              {grouped && (
                <div className="fin-owed-head">
                  <span>
                    {first.concept} · {fmtShortDate(first.date)}
                  </span>
                  {pending > 0 && <b>{fmtEur(pending)}</b>}
                </div>
              )}
              <ul>
                {list.map((x) => (
                  <li key={x.id}>
                    <label className={"fin-owed-row" + (isPaid(x) ? " paid" : "")}>
                      <input type="checkbox" checked={isPaid(x)} disabled={busy === x.id} onChange={() => toggle(x)} />
                      <span className="fin-owed-name">{x.name}</span>
                      <span className="fin-owed-state">{isPaid(x) ? `cobrado${x.paidDate ? " el " + fmtShortDate(x.paidDate) : ""}` : "pendiente"}</span>
                      <b>{fmtEur(x.amountCents)}</b>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </>
  );
}
