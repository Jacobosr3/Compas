import { useState } from "react";
import { financeApi } from "../../api";
import { useApiData } from "../../hooks/useApiData";
import type { FinanceBudgetDto, FinanceCategoryDto } from "../../api/types";
import { ConfirmModal } from "../../components/ConfirmModal";
import { toDateInputValue } from "../../utils/format";
import { fmtEur } from "../../utils/money";
import { Empty, FinModal, FormActions, MoneyField, ProgressBar } from "./parts";
import { fmtMonthLabel, fmtShortDate, useSaver } from "./helpers";

function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Presupuestos por categoría de gasto, de nómina a nómina: cuánto llevas, cuánto te queda y lo arrastrado del tramo anterior. */
export function BudgetsTab({ categories, version, onChanged }: { categories: FinanceCategoryDto[]; version: number; onChanged: () => void }) {
  const current = toDateInputValue(new Date()).slice(0, 7);
  const [month, setMonth] = useState(current);
  const budgets = useApiData(() => financeApi.budgets(month), [month, version]);
  const [editing, setEditing] = useState<FinanceBudgetDto | "new" | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const undo = useSaver();

  const list = budgets.data ?? [];
  const avail = (b: FinanceBudgetDto) => b.monthlyLimitCents + b.carryCents;
  const limit = list.reduce((s, b) => s + avail(b), 0);
  const spent = list.reduce((s, b) => s + Math.min(b.spentCents, Math.max(avail(b), 0)), 0);
  const spentAll = list.reduce((s, b) => s + b.spentCents, 0);
  const carryAll = list.reduce((s, b) => s + b.carryCents, 0);
  const isReset = list.some((b) => b.isReset);
  const hasCarry = list.some((b) => b.carryCents !== 0);
  const range = list[0]?.periodFromPayday ? `${fmtShortDate(list[0].periodStart)} – ${fmtShortDate(list[0].periodEnd)}` : null;
  const left = limit - spentAll;
  const free = categories.filter((c) => c.kind === "expense" && !c.isArchived && !list.some((b) => b.categoryId === c.id));

  return (
    <>
      <div className="fin-filters">
        <div className="fin-month-nav">
          <button className="icon-btn" aria-label="Mes anterior" onClick={() => setMonth(shiftMonth(month, -1))}>
            ‹
          </button>
          <span>
            {fmtMonthLabel(month, true)}
            {range && <small className="fin-period-range">{range}</small>}
          </span>
          <button className="icon-btn" aria-label="Mes siguiente" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month === current}>
            ›
          </button>
        </div>
        <button className="btn-secondary" onClick={() => setEditing("new")} disabled={free.length === 0}>
          + Presupuesto
        </button>
      </div>

      {list.length > 0 && (
        <section className="card fin-budget-total">
          <div className="fin-budget-total-head">
            <div>
              <div className="fin-eyebrow">{left >= 0 ? "Te queda" : "Te has pasado"}</div>
              <div className={"fin-hero-num small" + (left < 0 ? " neg" : "")}>{fmtEur(Math.abs(left))}</div>
            </div>
          </div>
          <ProgressBar value={spentAll} max={Math.max(limit, 1)} />
          <p className="fin-hint">
            {fmtEur(spentAll)} de {fmtEur(limit)} disponibles{carryAll !== 0 ? ` (${carryAll > 0 ? "+" : "−"}${fmtEur(Math.abs(carryAll))} arrastrados del tramo anterior)` : ""}
            {spent < spentAll ? `; ${fmtEur(spentAll - spent)} por encima en alguna categoría` : ""}. Lo que sobre o falte pasa al siguiente tramo.
          </p>
          {month === current &&
            (isReset ? (
              <button
                className="btn-secondary fin-budget-reset"
                disabled={undo.saving}
                onClick={() =>
                  undo.run(financeApi.undoResetBudgets, () => {
                    budgets.reload();
                    onChanged();
                  })
                }
              >
                ↩ Volver a contar meses anteriores
              </button>
            ) : (
              <button className="btn-secondary fin-budget-reset" onClick={() => setConfirmReset(true)} disabled={!hasCarry}>
                {hasCarry ? "↺ Reiniciar presupuestos" : "Sin nada arrastrado de meses anteriores"}
              </button>
            ))}
          {undo.error && <p className="fin-hint neg">{undo.error}</p>}
        </section>
      )}

      {budgets.status === "ok" && list.length === 0 && (
        <Empty action={<button className="btn-primary" onClick={() => setEditing("new")}>Crear presupuesto</button>}>
          Elige una categoría (supermercado, restaurantes, ocio…) y ponle un límite al mes.
        </Empty>
      )}

      <ul className="fin-budgets">
        {list.map((b) => {
          const available = avail(b);
          const rest = available - b.spentCents;
          const pct = available > 0 ? Math.round((b.spentCents / available) * 100) : b.spentCents > 0 ? 999 : 0;
          return (
            <li key={b.id}>
              <button className="card fin-budget" onClick={() => setEditing(b)}>
                <div className="fin-budget-head">
                  <span className="fin-budget-name">
                    <span className="fin-tx-icon" style={{ background: b.categoryColor + "33" }} aria-hidden="true">
                      {b.categoryEmoji || "•"}
                    </span>
                    {b.categoryName}
                  </span>
                  <span className={"fin-budget-pct" + (pct > 100 ? " neg" : pct >= 85 ? " warn" : "")}>{pct} %</span>
                </div>
                <ProgressBar value={b.spentCents} max={Math.max(available, 1)} color={b.categoryColor} />
                <div className="fin-budget-foot">
                  <span>
                    {fmtEur(b.spentCents)} de {fmtEur(available)}
                  </span>
                  <span className={rest < 0 ? "neg" : ""}>{rest >= 0 ? `quedan ${fmtEur(rest)}` : `${fmtEur(-rest)} de más`}</span>
                </div>
                {b.carryCents !== 0 && (
                  <div className="fin-budget-carry">
                    {fmtEur(b.monthlyLimitCents)} {b.carryCents > 0 ? "+" : "−"} {fmtEur(Math.abs(b.carryCents))}{" "}
                    {b.carryCents > 0 ? "que te sobraron" : "que te pasaste"} en tramos anteriores
                  </div>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {confirmReset && (
        <ConfirmModal
          title="Reiniciar presupuestos"
          message="Cada categoría vuelve a su límite normal, sin lo que te sobró o te pasaste en meses anteriores. Lo que ya has gastado en este tramo sigue contando y no se borra ningún gasto. Podrás deshacerlo durante este tramo con el mismo botón."
          confirmLabel="Reiniciar"
          onConfirm={async () => {
            await financeApi.resetBudgets();
            budgets.reload();
            onChanged();
          }}
          onCancel={() => setConfirmReset(false)}
        />
      )}

      {editing && (
        <BudgetModal
          budget={editing === "new" ? null : editing}
          categories={editing === "new" ? free : categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            budgets.reload();
            onChanged();
          }}
        />
      )}
    </>
  );
}

function BudgetModal({
  budget,
  categories,
  onClose,
  onSaved,
}: {
  budget: FinanceBudgetDto | null;
  categories: FinanceCategoryDto[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const expense = categories.filter((c) => c.kind === "expense");
  const [categoryId, setCategoryId] = useState(budget?.categoryId ?? expense[0]?.id ?? 0);
  const [limit, setLimit] = useState<number | null>(budget?.monthlyLimitCents ?? null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { saving, error, setError, run } = useSaver();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!limit || limit <= 0) return setError("Pon un límite mayor que 0.");
    run(() => financeApi.upsertBudget(categoryId, limit), () => {
      onSaved();
      onClose();
    });
  }

  return (
    <FinModal title={budget ? `Presupuesto de ${budget.categoryName}` : "Nuevo presupuesto"} onClose={onClose}>
      <form onSubmit={submit}>
        {!budget && (
          <div className="field">
            <label htmlFor="b-cat">Categoría</label>
            <select id="b-cat" value={categoryId} onChange={(e) => setCategoryId(Number(e.target.value))}>
              {expense.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.emoji} {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <MoneyField label="Límite al mes" cents={limit} onChange={setLimit} autoFocus />
        <p className="fin-hint">
          Va de nómina a nómina (o por meses si no tienes nómina). Lo que te sobre se suma al siguiente tramo y lo que te pases se resta.
        </p>
        <FormActions saving={saving} error={error} onCancel={onClose} onDelete={budget ? () => setConfirmDelete(true) : undefined} />
      </form>
      {confirmDelete && budget && (
        <ConfirmModal
          title="Quitar presupuesto"
          message={`La categoría ${budget.categoryName} se quedará sin límite mensual.`}
          confirmLabel="Quitar"
          onConfirm={async () => {
            await financeApi.deleteBudget(budget.id);
            onSaved();
            onClose();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </FinModal>
  );
}
