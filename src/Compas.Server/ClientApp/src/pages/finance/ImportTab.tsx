import { useMemo, useState } from "react";
import { financeApi } from "../../api";
import type { FinanceAccountDto, FinanceImportResult, FinanceImportRow } from "../../api/types";
import { errorText } from "../../utils/errors";
import { fmtEur, fmtSigned, guessColumn, parseAmount, parseCsv, parseCsvDate } from "../../utils/money";
import { Empty } from "./parts";
import { fmtShortDate } from "./helpers";

type AmountMode = "single" | "split";

/**
 * Importa el CSV que descargas de tu banco: se lee en el navegador, eliges qué columna es cada cosa,
 * ves una vista previa y se envían solo las filas válidas. Lo ya importado no se duplica.
 */
export function ImportTab({ accounts, onImported }: { accounts: FinanceAccountDto[]; onImported: () => void }) {
  const usable = accounts.filter((a) => !a.isArchived);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [dateCol, setDateCol] = useState(-1);
  const [amountCol, setAmountCol] = useState(-1);
  const [debitCol, setDebitCol] = useState(-1);
  const [creditCol, setCreditCol] = useState(-1);
  const [noteCol, setNoteCol] = useState(-1);
  const [mode, setMode] = useState<AmountMode>("single");
  const [invert, setInvert] = useState(false);
  const [accountId, setAccountId] = useState(usable[0]?.id ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FinanceImportResult | null>(null);

  async function loadFile(file: File) {
    setError(null);
    setResult(null);
    if (file.size > 3 * 1024 * 1024) return setError("El archivo es demasiado grande (máximo 3 MB).");
    let text = await file.text();
    // Muchos bancos exportan en Latin-1: si al leer como UTF-8 salen caracteres rotos, se reintenta.
    if (text.includes("�")) text = new TextDecoder("windows-1252").decode(await file.arrayBuffer());
    const parsed = parseCsv(text);
    if (parsed.length === 0) return setError("El archivo está vacío o no es un CSV.");
    setFileName(file.name);
    setRows(parsed);
    // Algunos bancos ponen unas líneas de cabecera antes de la tabla: se busca la primera fila con fecha.
    const firstData = parsed.findIndex((r) => r.some((c) => parseCsvDate(c)));
    const headerRow = firstData > 0 ? parsed[firstData - 1] : parsed[0];
    const header = firstData === 0 ? false : true;
    setHasHeader(header);
    const h = header ? headerRow : parsed[0].map((_, i) => `Columna ${i + 1}`);
    const sample = parsed[Math.max(0, firstData)] ?? parsed[0];
    let d = guessColumn(h, [/fecha valor/, /fecha/, /date/, /^f\.? ?operacion/]);
    if (d < 0) d = sample.findIndex((c) => parseCsvDate(c));
    let a = guessColumn(h, [/^importe/, /importe/, /amount/, /cantidad/]);
    const deb = guessColumn(h, [/cargo/, /debe/, /debit/]);
    const cre = guessColumn(h, [/abono/, /haber/, /credit/]);
    let n = guessColumn(h, [/concepto/, /descripcion/, /description/, /detalle/, /movimiento/, /comercio/]);
    if (a < 0 && deb < 0) a = sample.findIndex((c, i) => i !== d && parseAmount(c) != null);
    if (n < 0) n = sample.findIndex((c, i) => i !== d && i !== a && c.length > 3 && parseAmount(c) == null);
    setDateCol(d);
    setAmountCol(a);
    setDebitCol(deb);
    setCreditCol(cre);
    setNoteCol(n);
    setMode(a < 0 && deb >= 0 ? "split" : "single");
    setInvert(false);
  }

  const dataStart = useMemo(() => {
    if (!hasHeader) return 0;
    const first = rows.findIndex((r) => r.some((c) => parseCsvDate(c)));
    return first > 0 ? first : 1;
  }, [rows, hasHeader]);
  const headers = useMemo(() => {
    const width = Math.max(0, ...rows.map((r) => r.length));
    const h = hasHeader && dataStart > 0 ? rows[dataStart - 1] : [];
    return Array.from({ length: width }, (_, i) => h[i] || `Columna ${i + 1}`);
  }, [rows, hasHeader, dataStart]);

  const parsed = useMemo(() => {
    const out: (FinanceImportRow & { ok: boolean; raw: string[] })[] = [];
    for (const r of rows.slice(dataStart)) {
      const date = dateCol >= 0 ? parseCsvDate(r[dateCol] ?? "") : null;
      let amount: number | null = null;
      if (mode === "single") amount = amountCol >= 0 ? parseAmount(r[amountCol]) : null;
      else {
        const debit = debitCol >= 0 ? parseAmount(r[debitCol]) : null;
        const credit = creditCol >= 0 ? parseAmount(r[creditCol]) : null;
        if (debit) amount = -Math.abs(debit);
        else if (credit) amount = Math.abs(credit);
      }
      if (amount != null && invert) amount = -amount;
      const note = noteCol >= 0 ? (r[noteCol] ?? "").slice(0, 300) || null : null;
      out.push({ date: date ?? "", amountCents: amount ?? 0, note, categoryId: null, ok: !!date && !!amount, raw: r });
    }
    return out;
  }, [rows, dataStart, dateCol, amountCol, debitCol, creditCol, noteCol, mode, invert]);

  const valid = parsed.filter((p) => p.ok);
  const totalIn = valid.filter((p) => p.amountCents > 0).reduce((s, p) => s + p.amountCents, 0);
  const totalOut = valid.filter((p) => p.amountCents < 0).reduce((s, p) => s - p.amountCents, 0);

  async function doImport() {
    if (!accountId) return setError("Elige la cuenta a la que pertenecen los movimientos.");
    setBusy(true);
    setError(null);
    try {
      const res = await financeApi.importRows(
        accountId,
        valid.map(({ date, amountCents, note, categoryId }) => ({ date, amountCents, note, categoryId })),
      );
      setResult(res);
      setRows([]);
      setFileName(null);
      onImported();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (usable.length === 0) return <Empty>Crea primero la cuenta a la que vas a importar los movimientos (en Patrimonio).</Empty>;

  const colSelect = (label: string, value: number, set: (n: number) => void, id: string) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => set(Number(e.target.value))}>
        <option value={-1}>—</option>
        {headers.map((h, i) => (
          <option key={i} value={i}>
            {h}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <>
      <section className="card fin-import">
        <h3>Importar movimientos desde CSV</h3>
        <p className="fin-hint fin-hint-top">
          Descarga los movimientos de tu banco en CSV y súbelo aquí. El archivo se lee en tu navegador; solo se guardan los movimientos. Si
          importas dos veces el mismo, no se duplican.
        </p>
        <label className="fin-drop">
          <input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => {
              const file = e.target.files?.[0];
              // Se vacía el input para que elegir otra vez el mismo archivo vuelva a cargarlo.
              e.target.value = "";
              if (file) loadFile(file);
            }} />
          <span>{fileName ? `📄 ${fileName}` : "Elige un archivo .csv"}</span>
        </label>
        {error && <p className="fin-error">{error}</p>}
        {result && (
          <p className="fin-ok" role="status">
            Importados {result.imported} movimientos{result.skipped ? ` · ${result.skipped} saltados (ya estaban o no eran válidos)` : ""}.
          </p>
        )}
      </section>

      {rows.length > 0 && (
        <section className="card fin-import">
          <h3>
            Columnas
            <span>
              {rows.length - dataStart} filas · {valid.length} válidas
            </span>
          </h3>
          <div className="field-row">
            <div className="field">
              <label htmlFor="imp-acc">Cuenta</label>
              <select id="imp-acc" value={accountId} onChange={(e) => setAccountId(Number(e.target.value))}>
                {usable.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            {colSelect("Fecha", dateCol, setDateCol, "imp-date")}
          </div>
          <div className="segmented fin-seg">
            <button type="button" className={mode === "single" ? "active" : ""} onClick={() => setMode("single")}>
              Una columna de importe
            </button>
            <button type="button" className={mode === "split" ? "active" : ""} onClick={() => setMode("split")}>
              Cargo y abono separados
            </button>
          </div>
          <div className="field-row">
            {mode === "single" ? colSelect("Importe", amountCol, setAmountCol, "imp-amount") : colSelect("Cargo (gasto)", debitCol, setDebitCol, "imp-debit")}
            {mode === "single" ? colSelect("Concepto", noteCol, setNoteCol, "imp-note") : colSelect("Abono (ingreso)", creditCol, setCreditCol, "imp-credit")}
          </div>
          {mode === "split" && colSelect("Concepto", noteCol, setNoteCol, "imp-note2")}
          <div className="fin-checks">
            <label className="fin-check">
              <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} /> La primera fila son títulos
            </label>
            {mode === "single" && (
              <label className="fin-check">
                <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} /> Los gastos vienen en positivo (invertir signo)
              </label>
            )}
          </div>

          <div className="table-scroll fin-amort">
            <table>
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Concepto</th>
                  <th>Importe</th>
                </tr>
              </thead>
              <tbody>
                {parsed.slice(0, 12).map((p, i) => (
                  <tr key={i} className={p.ok ? "" : "bad"}>
                    <td>{p.date ? fmtShortDate(p.date) : <span className="neg">sin fecha</span>}</td>
                    <td>{p.note ?? "—"}</td>
                    <td className={p.amountCents > 0 ? "pos" : ""}>{p.amountCents ? fmtSigned(p.amountCents) : <span className="neg">sin importe</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {parsed.length > 12 && <p className="fin-hint">y {parsed.length - 12} filas más…</p>}
          <p className="fin-hint">
            Entradas {fmtEur(totalIn)} · salidas {fmtEur(totalOut)}. Después podrás ponerles categoría desde Movimientos.
          </p>
          <div className="modal-actions">
            <button className="btn-secondary" onClick={() => { setRows([]); setFileName(null); }}>
              Cancelar
            </button>
            <button className="btn-primary" onClick={doImport} disabled={busy || valid.length === 0}>
              {busy ? "Importando…" : `Importar ${valid.length} movimientos`}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
