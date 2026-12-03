import { useEffect, useMemo, useState } from "react";
import { financeApi } from "../../api";
import { useApiData } from "../../hooks/useApiData";
import type { FinanceAccountDto, FinanceCategoryDto, FinanceTransactionDto, FinanceTxKind } from "../../api/types";
import { toDateInputValue } from "../../utils/format";
import { fmtEur, fmtSigned } from "../../utils/money";
import { Empty } from "./parts";
import { fmtMonthLabel } from "./helpers";

function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  return { from: `${month}-01`, to: toDateInputValue(new Date(y, m, 0)) };
}
function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function dayLabel(date: string) {
  const today = toDateInputValue(new Date());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (date === today) return "Hoy";
  if (date === toDateInputValue(y)) return "Ayer";
  const s = new Date(date + "T00:00:00").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Signo del movimiento visto desde la cuenta filtrada (una transferencia resta en origen y suma en destino). */
function signed(t: FinanceTransactionDto, accountId: number | null): number {
  if (t.kind === "income") return t.amountCents;
  if (t.kind === "expense") return -t.amountCents;
  if (accountId != null) return t.transferAccountId === accountId ? t.amountCents : -t.amountCents;
  return 0;
}

export function TransactionsTab({
  accounts,
  categories,
  version,
  onEdit,
  onAdd,
}: {
  accounts: FinanceAccountDto[];
  categories: FinanceCategoryDto[];
  version: number;
  onEdit: (tx: FinanceTransactionDto) => void;
  onAdd: () => void;
}) {
  const [month, setMonth] = useState(() => toDateInputValue(new Date()).slice(0, 7));
  const [kind, setKind] = useState<FinanceTxKind | "">("");
  const [accountId, setAccountId] = useState<number | null>(null);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  // Con búsqueda se mira en todo el historial; sin ella, solo el mes elegido.
  const range = debouncedQ ? {} : monthBounds(month);
  const list = useApiData(
    () =>
      financeApi.transactions({
        ...range,
        kind: kind || undefined,
        accountId: accountId ?? undefined,
        categoryId: categoryId ?? undefined,
        q: debouncedQ || undefined,
        limit: 1000,
      }),
    [month, kind, accountId, categoryId, debouncedQ, version],
  );

  const txs = useMemo(() => list.data ?? [], [list.data]);
  const groups = useMemo(() => {
    const map = new Map<string, FinanceTransactionDto[]>();
    for (const t of txs) map.set(t.date, [...(map.get(t.date) ?? []), t]);
    return [...map.entries()];
  }, [txs]);
  const income = txs.filter((t) => t.kind === "income").reduce((s, t) => s + t.amountCents, 0);
  const expense = txs.filter((t) => t.kind === "expense").reduce((s, t) => s + t.amountCents, 0);
  const isCurrent = month === toDateInputValue(new Date()).slice(0, 7);
  const filtered = !!(kind || accountId || categoryId || debouncedQ);

  return (
    <>
      <div className="fin-filters">
        {!debouncedQ && (
          <div className="fin-month-nav">
            <button className="icon-btn" aria-label="Mes anterior" onClick={() => setMonth(shiftMonth(month, -1))}>
              ‹
            </button>
            <span>{fmtMonthLabel(month, true)}</span>
            <button className="icon-btn" aria-label="Mes siguiente" onClick={() => setMonth(shiftMonth(month, 1))} disabled={isCurrent}>
              ›
            </button>
          </div>
        )}
        <input className="fin-search" type="search" placeholder="Buscar concepto, categoría o cuenta" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as FinanceTxKind | "")}>
          <option value="">Todos los tipos</option>
          <option value="expense">Gastos</option>
          <option value="income">Ingresos</option>
          <option value="transfer">Transferencias</option>
        </select>
        <select aria-label="Cuenta" value={accountId ?? ""} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Todas las cuentas</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <select aria-label="Categoría" value={categoryId ?? ""} onChange={(e) => setCategoryId(e.target.value === "" ? null : Number(e.target.value))}>
          <option value="">Todas las categorías</option>
          <option value="0">Sin categoría</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.emoji} {c.name}
            </option>
          ))}
        </select>
        {filtered && (
          <button
            className="btn-ghost"
            onClick={() => {
              setKind("");
              setAccountId(null);
              setCategoryId(null);
              setQ("");
            }}
          >
            Quitar filtros
          </button>
        )}
      </div>

      <div className="fin-totals">
        <span>
          Ingresos <b className="pos">{fmtEur(income)}</b>
        </span>
        <span>
          Gastos <b>{fmtEur(expense)}</b>
        </span>
        <span>
          Balance <b className={income - expense >= 0 ? "pos" : "neg"}>{fmtSigned(income - expense)}</b>
        </span>
        <span className="fin-count">{txs.length} movimientos</span>
      </div>

      {list.status === "loading" && txs.length === 0 && <div className="card fin-skeleton" aria-busy="true" />}
      {list.status === "error" && <p className="fin-error">{list.error}</p>}
      {list.status === "ok" && txs.length === 0 && (
        <Empty action={!filtered && accounts.length > 0 ? <button className="btn-primary" onClick={onAdd}>Añadir movimiento</button> : undefined}>
          {accounts.length === 0
            ? "Crea primero una cuenta en Patrimonio."
            : filtered
              ? "Ningún movimiento coincide con los filtros."
              : "No hay movimientos este mes."}
        </Empty>
      )}

      <div className="fin-days">
        {groups.map(([date, items]) => {
          const dayTotal = items.reduce((s, t) => s + (t.kind === "transfer" ? 0 : signed(t, null)), 0);
          return (
            <section key={date} className="fin-day">
              <h4>
                <span>{dayLabel(date)}</span>
                {dayTotal !== 0 && <span className={dayTotal > 0 ? "pos" : ""}>{fmtSigned(dayTotal)}</span>}
              </h4>
              <ul className="card fin-tx-list">
                {items.map((t) => {
                  const amount = signed(t, accountId);
                  return (
                    <li key={t.id}>
                      <button className="fin-tx" onClick={() => onEdit(t)}>
                        <span className="fin-tx-icon" style={{ background: t.kind === "transfer" ? "var(--color-canvas)" : (t.categoryColor ?? "#64748b") + "33" }} aria-hidden="true">
                          {t.isInvestment ? "📈" : t.kind === "transfer" ? "⇄" : t.categoryEmoji || "•"}
                        </span>
                        <span className="fin-tx-main">
                          <span className="fin-tx-title">
                            {t.note || (t.isInvestment ? "Aportación" : t.kind === "transfer" ? "Transferencia" : t.categoryName) || "Sin concepto"}
                          </span>
                          <span className="fin-tx-meta">
                            {t.kind === "transfer" ? `${t.accountName} → ${t.transferAccountName ?? t.holdingName ?? "inversión borrada"}` : `${t.categoryName ?? "Sin categoría"} · ${t.accountName}`}
                            {t.recurringId && <span className="fin-tag">recurrente</span>}
                          </span>
                        </span>
                        <span className={"fin-tx-amount " + (t.kind === "transfer" && amount === 0 ? "neutral" : amount > 0 ? "pos" : "")}>
                          {t.kind === "transfer" && amount === 0 ? fmtEur(t.amountCents) : fmtSigned(amount)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}
