import { useMemo, useState } from "react";
import { amortization, fmtEur, fmtMonths, fmtPct, loanPayment, monthsToGoal, parseNumber, savingsProjection } from "../../utils/money";
import { AffordCard } from "./AffordCard";
import type { FinanceAccountDto } from "../../api/types";
import { MoneyField, Sparkline } from "./parts";

type Sim = "afford" | "loan" | "mortgage" | "savings";
const SIMS: { id: Sim; label: string }[] = [
  { id: "afford", label: "¿Me lo puedo permitir?" },
  { id: "loan", label: "Préstamo" },
  { id: "mortgage", label: "Hipoteca" },
  { id: "savings", label: "Ahorro" },
];

/** Simuladores. Todo se calcula en el navegador salvo el «¿me lo puedo permitir?», que usa tus datos. */
export function SimulateTab({ hasData, accounts }: { hasData: boolean; accounts: FinanceAccountDto[] }) {
  const [sim, setSim] = useState<Sim>("afford");
  return (
    <>
      <div className="segmented fin-subtabs" role="tablist">
        {SIMS.map((s) => (
          <button key={s.id} role="tab" aria-selected={sim === s.id} className={sim === s.id ? "active" : ""} onClick={() => setSim(s.id)}>
            {s.label}
          </button>
        ))}
      </div>
      {sim === "afford" && <AffordCard full hasData={hasData} accounts={accounts} />}
      {sim === "loan" && <LoanSim />}
      {sim === "mortgage" && <MortgageSim />}
      {sim === "savings" && <SavingsSim />}
    </>
  );
}

function num(text: string, fallback = 0) {
  return parseNumber(text) ?? fallback;
}

function LoanSim() {
  const [amount, setAmount] = useState<number | null>(1_500_000);
  const [rate, setRate] = useState("7,5");
  const [months, setMonths] = useState("48");
  const [showTable, setShowTable] = useState(false);
  const m = Math.max(1, Math.min(480, Math.round(num(months, 1))));
  const r = Math.max(0, Math.min(100, num(rate)));
  const rows = useMemo(() => amortization(amount ?? 0, r, m), [amount, r, m]);
  const payment = loanPayment(amount ?? 0, r, m);
  const interest = rows.reduce((s, x) => s + x.interestCents, 0);

  return (
    <section className="card fin-sim">
      <h3>Simulador de préstamo</h3>
      <div className="fin-sim-grid">
        <div>
          <MoneyField label="Importe" cents={amount} onChange={setAmount} />
          <div className="field-row">
            <div className="field">
              <label htmlFor="l-rate">Interés anual (TIN %)</label>
              <input id="l-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="l-m">Plazo (meses)</label>
              <input id="l-m" inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
            </div>
          </div>
        </div>
        <div className="fin-sim-result">
          <div className="fin-eyebrow">Cuota mensual</div>
          <div className="fin-hero-num">{fmtEur(payment)}</div>
          <dl className="fin-verdict-nums">
            <div>
              <dt>Intereses</dt>
              <dd>{fmtEur(interest)}</dd>
            </div>
            <div>
              <dt>Total a pagar</dt>
              <dd>{fmtEur((amount ?? 0) + interest)}</dd>
            </div>
            <div>
              <dt>Plazo</dt>
              <dd>{fmtMonths(m)}</dd>
            </div>
          </dl>
        </div>
      </div>
      <button className="btn-ghost" onClick={() => setShowTable(!showTable)}>
        {showTable ? "Ocultar cuadro de amortización" : "Ver cuadro de amortización"}
      </button>
      {showTable && <AmortTable rows={rows} />}
    </section>
  );
}

function AmortTable({ rows }: { rows: ReturnType<typeof amortization> }) {
  // En plazos largos se agrupa por años para que la tabla sea legible.
  const byYear = rows.length > 36;
  const data = byYear
    ? Array.from({ length: Math.ceil(rows.length / 12) }, (_, y) => {
        const slice = rows.slice(y * 12, y * 12 + 12);
        return {
          label: `Año ${y + 1}`,
          payment: slice.reduce((s, x) => s + x.paymentCents, 0),
          interest: slice.reduce((s, x) => s + x.interestCents, 0),
          principal: slice.reduce((s, x) => s + x.principalCents, 0),
          balance: slice[slice.length - 1].balanceCents,
        };
      })
    : rows.map((x) => ({ label: `Mes ${x.month}`, payment: x.paymentCents, interest: x.interestCents, principal: x.principalCents, balance: x.balanceCents }));
  return (
    <div className="table-scroll fin-amort">
      <table>
        <thead>
          <tr>
            <th>{byYear ? "Año" : "Mes"}</th>
            <th>Pagado</th>
            <th>Intereses</th>
            <th>Capital</th>
            <th>Pendiente</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <td>{d.label}</td>
              <td>{fmtEur(d.payment)}</td>
              <td>{fmtEur(d.interest)}</td>
              <td>{fmtEur(d.principal)}</td>
              <td>{fmtEur(d.balance)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MortgageSim() {
  const [price, setPrice] = useState<number | null>(25_000_000);
  const [downPct, setDownPct] = useState("20");
  const [costsPct, setCostsPct] = useState("10");
  const [years, setYears] = useState("30");
  const [rate, setRate] = useState("2,9");
  const [income, setIncome] = useState<number | null>(null);
  const p = price ?? 0;
  const down = Math.round((p * Math.max(0, Math.min(100, num(downPct)))) / 100);
  const costs = Math.round((p * Math.max(0, Math.min(30, num(costsPct)))) / 100);
  const loan = Math.max(0, p - down);
  const months = Math.max(1, Math.min(40, Math.round(num(years, 1)))) * 12;
  const r = Math.max(0, Math.min(100, num(rate)));
  const payment = loanPayment(loan, r, months);
  const interest = useMemo(() => amortization(loan, r, months).reduce((s, x) => s + x.interestCents, 0), [loan, r, months]);
  const ratio = income && income > 0 ? (payment / income) * 100 : null;

  return (
    <section className="card fin-sim">
      <h3>Simulador de hipoteca</h3>
      <div className="fin-sim-grid">
        <div>
          <MoneyField label="Precio de la vivienda" cents={price} onChange={setPrice} />
          <div className="field-row">
            <div className="field">
              <label htmlFor="m-down">Entrada (%)</label>
              <input id="m-down" inputMode="decimal" value={downPct} onChange={(e) => setDownPct(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="m-costs">Impuestos y gastos (%)</label>
              <input id="m-costs" inputMode="decimal" value={costsPct} onChange={(e) => setCostsPct(e.target.value)} />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="m-years">Plazo (años)</label>
              <input id="m-years" inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="m-rate">Interés (TIN %)</label>
              <input id="m-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
          </div>
          <MoneyField label="Ingresos netos al mes (opcional)" cents={income} onChange={setIncome} />
        </div>
        <div className="fin-sim-result">
          <div className="fin-eyebrow">Cuota mensual</div>
          <div className="fin-hero-num">{fmtEur(payment)}</div>
          <dl className="fin-verdict-nums">
            <div>
              <dt>Necesitas ahorrado</dt>
              <dd>{fmtEur(down + costs, true)}</dd>
            </div>
            <div>
              <dt>Préstamo</dt>
              <dd>{fmtEur(loan, true)}</dd>
            </div>
            <div>
              <dt>Intereses totales</dt>
              <dd>{fmtEur(interest, true)}</dd>
            </div>
            {ratio != null && (
              <div>
                <dt>De tus ingresos</dt>
                <dd className={ratio > 35 ? "neg" : "pos"}>{fmtPct(Math.round(ratio * 10) / 10)}</dd>
              </div>
            )}
          </dl>
          <p className="fin-hint">
            Los bancos suelen financiar hasta el 80 % del precio y piden que la cuota no pase del 30-35 % de tus ingresos. Impuestos y gastos son una
            estimación: dependen de tu comunidad y de si es nueva o de segunda mano.
          </p>
        </div>
      </div>
    </section>
  );
}

function SavingsSim() {
  const [initial, setInitial] = useState<number | null>(100_000);
  const [monthly, setMonthly] = useState<number | null>(30_000);
  const [rate, setRate] = useState("3");
  const [years, setYears] = useState("10");
  const [goal, setGoal] = useState<number | null>(null);
  const months = Math.max(1, Math.min(60, Math.round(num(years, 1)))) * 12;
  const r = Math.max(0, Math.min(50, num(rate)));
  const points = useMemo(() => savingsProjection(initial ?? 0, monthly ?? 0, r, months), [initial, monthly, r, months]);
  const last = points[points.length - 1];
  const toGoal = goal ? monthsToGoal(initial ?? 0, monthly ?? 0, r, goal) : null;

  return (
    <section className="card fin-sim">
      <h3>Simulador de ahorro</h3>
      <div className="fin-sim-grid">
        <div>
          <MoneyField label="Ya tienes" cents={initial} onChange={setInitial} />
          <MoneyField label="Aportas al mes" cents={monthly} onChange={setMonthly} />
          <div className="field-row">
            <div className="field">
              <label htmlFor="s-rate">Rentabilidad anual (%)</label>
              <input id="s-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="s-years">Años</label>
              <input id="s-years" inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} />
            </div>
          </div>
          <MoneyField label="Meta (opcional)" cents={goal} onChange={setGoal} />
        </div>
        <div className="fin-sim-result">
          <div className="fin-eyebrow">En {fmtMonths(months)} tendrías</div>
          <div className="fin-hero-num">{fmtEur(last.balanceCents, true)}</div>
          <Sparkline values={points.filter((_, i) => i % 3 === 0 || i === points.length - 1).map((p) => p.balanceCents)} height={64} />
          <dl className="fin-verdict-nums">
            <div>
              <dt>Aportado</dt>
              <dd>{fmtEur(last.contributedCents, true)}</dd>
            </div>
            <div>
              <dt>Rendimiento</dt>
              <dd className="pos">{fmtEur(last.balanceCents - last.contributedCents, true)}</dd>
            </div>
            {goal != null && goal > 0 && (
              <div>
                <dt>Llegas a la meta en</dt>
                <dd>{toGoal == null ? "no llegas" : toGoal === 0 ? "ya la tienes" : fmtMonths(toGoal)}</dd>
              </div>
            )}
          </dl>
          <p className="fin-hint">Interés compuesto mensual, sin impuestos ni comisiones. La rentabilidad pasada no garantiza la futura.</p>
        </div>
      </div>
    </section>
  );
}
