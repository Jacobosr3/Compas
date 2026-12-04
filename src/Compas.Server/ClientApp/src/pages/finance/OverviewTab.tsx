import type { FinanceOverviewDto } from "../../api/types";
import { fmtEur, fmtSigned } from "../../utils/money";
import { useState } from "react";
import { financeApi } from "../../api";
import { useApiData } from "../../hooks/useApiData";
import { SharesChecklist } from "./Shares";
import { Empty, ProgressBar, Sparkline } from "./parts";
import { ACCOUNT_ICON, fmtMonthLabel, fmtShortDate } from "./helpers";
import type { FinTab } from "./FinancePage";

/** Resumen: patrimonio neto, el mes en curso, lo que te deben, presupuestos, próximos cargos y cuentas. */
export function OverviewTab({
  data,
  onGo,
  onAddAccount,
  onAddTx,
  onChanged,
}: {
  data: FinanceOverviewDto | null;
  onGo: (tab: FinTab) => void;
  onAddAccount: () => void;
  onAddTx: () => void;
  onChanged: () => void;
}) {
  if (!data) return <div className="card fin-skeleton" aria-busy="true" />;

  if (!data.hasData) {
    return (
      <>
        <section className="card fin-onboard">
          <h3>Empieza en tres pasos</h3>
          <ol>
            <li>
              <b>Crea tus cuentas</b> con el saldo que tienen hoy: banco, ahorro, efectivo.
            </li>
            <li>
              <b>Apunta tus movimientos</b> o importa el CSV que descargas de tu banco.
            </li>
            <li>
              <b>Pregunta antes de comprar</b> en Simular: te diremos si te lo puedes permitir sin tocar tu colchón.
            </li>
          </ol>
          <div className="fin-onboard-actions">
            <button className="btn-primary" onClick={onAddAccount}>
              Crear mi primera cuenta
            </button>
            <button className="btn-secondary" onClick={() => onGo("importar")}>
              Importar CSV
            </button>
          </div>
        </section>
      </>
    );
  }

  const hist = data.history.map((h) => h.netWorthCents);
  // Diferencia desde la última nómina (o desde el cierre del mes anterior si no hay nómina).
  const delta = data.history.length >= 2 || data.periodFromPayday ? data.netWorthCents - data.netWorthAtPeriodStartCents : null;
  const since = data.periodFromPayday
    ? `desde la nómina del ${fmtShortDate(data.periodStart)}`
    : `desde el cierre de ${fmtMonthLabel(data.history[data.history.length - 2]?.month ?? data.month)}`;
  const saved = data.monthIncomeCents - data.monthExpenseCents;
  const maxCat = Math.max(1, ...data.monthByCategory.map((c) => c.amountCents));
  const visibleAccounts = data.accounts.filter((a) => !a.isArchived);

  return (
    <>
      <section className="card fin-hero" aria-label="Patrimonio neto">
        <div className="fin-hero-top">
          <div>
            <div className="fin-eyebrow">Patrimonio neto</div>
            <div className={"fin-hero-num" + (data.netWorthCents < 0 ? " neg" : "")}>{fmtEur(data.netWorthCents)}</div>
            {delta != null && (
              <div className={"fin-delta " + (delta >= 0 ? "up" : "down")}>
                {fmtSigned(delta, true)} <span>{since}</span>
              </div>
            )}
          </div>
          <button className="btn-ghost" onClick={() => onGo("patrimonio")}>
            Ver detalle ›
          </button>
        </div>
        <Sparkline values={hist} />
        <div className="fin-hero-months" aria-hidden="true">
          <span>{fmtMonthLabel(data.history[0].month)}</span>
          <span>Hoy</span>
        </div>
        <div className="fin-hero-split">
          <div>
            <span>Disponible</span>
            <b>{fmtEur(data.liquidCents, true)}</b>
          </div>
          <div>
            <span>Inversiones</span>
            <b>{fmtEur(data.investmentsCents, true)}</b>
          </div>
          <div>
            <span>Deudas</span>
            <b className={data.debtsCents ? "neg" : ""}>{data.debtsCents ? "−" : ""}{fmtEur(data.debtsCents, true)}</b>
          </div>
        </div>
      </section>

      <div className="fin-grid">
        <section className="card fin-month">
          <h3>
            {data.periodFromPayday ? `Desde la nómina del ${fmtShortDate(data.periodStart)}` : fmtMonthLabel(data.month, true)}
            <button className="link-btn" onClick={() => onGo("movimientos")}>
              Movimientos ›
            </button>
          </h3>
          <div className="fin-month-nums">
            <div>
              <span>Ingresos</span>
              <b className="pos">{fmtEur(data.monthIncomeCents, true)}</b>
            </div>
            <div>
              <span>Gastos</span>
              <b>{fmtEur(data.monthExpenseCents, true)}</b>
            </div>
            <div>
              <span>Ahorro</span>
              <b className={saved >= 0 ? "pos" : "neg"}>{fmtSigned(saved, true)}</b>
            </div>
          </div>
          {data.monthByCategory.length === 0 ? (
            <Empty action={<button className="btn-secondary" onClick={onAddTx}>Añadir gasto</button>}>{data.periodFromPayday ? "Aún no hay gastos desde la nómina." : "Aún no hay gastos este mes."}</Empty>
          ) : (
            <ul className="fin-catbars">
              {data.monthByCategory.slice(0, 6).map((c) => (
                <li key={c.categoryId ?? "none"}>
                  <span className="fin-catbar-label">
                    <span aria-hidden="true">{c.emoji || "•"}</span> {c.name}
                  </span>
                  <span className="fin-catbar-track">
                    <span style={{ width: `${(c.amountCents / maxCat) * 100}%`, background: c.color }} />
                  </span>
                  <b>{fmtEur(c.amountCents, true)}</b>
                </li>
              ))}
            </ul>
          )}
          {data.monthsOfData > 0 && (
            <p className="fin-hint">
              {data.periodFromPayday
                ? `De nómina a nómina ingresas de media ${fmtEur(data.avgMonthlyIncomeCents, true)} y gastas ${fmtEur(data.avgMonthlyExpenseCents, true)} (${
                    data.monthsOfData === 1 ? "último periodo completo" : `últimos ${data.monthsOfData} periodos completos`
                  }).`
                : `De media ingresas ${fmtEur(data.avgMonthlyIncomeCents, true)} y gastas ${fmtEur(data.avgMonthlyExpenseCents, true)} al mes (últimos ${
                    data.monthsOfData
                  } ${data.monthsOfData === 1 ? "mes" : "meses"} completos).`}
            </p>
          )}
        </section>

        <section className="card">
          <h3>
            Presupuestos
            <button className="link-btn" onClick={() => onGo("presupuestos")}>
              {data.budgets.length ? "Editar ›" : "Crear ›"}
            </button>
          </h3>
          {data.budgets.length === 0 ? (
            <p className="empty-mini">Pon un límite mensual a las categorías en las que más se te va el dinero.</p>
          ) : (
            <ul className="fin-budget-mini">
              {data.budgets.slice(0, 5).map((b) => (
                <li key={b.id}>
                  <div className="fin-budget-mini-head">
                    <span>
                      {b.categoryEmoji} {b.categoryName}
                    </span>
                    <span className={b.spentCents > b.monthlyLimitCents + b.carryCents ? "neg" : ""}>
                      {fmtEur(b.spentCents, true)} / {fmtEur(b.monthlyLimitCents + b.carryCents, true)}
                    </span>
                  </div>
                  <ProgressBar value={b.spentCents} max={Math.max(b.monthlyLimitCents + b.carryCents, 1)} color={b.categoryColor} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {data.pendingSharesCount > 0 && (
          <OwedCard cents={data.pendingSharesCents} count={data.pendingSharesCount} onChanged={onChanged} />
        )}

        <section className="card">
          <h3>
            Próximos 30 días
            <button className="link-btn" onClick={() => onGo("recurrentes")}>
              Recurrentes ›
            </button>
          </h3>
          {data.upcoming.length === 0 ? (
            <p className="empty-mini">Nada programado. Añade la nómina, el alquiler o tus suscripciones como recurrentes.</p>
          ) : (
            <ul className="fin-upcoming">
              {data.upcoming.map((u) => (
                <li key={u.recurringId + u.date}>
                  <span className="fin-up-date">{fmtShortDate(u.date)}</span>
                  <span className="fin-up-name">
                    {u.categoryEmoji} {u.name}
                  </span>
                  <b className={u.kind === "income" ? "pos" : ""}>{fmtSigned(u.kind === "income" ? u.amountCents : -u.amountCents)}</b>
                </li>
              ))}
            </ul>
          )}
          {data.recurringPosted > 0 && (
            <p className="fin-hint">
              Se {data.recurringPosted === 1 ? "ha registrado 1 recurrente" : `han registrado ${data.recurringPosted} recurrentes`} que vencían.
            </p>
          )}
        </section>

        <section className="card fin-accounts-mini">
          <h3>
            Cuentas
            <button className="link-btn" onClick={onAddAccount}>
              + Nueva
            </button>
          </h3>
          <ul>
            {visibleAccounts.map((a) => (
              <li key={a.id}>
                <span className="fin-acc-dot" style={{ background: a.color }} aria-hidden="true" />
                <span className="fin-acc-name">
                  {ACCOUNT_ICON[a.type]} {a.name}
                </span>
                <b className={a.balanceCents < 0 ? "neg" : ""}>{fmtEur(a.balanceCents)}</b>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

/** «Te deben»: total pendiente de gastos compartidos; al desplegarlo se marca quién ya ha pagado (crea su ingreso). */
function OwedCard({ cents, count, onChanged }: { cents: number; count: number; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const items = useApiData(() => (open ? financeApi.shares({}) : Promise.resolve([])), [open, cents, count]);
  return (
    <section className="card fin-owed-mini">
      <h3>
        Te deben
        <button className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Ocultar" : "Marcar cobros ›"}
        </button>
      </h3>
      <div className="fin-hero-num small">{fmtEur(cents)}</div>
      <p className="fin-hint">
        {count} {count === 1 ? "parte pendiente" : "partes pendientes"} de gastos compartidos.
      </p>
      {open && items.data && items.data.length > 0 && (
        <SharesChecklist
          items={items.data}
          onChanged={() => {
            items.reload();
            onChanged();
          }}
        />
      )}
    </section>
  );
}
