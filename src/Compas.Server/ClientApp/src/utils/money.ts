// Dinero en céntimos enteros: se formatea y se interpreta aquí, nunca con floats sueltos por la app.

const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const eur0 = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

// Modo privado de Finanzas (el «ojo»): mientras está activo, los importes se muestran tapados.
// Lo activa FinancePage al pintar y lo apaga al salir, así que el resto de la app nunca lo ve.
let hidden = false;
export const MONEY_MASK = "•••••";
export function setMoneyHidden(value: boolean) {
  hidden = value;
}
export function isMoneyHidden() {
  return hidden;
}

/** 123456 → "1234,56 €" (sin decimales si `round`). */
export function fmtEur(cents: number, round = false): string {
  if (hidden) return `${MONEY_MASK} €`;
  return (round ? eur0 : eur).format(cents / 100);
}

/** Con signo explícito: "+1200 €" / "−45,90 €". */
export function fmtSigned(cents: number, round = false): string {
  const s = fmtEur(Math.abs(cents), round);
  return (cents < 0 ? "−" : cents > 0 ? "+" : "") + s;
}

/** Céntimos → texto para un input ("1234,5" → "1234,50"). */
export function centsToInput(cents: number | null | undefined): string {
  if (cents == null) return "";
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const dec = abs % 100;
  return (neg ? "-" : "") + whole + (dec ? "," + String(dec).padStart(2, "0") : "");
}

/**
 * Interpreta lo que escribe una persona o lo que trae un CSV: "1.234,56", "1,234.56", "1234.5", "-12,3 €", "(45,00)".
 * Devuelve céntimos o null si no es un importe.
 */
export function parseAmount(text: string | null | undefined): number | null {
  if (text == null) return null;
  let t = String(text).trim().replace(/[€$£\s ]/g, "").replace(/EUR/i, "");
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) {
    neg = true;
    t = t.slice(1, -1);
  }
  if (t.startsWith("−") || t.startsWith("-")) {
    neg = !neg;
    t = t.slice(1);
  } else if (t.startsWith("+")) t = t.slice(1);
  if (t.endsWith("-")) {
    neg = !neg;
    t = t.slice(0, -1);
  }
  if (!/^[\d.,']+$/.test(t)) return null;
  t = t.replace(/'/g, "");
  const lastComma = t.lastIndexOf(",");
  const lastDot = t.lastIndexOf(".");
  let decimalSep: string | null = null;
  if (lastComma >= 0 && lastDot >= 0) decimalSep = lastComma > lastDot ? "," : ".";
  else if (lastComma >= 0) decimalSep = t.length - lastComma - 1 <= 2 ? "," : null;
  else if (lastDot >= 0) {
    // "1.234" en España son mil doscientos treinta y cuatro; "12.5" es doce y medio.
    const after = t.length - lastDot - 1;
    const dots = t.split(".").length - 1;
    decimalSep = after <= 2 && dots === 1 ? "." : null;
  }
  let intPart = t;
  let decPart = "";
  if (decimalSep) {
    const i = t.lastIndexOf(decimalSep);
    intPart = t.slice(0, i);
    decPart = t.slice(i + 1);
  }
  intPart = intPart.replace(/[.,]/g, "");
  if (!/^\d*$/.test(intPart) || !/^\d*$/.test(decPart) || (intPart === "" && decPart === "")) return null;
  const cents = Number(intPart || "0") * 100 + Math.round(Number((decPart + "00").slice(0, 3)) / 10);
  if (!Number.isFinite(cents)) return null;
  return neg ? -cents : cents;
}

/** Número con coma o punto decimal ("3,5" → 3.5). */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!t || !/^-?\d*\.?\d*$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function fmtNumber(n: number, maxDecimals = 2): string {
  return new Intl.NumberFormat("es-ES", { maximumFractionDigits: maxDecimals }).format(n);
}

export function fmtPct(n: number): string {
  return new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 }).format(n) + " %";
}

// ---------------- simuladores (todo en céntimos) ----------------

/** Cuota mensual de un préstamo con sistema francés (cuota constante). */
export function loanPayment(principalCents: number, annualRatePct: number, months: number): number {
  if (months <= 0) return principalCents;
  const r = annualRatePct / 100 / 12;
  if (r <= 0) return Math.ceil(principalCents / months);
  return Math.round((principalCents * r) / (1 - Math.pow(1 + r, -months)));
}

export interface AmortizationRow {
  month: number;
  paymentCents: number;
  interestCents: number;
  principalCents: number;
  balanceCents: number;
}

/** Cuadro de amortización completo; la última cuota se ajusta para dejar el saldo exactamente a 0. */
export function amortization(principalCents: number, annualRatePct: number, months: number): AmortizationRow[] {
  const r = annualRatePct / 100 / 12;
  const payment = loanPayment(principalCents, annualRatePct, months);
  const rows: AmortizationRow[] = [];
  let balance = principalCents;
  for (let m = 1; m <= months && balance > 0; m++) {
    const interest = Math.round(balance * r);
    let principal = payment - interest;
    if (m === months || principal > balance) principal = balance;
    balance -= principal;
    rows.push({ month: m, paymentCents: principal + interest, interestCents: interest, principalCents: principal, balanceCents: balance });
  }
  return rows;
}

export interface SavingsPoint {
  month: number;
  contributedCents: number;
  balanceCents: number;
}

/** Ahorro con aportación mensual e interés compuesto mensual. */
export function savingsProjection(initialCents: number, monthlyCents: number, annualRatePct: number, months: number): SavingsPoint[] {
  const r = annualRatePct / 100 / 12;
  const points: SavingsPoint[] = [{ month: 0, contributedCents: initialCents, balanceCents: initialCents }];
  let balance = initialCents;
  let contributed = initialCents;
  for (let m = 1; m <= months; m++) {
    balance = Math.round(balance * (1 + r)) + monthlyCents;
    contributed += monthlyCents;
    points.push({ month: m, contributedCents: contributed, balanceCents: balance });
  }
  return points;
}

/** Meses hasta llegar a una meta (null si no se llega en 100 años). */
export function monthsToGoal(initialCents: number, monthlyCents: number, annualRatePct: number, goalCents: number): number | null {
  if (initialCents >= goalCents) return 0;
  const r = annualRatePct / 100 / 12;
  let balance = initialCents;
  for (let m = 1; m <= 1200; m++) {
    balance = balance * (1 + r) + monthlyCents;
    if (balance >= goalCents) return m;
  }
  return null;
}

export function fmtMonths(months: number): string {
  if (months < 12) return `${months} ${months === 1 ? "mes" : "meses"}`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  const ys = `${y} ${y === 1 ? "año" : "años"}`;
  return m ? `${ys} y ${m} ${m === 1 ? "mes" : "meses"}` : ys;
}

// ---------------- CSV ----------------

/** Detecta el separador mirando la primera línea (; es lo habitual en bancos españoles). */
export function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? "";
  const counts = [";", ",", "\t", "|"].map((d) => [d, first.split(d).length - 1] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

/** CSV con comillas dobles (y comillas escapadas como ""). */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows.map((r) => r.map((c) => c.trim()));
}

/** Fecha de un CSV a yyyy-MM-dd: admite dd/mm/aaaa, dd-mm-aa, aaaa-mm-dd y dd.mm.aaaa. */
export function parseCsvDate(text: string): string | null {
  const t = text.trim();
  let y: number, m: number, d: number;
  let match = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (match) {
    y = +match[1];
    m = +match[2];
    d = +match[3];
  } else if ((match = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
    d = +match[1];
    m = +match[2];
    y = +match[3];
    if (y < 100) y += 2000;
  } else return null;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(y, m - 1, d);
  if (date.getMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Índice probable de una columna por su cabecera. */
export function guessColumn(headers: string[], patterns: RegExp[]): number {
  const norm = headers.map((h) => h.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""));
  for (const p of patterns) {
    const i = norm.findIndex((h) => p.test(h));
    if (i >= 0) return i;
  }
  return -1;
}
