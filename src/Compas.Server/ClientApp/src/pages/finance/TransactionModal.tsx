import { useEffect, useState } from "react";
import { financeApi } from "../../api";
import type { FinanceAccountDto, FinanceCategoryDto, FinanceTransactionDto, FinanceTxKind } from "../../api/types";
import { toDateInputValue } from "../../utils/format";
import { fmtEur } from "../../utils/money";
import { ConfirmModal } from "../../components/ConfirmModal";
import { FinModal, FormActions, MoneyField } from "./parts";
import { SharesChecklist, SharesEditor } from "./Shares";
import { useApiData } from "../../hooks/useApiData";
import { newShareDraft, sharesFromDrafts, useSaver, type ShareDraft } from "./helpers";

const KINDS: { value: FinanceTxKind; label: string }[] = [
  { value: "expense", label: "Gasto" },
  { value: "income", label: "Ingreso" },
  { value: "transfer", label: "Transferencia" },
];

/** Alta y edición de un movimiento. La categoría se elige con un toque; la cuenta recuerda la última usada. */
export function TransactionModal({
  tx,
  accounts,
  categories,
  defaultKind = "expense",
  onClose,
  onSaved,
}: {
  tx: FinanceTransactionDto | null;
  accounts: FinanceAccountDto[];
  categories: FinanceCategoryDto[];
  defaultKind?: FinanceTxKind;
  onClose: () => void;
  onSaved: () => void;
}) {
  if (tx?.isInvestment) return <InvestmentTxModal tx={tx} onClose={onClose} onSaved={onSaved} />;
  return <TxForm tx={tx} accounts={accounts} categories={categories} defaultKind={defaultKind} onClose={onClose} onSaved={onSaved} />;
}

function TxForm({
  tx,
  accounts,
  categories,
  defaultKind,
  onClose,
  onSaved,
}: {
  tx: FinanceTransactionDto | null;
  accounts: FinanceAccountDto[];
  categories: FinanceCategoryDto[];
  defaultKind: FinanceTxKind;
  onClose: () => void;
  onSaved: () => void;
}) {
  const active = accounts.filter((a) => !a.isArchived || a.id === tx?.accountId || a.id === tx?.transferAccountId);
  const lastAccount = Number(readLast()) || 0;
  const firstAccount = active.find((a) => a.id === lastAccount)?.id ?? active[0]?.id ?? 0;
  const [kind, setKind] = useState<FinanceTxKind>(tx?.kind ?? defaultKind);
  const [amount, setAmount] = useState<number | null>(tx?.amountCents ?? null);
  const [accountId, setAccountId] = useState<number>(tx?.accountId ?? firstAccount);
  const [transferTo, setTransferTo] = useState<number>(tx?.transferAccountId ?? active.find((a) => a.id !== firstAccount)?.id ?? 0);
  const [categoryId, setCategoryId] = useState<number | null>(tx?.categoryId ?? null);
  const [date, setDate] = useState(tx?.date ?? toDateInputValue(new Date()));
  const [note, setNote] = useState(tx?.note ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { saving, error, setError, run } = useSaver();
  // Si es un gasto compartido ya registrado: quién te debe su parte.
  const shares = useApiData(() => (tx && tx.kind === "expense" ? financeApi.shares({ transactionId: tx.id }) : Promise.resolve([])), [tx?.id]);
  // Reparto editable. En un movimiento ya guardado se rellena al cargar sus personas (null = aún no cargado).
  const [shared, setShared] = useState<boolean | null>(tx && tx.kind === "expense" ? null : false);
  const [drafts, setDrafts] = useState<ShareDraft[]>([newShareDraft()]);
  useEffect(() => {
    if (shared !== null || !shares.data) return;
    setShared(shares.data.length > 0);
    if (shares.data.length > 0) setDrafts(shares.data.map((x) => newShareDraft(x.name, x.amountCents)));
  }, [shares.data, shared]);

  const cats = categories.filter((c) => c.kind === kind && (!c.isArchived || c.id === tx?.categoryId));

  function changeKind(k: FinanceTxKind) {
    setKind(k);
    if (k !== kind) setCategoryId(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!amount || amount <= 0) return setError("Escribe un importe mayor que 0.");
    if (!accountId) return setError("Primero crea una cuenta en Patrimonio.");
    if (kind === "transfer" && (!transferTo || transferTo === accountId)) return setError("Elige otra cuenta de destino.");
    let shareList: { name: string; amountCents: number }[] | undefined;
    if (shared !== null) {
      shareList = [];
      if (kind === "expense" && shared) {
        try {
          shareList = sharesFromDrafts(drafts);
        } catch (err) {
          return setError((err as Error).message);
        }
        if (shareList.length === 0) return setError("Añade al menos una persona o desmarca «Gasto compartido».");
        if (shareList.reduce((s, x) => s + x.amountCents, 0) > amount) return setError("Entre todos pagan más que el gasto completo.");
      }
    }
    const input = {
      shares: shareList,
      accountId,
      date,
      amountCents: amount,
      kind,
      categoryId: kind === "transfer" ? null : categoryId,
      transferAccountId: kind === "transfer" ? transferTo : null,
      note: note.trim() || null,
    };
    writeLast(String(accountId));
    run(() => (tx ? financeApi.updateTransaction(tx.id, input) : financeApi.createTransaction(input)), () => {
      onSaved();
      onClose();
    });
  }

  return (
    <FinModal title={tx ? "Editar movimiento" : "Nuevo movimiento"} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="segmented fin-kind" role="tablist" aria-label="Tipo de movimiento">
          {KINDS.map((k) => (
            <button
              key={k.value}
              type="button"
              role="tab"
              aria-selected={kind === k.value}
              className={"fin-kind-btn " + k.value + (kind === k.value ? " active" : "")}
              onClick={() => changeKind(k.value)}
            >
              {k.label}
            </button>
          ))}
        </div>

        <MoneyField label="Importe" cents={amount} onChange={setAmount} autoFocus={!tx} big />

        {kind !== "transfer" && (
          <div className="field">
            <label>Categoría</label>
            <div className="fin-cat-grid">
              {cats.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={"fin-cat-pick" + (categoryId === c.id ? " on" : "")}
                  style={{ "--cat": c.color } as React.CSSProperties}
                  aria-pressed={categoryId === c.id}
                  onClick={() => setCategoryId(categoryId === c.id ? null : c.id)}
                >
                  <span className="fin-cat-emoji">{c.emoji || "•"}</span>
                  <span className="fin-cat-name">{c.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="field-row">
          <div className="field">
            <label htmlFor="tx-account">{kind === "transfer" ? "Desde" : kind === "income" ? "A la cuenta" : "Desde la cuenta"}</label>
            <select id="tx-account" value={accountId} onChange={(e) => setAccountId(Number(e.target.value))}>
              {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          {kind === "transfer" ? (
            <div className="field">
              <label htmlFor="tx-to">Hacia</label>
              <select id="tx-to" value={transferTo} onChange={(e) => setTransferTo(Number(e.target.value))}>
                {active
                  .filter((a) => a.id !== accountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="tx-date">Fecha</label>
              <input id="tx-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
          )}
        </div>
        {kind === "transfer" && (
          <div className="field">
            <label htmlFor="tx-date2">Fecha</label>
            <input id="tx-date2" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
        )}

        <div className="field">
          <label htmlFor="tx-note">Concepto</label>
          <input id="tx-note" value={note} maxLength={300} placeholder="Opcional" onChange={(e) => setNote(e.target.value)} />
        </div>

        {kind === "expense" && shared !== null && (
          <div className="field">
            <label className="fin-check fin-check-strong">
              <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Gasto compartido
            </label>
            {shared && <SharesEditor totalCents={amount} shares={drafts} onChange={setDrafts} />}
            {shared && !tx && <p className="fin-hint">Al guardarlo, en «Te deben» del Resumen o abriendo este gasto podrás marcar quién te ha pagado.</p>}
          </div>
        )}

        {kind === "expense" && shared && shares.data && shares.data.length > 0 && (
          <div className="field">
            <label>Te deben (marca quién ya te ha pagado)</label>
            <SharesChecklist
              items={shares.data}
              grouped={false}
              onChanged={() => {
                shares.reload();
                onSaved();
              }}
            />
          </div>
        )}

        {tx?.recurringId && <p className="fin-hint">Lo registró un recurrente. Si cambias la fecha dejará de estar ligado a él.</p>}

        <FormActions saving={saving} error={error} onCancel={onClose} onDelete={tx ? () => setConfirmDelete(true) : undefined} />
      </form>
      {confirmDelete && tx && (
        <ConfirmModal
          title="Eliminar movimiento"
          message="El saldo de la cuenta se recalculará sin este movimiento."
          onConfirm={async () => {
            await financeApi.deleteTransaction(tx.id);
            onSaved();
            onClose();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </FinModal>
  );
}

/** Aportación a una inversión (la registra un recurrente): solo se cambian fecha y concepto; borrarla devuelve las participaciones. */
function InvestmentTxModal({ tx, onClose, onSaved }: { tx: FinanceTransactionDto; onClose: () => void; onSaved: () => void }) {
  const [date, setDate] = useState(tx.date);
  const [note, setNote] = useState(tx.note ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { saving, error, run } = useSaver();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const input = {
      accountId: tx.accountId,
      date,
      amountCents: tx.amountCents,
      kind: tx.kind,
      categoryId: null,
      transferAccountId: null,
      note: note.trim() || null,
    };
    run(() => financeApi.updateTransaction(tx.id, input), () => {
      onSaved();
      onClose();
    });
  }

  return (
    <FinModal title="Aportación a inversión" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="fin-hero-num small">{fmtEur(tx.amountCents)}</div>
        <p className="fin-hint fin-hint-top">
          De {tx.accountName} a {tx.holdingName ?? "una inversión que ya no existe"}. Para cambiar el importe, bórrala y ajusta el recurrente.
        </p>
        <div className="field">
          <label htmlFor="inv-date">Fecha</label>
          <input id="inv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="inv-note">Concepto</label>
          <input id="inv-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </div>
        <FormActions saving={saving} error={error} onCancel={onClose} onDelete={() => setConfirmDelete(true)} />
      </form>
      {confirmDelete && (
        <ConfirmModal
          title="Eliminar aportación"
          message="El dinero vuelve a la cuenta y se quitan de la inversión las participaciones que compró."
          onConfirm={async () => {
            await financeApi.deleteTransaction(tx.id);
            onSaved();
            onClose();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </FinModal>
  );
}

const LAST_KEY = "compas:fin:lastAccount";
function readLast(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}
function writeLast(v: string) {
  try {
    localStorage.setItem(LAST_KEY, v);
  } catch {
    /* sin almacenamiento: no pasa nada */
  }
}
