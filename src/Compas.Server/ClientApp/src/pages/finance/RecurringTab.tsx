import { useState } from "react";
import { financeApi } from "../../api";
import { useApiData } from "../../hooks/useApiData";
import type { FinanceAccountDto, FinanceCategoryDto, FinanceFrequency, FinanceRecurringDto, FinanceRecurringKind } from "../../api/types";
import { ConfirmModal } from "../../components/ConfirmModal";
import { toDateInputValue } from "../../utils/format";
import { fmtEur, fmtSigned } from "../../utils/money";
import { Empty, FinModal, FormActions, MoneyField } from "./parts";
import { SharesEditor } from "./Shares";
import { FREQUENCIES, FREQ_EVERY, fmtShortDate, newShareDraft, sharesFromDrafts, useSaver, type ShareDraft } from "./helpers";

/** Gastos e ingresos fijos que se apuntan solos al llegar su fecha (nómina, alquiler, suscripciones…). */
export function RecurringTab({
  accounts,
  categories,
  version,
  onChanged,
}: {
  accounts: FinanceAccountDto[];
  categories: FinanceCategoryDto[];
  version: number;
  onChanged: () => void;
}) {
  const list = useApiData(() => financeApi.recurrings(), [version]);
  const [editing, setEditing] = useState<FinanceRecurringDto | "new" | null>(null);
  const items = list.data ?? [];
  const active = items.filter((r) => r.isActive);
  const monthlyIn = active.filter((r) => r.kind === "income").reduce((s, r) => s + r.monthlyEquivalentCents, 0);
  const monthlyOut = active.filter((r) => r.kind === "expense").reduce((s, r) => s + r.monthlyEquivalentCents, 0);
  const monthlyInvest = active.filter((r) => r.kind === "investment").reduce((s, r) => s + r.monthlyEquivalentCents, 0);
  const free = monthlyIn - monthlyOut - monthlyInvest;

  return (
    <>
      <div className="fin-filters">
        <p className="fin-hint fin-grow">Se registran solos el día que toca, en la cuenta que elijas.</p>
        <button className="btn-secondary" onClick={() => setEditing("new")} disabled={accounts.length === 0}>
          + Recurrente
        </button>
      </div>

      {active.length > 0 && (
        <section className={"card fin-month-nums fin-rec-sum" + (monthlyInvest ? " four" : "")}>
          <div>
            <span>Fijos que entran</span>
            <b className="pos">{fmtEur(monthlyIn, true)}/mes</b>
          </div>
          <div>
            <span>Fijos que salen</span>
            <b>{fmtEur(monthlyOut, true)}/mes</b>
          </div>
          {monthlyInvest > 0 && (
            <div>
              <span>A inversiones</span>
              <b>{fmtEur(monthlyInvest, true)}/mes</b>
            </div>
          )}
          <div>
            <span>Te queda libre</span>
            <b className={free >= 0 ? "pos" : "neg"}>{fmtSigned(free, true)}</b>
          </div>
        </section>
      )}

      {list.status === "ok" && items.length === 0 && (
        <Empty action={accounts.length > 0 ? <button className="btn-primary" onClick={() => setEditing("new")}>Añadir recurrente</button> : undefined}>
          {accounts.length === 0 ? "Crea primero una cuenta en Patrimonio." : "Añade la nómina, el alquiler, el gimnasio o las suscripciones y olvídate de apuntarlos cada mes."}
        </Empty>
      )}

      {items.length > 0 && (
        <ul className="card fin-rows">
          {items.map((r) => (
            <li key={r.id}>
              <button className={"fin-row" + (r.isActive ? "" : " paused")} onClick={() => setEditing(r)}>
                <span className="fin-tx-icon" style={{ background: (r.categoryColor ?? "#64748b") + "33" }} aria-hidden="true">
                  {r.kind === "investment" ? "📈" : r.categoryEmoji || "🔁"}
                </span>
                <span className="fin-row-main">
                  <span className="fin-row-title">
                    {r.name} {r.kind === "investment" && <span className="fin-tag">inversión</span>} {r.shares.length > 0 && <span className="fin-tag">compartido</span>} {!r.isActive && <span className="fin-tag">en pausa</span>}
                  </span>
                  <span className="fin-row-meta">
                    {FREQ_EVERY[r.frequency]} · {r.accountName}
                    {r.kind === "investment" && ` → ${r.holdingName ?? "inversión"}`}
                    {r.isActive && ` · próximo ${fmtShortDate(r.nextDate)}`}
                    {r.shares.length > 0 && ` · compartido con ${r.shares.map((x) => x.name).join(", ")} · tu parte ${fmtEur(r.myShareCents)}`}
                  </span>
                </span>
                <span className="fin-row-end">
                  <b className={r.kind === "income" ? "pos" : ""}>{fmtSigned(r.kind === "income" ? r.amountCents : -r.amountCents)}</b>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <RecurringModal
          recurring={editing === "new" ? null : editing}
          accounts={accounts}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            list.reload();
            onChanged();
          }}
        />
      )}
    </>
  );
}

function RecurringModal({
  recurring,
  accounts,
  categories,
  onClose,
  onSaved,
}: {
  recurring: FinanceRecurringDto | null;
  accounts: FinanceAccountDto[];
  categories: FinanceCategoryDto[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const usable = accounts.filter((a) => !a.isArchived || a.id === recurring?.accountId);
  const [name, setName] = useState(recurring?.name ?? "");
  const [kind, setKind] = useState<FinanceRecurringKind>(recurring?.kind ?? "expense");
  const [holdingId, setHoldingId] = useState<number | null>(recurring?.holdingId ?? null);
  const holdings = useApiData(() => financeApi.holdings(), []);
  const invest = kind === "investment";
  const [amount, setAmount] = useState<number | null>(recurring?.amountCents ?? null);
  const [accountId, setAccountId] = useState(recurring?.accountId ?? usable[0]?.id ?? 0);
  const [categoryId, setCategoryId] = useState<number | null>(recurring?.categoryId ?? null);
  const [frequency, setFrequency] = useState<FinanceFrequency>(recurring?.frequency ?? "monthly");
  const [nextDate, setNextDate] = useState(recurring?.nextDate ?? toDateInputValue(new Date()));
  const [isActive, setIsActive] = useState(recurring?.isActive ?? true);
  const [shared, setShared] = useState((recurring?.shares.length ?? 0) > 0);
  const [shares, setShares] = useState<ShareDraft[]>(() =>
    recurring?.shares.length ? recurring.shares.map((x) => newShareDraft(x.name, x.amountCents)) : [newShareDraft()],
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { saving, error, setError, run } = useSaver();
  const cats = categories.filter((c) => c.kind === kind && (!c.isArchived || c.id === recurring?.categoryId));
  const today = toDateInputValue(new Date());

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Ponle un nombre.");
    if (!amount || amount <= 0) return setError("Escribe un importe mayor que 0.");
    if (invest && !holdingId) return setError("Elige la inversión a la que aportar.");
    let shareList: { name: string; amountCents: number }[] = [];
    if (kind === "expense" && shared) {
      try {
        shareList = sharesFromDrafts(shares);
      } catch (err) {
        return setError((err as Error).message);
      }
      if (shareList.length === 0) return setError("Añade al menos una persona o desmarca «Gasto compartido».");
      if (shareList.reduce((s, x) => s + x.amountCents, 0) > amount) return setError("Entre todos pagan más que el gasto completo.");
    }
    const input = {
      name: name.trim(),
      kind,
      amountCents: amount,
      accountId,
      categoryId: invest ? null : categoryId,
      holdingId: invest ? holdingId : null,
      frequency,
      nextDate,
      isActive,
      shares: shareList,
    };
    run(() => (recurring ? financeApi.updateRecurring(recurring.id, input) : financeApi.createRecurring(input)), () => {
      onSaved();
      onClose();
    });
  }

  return (
    <FinModal title={recurring ? "Editar recurrente" : "Nuevo recurrente"} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="segmented fin-kind">
          {(["expense", "income", "investment"] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={"fin-kind-btn " + k + (kind === k ? " active" : "")}
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k);
                if (k !== kind) setCategoryId(null);
              }}
            >
              {k === "expense" ? "Gasto" : k === "income" ? "Ingreso" : "Inversión"}
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="r-name">Nombre</label>
          <input id="r-name" value={name} maxLength={100} autoFocus={!recurring} placeholder={invest ? "Aportación mensual al fondo…" : "Alquiler, nómina, gimnasio…"} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field-row">
          <MoneyField label="Importe" cents={amount} onChange={setAmount} />
          <div className="field">
            <label htmlFor="r-freq">Cada cuánto</label>
            <select id="r-freq" value={frequency} onChange={(e) => setFrequency(e.target.value as FinanceFrequency)}>
              {FREQUENCIES.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="r-acc">{invest ? "Sale de la cuenta" : "Cuenta"}</label>
            <select id="r-acc" value={accountId} onChange={(e) => setAccountId(Number(e.target.value))}>
              {usable.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          {invest ? (
            <div className="field">
              <label htmlFor="r-holding">Va a la inversión</label>
              <select
                id="r-holding"
                value={holdingId ?? ""}
                onChange={(e) => {
                  const id = e.target.value ? Number(e.target.value) : null;
                  setHoldingId(id);
                  const h = holdings.data?.find((x) => x.id === id);
                  if (h && !name.trim()) setName(`Aportación a ${h.name}`);
                }}
              >
                <option value="">Elige…</option>
                {(holdings.data ?? []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="r-cat">Categoría</label>
              <select id="r-cat" value={categoryId ?? ""} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Sin categoría</option>
                {cats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.emoji} {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {invest && holdings.data && holdings.data.length === 0 && (
          <p className="fin-hint fin-hint-top">Aún no tienes inversiones. Añádela primero en Patrimonio → Inversiones.</p>
        )}
        {invest && holdings.data && holdings.data.length > 0 && (
          <p className="fin-hint fin-hint-top">
            Cada vez se resta el importe de la cuenta y se suma a la inversión: compra participaciones al precio que tenga ese día, así que tu
            patrimonio no baja.
          </p>
        )}
        {kind === "expense" && (
          <div className="field">
            <label className="fin-check fin-check-strong">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Gasto compartido
            </label>
            {shared && <SharesEditor totalCents={amount} shares={shares} onChange={setShares} />}
            {shared && recurring && recurring.shares.length > 0 && (
              <p className="fin-hint">Los cambios en el reparto se aplican a los próximos cargos, no a los ya registrados.</p>
            )}
          </div>
        )}
        <div className="field">
          <label htmlFor="r-next">Próxima fecha</label>
          <input id="r-next" type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} required />
          {nextDate < today && isActive && (
            <div className="fin-hint">Es una fecha pasada: al guardar se apuntarán también los cargos que ya vencieron.</div>
          )}
          {frequency === "monthly" && Number(nextDate.slice(8)) > 28 && (
            <div className="fin-hint">En los meses más cortos se apuntará el último día del mes.</div>
          )}
        </div>
        {recurring && (
          <label className="fin-check">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} /> Activo
          </label>
        )}
        <FormActions saving={saving} error={error} onCancel={onClose} onDelete={recurring ? () => setConfirmDelete(true) : undefined} />
      </form>
      {confirmDelete && recurring && (
        <ConfirmModal
          title="Eliminar recurrente"
          message={`Dejará de apuntarse «${recurring.name}». Los movimientos que ya registró se conservan.`}
          onConfirm={async () => {
            await financeApi.deleteRecurring(recurring.id);
            onSaved();
            onClose();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </FinModal>
  );
}
