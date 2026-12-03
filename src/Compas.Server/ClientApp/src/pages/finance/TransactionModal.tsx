import { useState } from "react";
import { financeApi } from "../../api";
import type { FinanceAccountDto, FinanceCategoryDto, FinanceTransactionDto, FinanceTxKind } from "../../api/types";
import { toDateInputValue } from "../../utils/format";
import { ConfirmModal } from "../../components/ConfirmModal";
import { FinModal, FormActions, MoneyField } from "./parts";
import { SharesChecklist } from "./Shares";
import { useApiData } from "../../hooks/useApiData";
import { useSaver } from "./helpers";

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
    const input = {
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

        {shares.data && shares.data.length > 0 && (
          <div className="field">
            <label>Compartido: te deben</label>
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
