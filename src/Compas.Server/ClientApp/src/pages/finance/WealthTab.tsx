import { useState } from "react";
import { financeApi } from "../../api";
import { useApiData } from "../../hooks/useApiData";
import type {
  FinanceAccountDto,
  FinanceAccountType,
  FinanceDebtDto,
  FinanceHoldingDto,
  FinanceHoldingInput,
  FinanceHoldingKind,
  FinanceOverviewDto,
} from "../../api/types";
import { ConfirmModal } from "../../components/ConfirmModal";
import { fmtEur, fmtMonths, fmtNumber, fmtPct, fmtSigned, parseNumber, isMoneyHidden, MONEY_MASK } from "../../utils/money";
import { ColorSwatches, Empty, FinModal, FormActions, MoneyField } from "./parts";
import { ACCOUNT_ICON, ACCOUNT_LABEL, ACCOUNT_TYPES, HOLDING_KINDS, HOLDING_LABEL, fmtShortDate, useSaver } from "./helpers";

/** Patrimonio: cuentas, inversiones y deudas, con el reparto entre lo que tienes y lo que debes. */
export function WealthTab({
  overview,
  accounts,
  version,
  onChanged,
  onEditAccount,
}: {
  overview: FinanceOverviewDto | null;
  accounts: FinanceAccountDto[];
  version: number;
  onChanged: () => void;
  onEditAccount: (a: FinanceAccountDto | "new") => void;
}) {
  const holdings = useApiData(() => financeApi.holdings(), [version]);
  const debts = useApiData(() => financeApi.debts(), [version]);
  const [holdingModal, setHoldingModal] = useState<FinanceHoldingDto | "new" | null>(null);
  const [debtModal, setDebtModal] = useState<FinanceDebtDto | "new" | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const assets = overview?.assetsCents ?? 0;
  const liabilities = overview?.liabilitiesCents ?? 0;
  const total = Math.max(1, assets + liabilities);
  const archived = accounts.filter((a) => a.isArchived);
  const visible = accounts.filter((a) => !a.isArchived || showArchived);
  const totalGain = (holdings.data ?? []).reduce((s, h) => s + h.gainCents, 0);
  const totalCost = (holdings.data ?? []).reduce((s, h) => s + h.costBasisCents, 0);

  return (
    <>
      {overview && (
        <section className="card fin-balance">
          <div className="fin-balance-nums">
            <div>
              <span>Tienes</span>
              <b className="pos">{fmtEur(assets, true)}</b>
            </div>
            <div>
              <span>Debes</span>
              <b className={liabilities ? "neg" : ""}>{fmtEur(liabilities, true)}</b>
            </div>
            <div>
              <span>Patrimonio neto</span>
              <b>{fmtEur(overview.netWorthCents, true)}</b>
            </div>
          </div>
          <div className="fin-balance-bar" aria-hidden="true">
            <span className="a" style={{ width: `${(assets / total) * 100}%` }} />
            <span className="l" style={{ width: `${(liabilities / total) * 100}%` }} />
          </div>
        </section>
      )}

      <div className="section-head fin-section-head">
        <h2>Cuentas</h2>
        <div className="actions-inline">
          {archived.length > 0 && (
            <button className="btn-ghost" onClick={() => setShowArchived(!showArchived)}>
              {showArchived ? "Ocultar archivadas" : `Archivadas (${archived.length})`}
            </button>
          )}
          <button className="btn-secondary" onClick={() => onEditAccount("new")}>
            + Cuenta
          </button>
        </div>
      </div>
      {accounts.length === 0 ? (
        <Empty>Añade tus cuentas con el saldo que tienen hoy; a partir de ahí se actualizan solas con cada movimiento.</Empty>
      ) : (
        <ul className="fin-cards">
          {visible.map((a) => (
            <li key={a.id}>
              <button className={"card fin-acc-card" + (a.isArchived ? " archived" : "")} style={{ "--acc": a.color } as React.CSSProperties} onClick={() => onEditAccount(a)}>
                <span className="fin-acc-type">
                  {ACCOUNT_ICON[a.type]} {ACCOUNT_LABEL[a.type]}
                  {a.isArchived && " · archivada"}
                </span>
                <span className="fin-acc-title">{a.name}</span>
                <b className={a.balanceCents < 0 ? "neg" : ""}>{fmtEur(a.balanceCents)}</b>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="section-head fin-section-head">
        <h2>Inversiones</h2>
        <button className="btn-secondary" onClick={() => setHoldingModal("new")}>
          + Inversión
        </button>
      </div>
      {holdings.data && holdings.data.length === 0 && (
        <Empty>Fondos, acciones, ETF, cripto o una cuenta remunerada: lo sumamos a tu patrimonio.</Empty>
      )}
      {holdings.data && holdings.data.length > 0 && (
        <>
          <p className="fin-hint fin-hint-top">
            Rentabilidad total {totalCost > 0 ? fmtPct((totalGain / totalCost) * 100) : "—"} ({fmtSigned(totalGain, true)}). Los precios se actualizan a mano; los intereses de las cuentas remuneradas se suman solos.
          </p>
          <ul className="card fin-rows">
            {holdings.data.map((h) => (
              <li key={h.id}>
                <button className="fin-row" onClick={() => setHoldingModal(h)}>
                  <span className="fin-row-main">
                    <span className="fin-row-title">
                      {h.name} {h.symbol && <span className="fin-tag">{h.symbol}</span>}
                    </span>
                    <span className="fin-row-meta">
                      {h.kind === "savings" ? (
                        <>
                          Remunerada · {fmtNumber(h.annualRatePct ?? 0, 2)} % · {fmtSigned(h.monthlyInterestCents ?? 0)}/mes
                        </>
                      ) : (
                        <>
                          {HOLDING_LABEL[h.kind]} · {isMoneyHidden() ? MONEY_MASK : `${fmtNumber(h.quantity, 6)} × ${fmtNumber(h.unitPrice, 4)} €`} · precio del {fmtShortDate(h.priceUpdatedAt)}
                        </>
                      )}
                    </span>
                  </span>
                  <span className="fin-row-end">
                    <b>{fmtEur(h.valueCents)}</b>
                    {h.costBasisCents > 0 && (
                      <span className={h.gainCents >= 0 ? "pos" : "neg"}>
                        {fmtSigned(h.gainCents, true)} ({fmtPct((h.gainCents / h.costBasisCents) * 100)})
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="section-head fin-section-head">
        <h2>Deudas</h2>
        <button className="btn-secondary" onClick={() => setDebtModal("new")}>
          + Deuda
        </button>
      </div>
      {debts.data && debts.data.length === 0 && <Empty>Préstamos, hipoteca o tarjeta: lo que queda por pagar resta de tu patrimonio.</Empty>}
      {debts.data && debts.data.length > 0 && (
        <ul className="card fin-rows">
          {debts.data.map((d) => (
            <li key={d.id}>
              <button className="fin-row" onClick={() => setDebtModal(d)}>
                <span className="fin-row-main">
                  <span className="fin-row-title">{d.name}</span>
                  <span className="fin-row-meta">
                    {fmtPct(d.interestRatePct)} TIN · cuota {fmtEur(d.monthlyPaymentCents)}
                    {" · "}
                    {d.monthsLeft == null ? "la cuota no cubre los intereses" : d.monthsLeft === 0 ? "pagada" : `quedan ${fmtMonths(d.monthsLeft)}`}
                  </span>
                </span>
                <span className="fin-row-end">
                  <b className="neg">−{fmtEur(d.outstandingCents)}</b>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {holdingModal && (
        <HoldingModal
          holding={holdingModal === "new" ? null : holdingModal}
          onClose={() => setHoldingModal(null)}
          onSaved={() => {
            holdings.reload();
            onChanged();
          }}
        />
      )}
      {debtModal && (
        <DebtModal
          debt={debtModal === "new" ? null : debtModal}
          onClose={() => setDebtModal(null)}
          onSaved={() => {
            debts.reload();
            onChanged();
          }}
        />
      )}
    </>
  );
}

export function AccountModal({
  account,
  onClose,
  onSaved,
}: {
  account: FinanceAccountDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(account?.name ?? "");
  const [type, setType] = useState<FinanceAccountType>(account?.type ?? "bank");
  // Al crear se pide el saldo de hoy; al editar, el saldo inicial (el de antes del primer movimiento).
  const [initial, setInitial] = useState<number | null>(account?.initialBalanceCents ?? null);
  const [color, setColor] = useState(account?.color ?? "#22d3ee");
  const [archived, setArchived] = useState(account?.isArchived ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { saving, error, setError, run } = useSaver();
  const movementsDelta = account ? account.balanceCents - account.initialBalanceCents : 0;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Ponle un nombre.");
    const input = { name: name.trim(), type, initialBalanceCents: initial ?? 0, color, isArchived: archived };
    run(() => (account ? financeApi.updateAccount(account.id, input) : financeApi.createAccount(input)), () => {
      onSaved();
      onClose();
    });
  }

  return (
    <FinModal title={account ? "Editar cuenta" : "Nueva cuenta"} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="acc-name">Nombre</label>
          <input id="acc-name" value={name} maxLength={100} autoFocus={!account} placeholder="Cuenta nómina, Hucha…" onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label>Tipo</label>
          <div className="fin-type-grid">
            {ACCOUNT_TYPES.map((t) => (
              <button key={t.value} type="button" className={"fin-type" + (type === t.value ? " on" : "")} aria-pressed={type === t.value} onClick={() => setType(t.value)}>
                <span aria-hidden="true">{t.icon}</span> {t.label}
              </button>
            ))}
          </div>
        </div>
        <MoneyField
          label={account ? "Saldo inicial" : "Saldo actual"}
          cents={initial}
          onChange={setInitial}
          allowNegative
          hint={
            account
              ? `Saldo antes de los movimientos registrados (que suman ${fmtSigned(movementsDelta)}). Saldo hoy: ${fmtEur((initial ?? 0) + movementsDelta)}.`
              : "Lo que tiene hoy. Puede ser negativo (p. ej. una tarjeta de crédito)."
          }
        />
        <div className="field">
          <label>Color</label>
          <ColorSwatches value={color} onChange={setColor} />
        </div>
        {account && (
          <label className="fin-check">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archivada (no aparece al apuntar movimientos)
          </label>
        )}
        <FormActions saving={saving} error={error} onCancel={onClose} onDelete={account ? () => setConfirmDelete(true) : undefined} />
      </form>
      {confirmDelete && account && (
        <ConfirmModal
          title="Eliminar cuenta"
          message={`Se borrarán «${account.name}» y todos sus movimientos y recurrentes. Si solo quieres dejar de usarla, archívala.`}
          onConfirm={async () => {
            await financeApi.deleteAccount(account.id);
            onSaved();
            onClose();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </FinModal>
  );
}

function HoldingModal({ holding, onClose, onSaved }: { holding: FinanceHoldingDto | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(holding?.name ?? "");
  const [kind, setKind] = useState<FinanceHoldingKind>(holding?.kind ?? "fund");
  const [symbol, setSymbol] = useState(holding?.symbol ?? "");
  const [quantity, setQuantity] = useState(holding ? String(holding.quantity).replace(".", ",") : "");
  const [price, setPrice] = useState(holding ? String(holding.unitPrice).replace(".", ",") : "");
  const [cost, setCost] = useState<number | null>(holding?.costBasisCents ?? null);
  const savings = kind === "savings";
  const [balance, setBalance] = useState<number | null>(holding?.kind === "savings" ? holding.valueCents : null);
  const [rate, setRate] = useState(holding?.annualRatePct != null ? String(holding.annualRatePct).replace(".", ",") : "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { saving, error, setError, run } = useSaver();
  const tae = parseNumber(rate);
  const q = parseNumber(quantity);
  const p = parseNumber(price);
  const value = q != null && p != null ? Math.round(q * p * 100) : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Ponle un nombre.");
    if (savings) {
      if (balance == null || balance < 0) return setError("Pon el saldo que tienes ahora.");
      if (tae == null || tae < 0 || tae > 50) return setError("La TAE no es válida. Por ejemplo: 2,75.");
      return save({ name: name.trim(), kind, symbol: null, quantity: balance / 100, unitPrice: 1, costBasisCents: cost ?? balance, annualRatePct: tae });
    }
    if (q == null || q < 0) return setError("La cantidad no es válida.");
    if (p == null || p < 0) return setError("El precio no es válido.");
    save({ name: name.trim(), kind, symbol: symbol.trim() || null, quantity: q, unitPrice: p, costBasisCents: cost ?? 0 });
  }

  function save(input: FinanceHoldingInput) {
    run(() => (holding ? financeApi.updateHolding(holding.id, input) : financeApi.createHolding(input)), () => {
      onSaved();
      onClose();
    });
  }

  return (
    <FinModal title={holding ? "Editar inversión" : "Nueva inversión"} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field-row">
          <div className="field">
            <label htmlFor="h-name">Nombre</label>
            <input id="h-name" value={name} maxLength={100} autoFocus={!holding} onChange={(e) => setName(e.target.value)} />
          </div>
          {!savings && (
            <div className="field">
              <label htmlFor="h-symbol">Símbolo / ISIN</label>
              <input id="h-symbol" value={symbol} maxLength={20} placeholder="Opcional" onChange={(e) => setSymbol(e.target.value)} />
            </div>
          )}
        </div>
        <div className="field">
          <label htmlFor="h-kind">Tipo</label>
          <select id="h-kind" value={kind} onChange={(e) => setKind(e.target.value as FinanceHoldingKind)}>
            {HOLDING_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        {savings && (
          <>
            <div className="field-row">
              <MoneyField label="Saldo actual" cents={balance} onChange={setBalance} />
              <div className="field">
                <label htmlFor="h-rate">TAE (%)</label>
                <input id="h-rate" inputMode="decimal" value={rate} placeholder="2,75" onChange={(e) => setRate(e.target.value)} />
              </div>
            </div>
            <MoneyField label="Dinero que has metido tú" cents={cost} onChange={setCost} hint="Sin contar intereses. Si lo dejas vacío, se toma el saldo actual." />
            {balance != null && tae != null && tae >= 0 && tae <= 50 && (
              <p className="fin-hint">
                Ganarías unos <b>{fmtEur(Math.round(balance * (Math.pow(1 + tae / 100, 1 / 12) - 1)))}</b> al mes y{" "}
                <b>{fmtEur(Math.round((balance * tae) / 100))}</b> al año, antes de impuestos.
              </p>
            )}
          </>
        )}
        {!savings && (
          <>
            <div className="field-row">
              <div className="field">
                <label htmlFor="h-q">Participaciones</label>
                <input id="h-q" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="h-p">Precio actual (€)</label>
                <input id="h-p" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
              </div>
            </div>
            <MoneyField label="Total invertido" cents={cost} onChange={setCost} hint="Lo que pusiste en total; sirve para calcular la rentabilidad." />
            {value != null && (
              <p className="fin-hint">
                Valor actual: <b>{fmtEur(value)}</b>
                {cost ? ` · ${fmtSigned(value - cost)}` : ""}
              </p>
            )}
          </>
        )}
        <FormActions saving={saving} error={error} onCancel={onClose} onDelete={holding ? () => setConfirmDelete(true) : undefined} />
      </form>
      {confirmDelete && holding && (
        <ConfirmModal
          title="Eliminar inversión"
          message={`Se quitará «${holding.name}» de tu patrimonio.`}
          onConfirm={async () => {
            await financeApi.deleteHolding(holding.id);
            onSaved();
            onClose();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </FinModal>
  );
}

function DebtModal({ debt, onClose, onSaved }: { debt: FinanceDebtDto | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(debt?.name ?? "");
  const [outstanding, setOutstanding] = useState<number | null>(debt?.outstandingCents ?? null);
  const [rate, setRate] = useState(debt ? String(debt.interestRatePct).replace(".", ",") : "");
  const [payment, setPayment] = useState<number | null>(debt?.monthlyPaymentCents ?? null);
  const [notes, setNotes] = useState(debt?.notes ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { saving, error, setError, run } = useSaver();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Ponle un nombre.");
    const r = rate.trim() ? parseNumber(rate) : 0;
    if (r == null || r < 0 || r > 100) return setError("El interés debe estar entre 0 y 100.");
    const input = { name: name.trim(), outstandingCents: outstanding ?? 0, interestRatePct: r, monthlyPaymentCents: payment ?? 0, notes: notes.trim() || null };
    run(() => (debt ? financeApi.updateDebt(debt.id, input) : financeApi.createDebt(input)), () => {
      onSaved();
      onClose();
    });
  }

  return (
    <FinModal title={debt ? "Editar deuda" : "Nueva deuda"} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="d-name">Nombre</label>
          <input id="d-name" value={name} maxLength={100} autoFocus={!debt} placeholder="Hipoteca, préstamo del coche…" onChange={(e) => setName(e.target.value)} />
        </div>
        <MoneyField label="Pendiente de pagar" cents={outstanding} onChange={setOutstanding} />
        <div className="field-row">
          <div className="field">
            <label htmlFor="d-rate">Interés anual (%)</label>
            <input id="d-rate" inputMode="decimal" value={rate} placeholder="0" onChange={(e) => setRate(e.target.value)} />
          </div>
          <MoneyField label="Cuota mensual" cents={payment} onChange={setPayment} />
        </div>
        <div className="field">
          <label htmlFor="d-notes">Notas</label>
          <textarea id="d-notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <FormActions saving={saving} error={error} onCancel={onClose} onDelete={debt ? () => setConfirmDelete(true) : undefined} />
      </form>
      {confirmDelete && debt && (
        <ConfirmModal
          title="Eliminar deuda"
          message={`Se quitará «${debt.name}» de tu patrimonio.`}
          onConfirm={async () => {
            await financeApi.deleteDebt(debt.id);
            onSaved();
            onClose();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </FinModal>
  );
}
