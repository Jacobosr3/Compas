// Finanzas personales (port de FinanceService de .NET). Importes en céntimos; fechas "yyyy-MM-dd".
import { sql, ts } from "./db.ts";
import { HttpError } from "./http.ts";
import { addDays, addMonths, daysInMonth, fmtDate, localNow } from "./time.ts";
import { round } from "./util.ts";

export const AccountTypes = ["cash", "bank", "savings", "investment", "other"];
export const LiquidTypes = ["cash", "bank", "savings"];
export const CategoryKinds = ["expense", "income"];
export const RecurringKinds = ["expense", "income", "investment"];
export const TransactionKinds = ["expense", "income", "transfer"];
export const Frequencies = ["weekly", "monthly", "yearly"];
export const HoldingKinds = ["stock", "fund", "etf", "crypto", "savings", "other"];
const MaxCents = 100_000_000_000;

/** Error de datos (ArgumentException en .NET): 400 con el mensaje. */
export class ArgError extends Error {}
const arg = (m: string) => new ArgError(m);
export const notFoundErr = () => new HttpError(404, "");

// ---------------- utilidades ----------------

const D = (d: Date) => fmtDate(d);
const today = () => { const n = localNow(); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())); };
const ymd = (y: number, m1: number, d: number) => new Date(Date.UTC(y, m1 - 1, d));

export function tryParseDate(text: unknown): Date | null {
  if (typeof text !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return ymd(y, mo, d);
}
function parseDate(text: string | null | undefined, field: string): Date {
  const d = text ? tryParseDate(text) : null;
  if (!d) throw arg(`'${field}' debe tener el formato yyyy-MM-dd.`);
  return d;
}
function required(text: string | null | undefined, field: string, max: number): string {
  const t = (text ?? "").trim();
  if (!t) throw arg(`'${field}' es obligatorio.`);
  if (t.length > max) throw arg(`'${field}' admite como mucho ${max} caracteres.`);
  return t;
}
function optional(text: string | null | undefined, max: number): string | null {
  const t = text?.trim();
  if (!t) return null;
  return t.length > max ? t.slice(0, max) : t;
}
function oneOf(value: string | null | undefined, allowed: string[], field: string): string {
  if (value != null && allowed.includes(value)) return value;
  throw arg(`'${field}' debe ser ${allowed.join(", ")}.`);
}
function cents(value: number, field: string, allowNegative = false, allowZero = false) {
  if (!allowNegative && value < 0) throw arg(`'${field}' no puede ser negativo.`);
  if (!allowZero && value === 0) throw arg(`'${field}' no puede ser 0.`);
  if (Math.abs(value) > MaxCents) throw arg(`'${field}' es demasiado grande.`);
  return value;
}
function color(value: string | null | undefined, fallback: string) {
  const c = value?.trim();
  return c && (c.length === 7 || c.length === 9) && c[0] === "#" && /^[0-9a-fA-F]+$/.test(c.slice(1)) ? c : fallback;
}
const monthStart = (d: Date) => ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
const onDay = (y: number, m1: number, anchor: number) => ymd(y, m1, Math.min(Math.max(anchor, 1), daysInMonth(y, m1)));
export function nextOccurrence(cur: Date, freq: string, anchor: number): Date {
  if (freq === "weekly") return addDays(cur, 7);
  if (freq === "yearly") return onDay(cur.getUTCFullYear() + 1, cur.getUTCMonth() + 1, anchor);
  const n = addMonths(cur, 1);
  return onDay(n.getUTCFullYear(), n.getUTCMonth() + 1, anchor);
}
export const monthlyEquivalent = (amount: number, freq: string) =>
  freq === "weekly" ? round(amount * 52 / 12) : freq === "yearly" ? round(amount / 12) : amount;
function loanPayment(principal: number, ratePct: number, months: number) {
  if (months <= 0) return principal;
  const r = ratePct / 100 / 12;
  if (r <= 0) return Math.ceil(principal / months);
  return round(principal * r / (1 - Math.pow(1 + r, -months)));
}
function monthsLeft(outstanding: number, ratePct: number, payment: number): number | null {
  if (outstanding <= 0) return 0;
  if (payment <= 0) return null;
  const r = ratePct / 100 / 12;
  if (r <= 0) return Math.ceil(outstanding / payment);
  const interest = outstanding * r;
  if (payment <= interest) return null;
  return Math.ceil(-Math.log(1 - interest / payment) / Math.log(1 + r));
}
const monthsBetween = (a: Date, b: Date) => (a.getUTCFullYear() - b.getUTCFullYear()) * 12 + a.getUTCMonth() - b.getUTCMonth();
const daysBetween = (a: Date, b: Date) => (a.getTime() - b.getTime()) / 86_400_000;

const ACCENTED = "áàäâãéèëêíìïîóòöôõúùüûñç", PLAIN = "aaaaaeeeeiiiiooooouuuunc";
export function fold(s: string): string {
  let out = "";
  for (const ch of s.toLowerCase()) { const i = ACCENTED.indexOf(ch); out += i >= 0 ? PLAIN[i] : ch; }
  return out;
}
const euros = (c: number) => (c / 100).toFixed(2).replace(".", ",") + " €";
export function eur(c: number): string {
  const neg = c < 0, abs = Math.abs(c);
  const whole = Math.trunc(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const dec = abs % 100;
  return (neg ? "-" : "") + (dec === 0 ? whole : `${whole},${String(dec).padStart(2, "0")}`) + " €";
}
const one = (x: number) => (Math.round(x * 10) / 10).toString().replace(".", ",");

// ---------------- tipos ----------------

type Account = { Id: number; Name: string; Type: string; Currency: string; InitialBalanceCents: number; Color: string; IsArchived: boolean; SortOrder: number };
type Flow = { AccountId: number; TransferAccountId: number | null; Kind: string; AmountCents: number; Date: Date };
type Category = { Id: number; Name: string; Kind: string; Color: string; Emoji: string | null; IsArchived: boolean };
type Holding = { Id: number; Name: string; Kind: string; Symbol: string | null; Quantity: number; CostBasisCents: number; UnitPrice: number; AnnualRatePct: number | null; PriceUpdatedAt: Date };
export type ShareIn = { name: string; amountCents: number };

// ---------------- cuentas ----------------

const accountCols = sql`"Id", "Name", "Type", "Currency", "InitialBalanceCents", "Color", "IsArchived", "SortOrder"`;
const flows = (uid: number) => sql<Flow[]>`select "AccountId", "TransferAccountId", "Kind", "AmountCents", "Date" from "FinanceTransactions" where "UserId" = ${uid}`;

function balances(accounts: Account[], fl: Flow[], until?: Date) {
  const map = new Map(accounts.map((a) => [a.Id, a.InitialBalanceCents]));
  for (const f of fl) {
    if (until && f.Date > until) continue;
    if (map.has(f.AccountId)) map.set(f.AccountId, map.get(f.AccountId)! + (f.Kind === "income" ? f.AmountCents : -f.AmountCents));
    if (f.Kind === "transfer" && f.TransferAccountId !== null && map.has(f.TransferAccountId)) map.set(f.TransferAccountId, map.get(f.TransferAccountId)! + f.AmountCents);
  }
  return map;
}
const accountDto = (a: Account, balance: number) => ({
  id: a.Id, name: a.Name, type: a.Type, currency: a.Currency, initialBalanceCents: a.InitialBalanceCents, balanceCents: balance,
  color: a.Color, isArchived: a.IsArchived, sortOrder: a.SortOrder,
});
const allAccounts = (uid: number) =>
  sql<Account[]>`select ${accountCols} from "FinanceAccounts" where "UserId" = ${uid} order by "IsArchived", "SortOrder", "Name"`;

export async function listAccounts(uid: number) {
  const accounts = await allAccounts(uid);
  const b = balances(accounts, await flows(uid));
  return accounts.map((a) => accountDto(a, b.get(a.Id)!));
}

export type AccountIn = { name: string; type: string; initialBalanceCents: number; color: string | null; isArchived: boolean | null; sortOrder: number | null };
export async function saveAccount(uid: number, id: number | null, i: AccountIn) {
  const name = required(i.name, "name", 100);
  const type = oneOf(i.type, AccountTypes, "type");
  cents(i.initialBalanceCents, "initialBalanceCents", true, true);
  let a: Account;
  if (id !== null) {
    const [row] = await sql<Account[]>`select ${accountCols} from "FinanceAccounts" where "UserId" = ${uid} and "Id" = ${id}`;
    if (!row) throw notFoundErr();
    a = row;
  } else {
    const [{ n }] = await sql`select count(*)::int as n from "FinanceAccounts" where "UserId" = ${uid}`;
    a = { Id: 0, Name: "", Type: "bank", Currency: "EUR", InitialBalanceCents: 0, Color: "#22d3ee", IsArchived: false, SortOrder: n };
  }
  a.Name = name; a.Type = type; a.InitialBalanceCents = i.initialBalanceCents; a.Color = color(i.color, a.Color);
  if (i.isArchived !== null) a.IsArchived = i.isArchived;
  if (i.sortOrder !== null) a.SortOrder = i.sortOrder;
  if (id !== null) {
    await sql`update "FinanceAccounts" set "Name" = ${a.Name}, "Type" = ${a.Type}, "InitialBalanceCents" = ${a.InitialBalanceCents}, "Color" = ${a.Color},
              "IsArchived" = ${a.IsArchived}, "SortOrder" = ${a.SortOrder} where "Id" = ${a.Id}`;
  } else {
    [{ Id: a.Id }] = await sql`insert into "FinanceAccounts" ("UserId", "Name", "Type", "Currency", "InitialBalanceCents", "Color", "IsArchived", "SortOrder", "CreatedAt")
      values (${uid}, ${a.Name}, ${a.Type}, ${a.Currency}, ${a.InitialBalanceCents}, ${a.Color}, ${a.IsArchived}, ${a.SortOrder}, ${ts(new Date())}) returning "Id"`;
  }
  return accountDto(a, balances([a], await flows(uid)).get(a.Id)!);
}

export async function deleteAccount(uid: number, id: number) {
  const [a] = await sql`select 1 from "FinanceAccounts" where "UserId" = ${uid} and "Id" = ${id}`;
  if (!a) return false;
  const [t] = await sql`select 1 from "FinanceTransactions" where "UserId" = ${uid} and "TransferAccountId" = ${id} limit 1`;
  if (t) throw arg("Esta cuenta recibe transferencias de otras cuentas. Archívala en lugar de borrarla.");
  await sql`delete from "FinanceAccounts" where "Id" = ${id}`;
  return true;
}

// ---------------- categorías ----------------

const DefaultCategories: [string, string, string, string][] = [
  ["Supermercado", "expense", "#22c55e", "🛒"], ["Restaurantes", "expense", "#f97316", "🍽️"], ["Transporte", "expense", "#3b82f6", "🚌"],
  ["Casa", "expense", "#a855f7", "🏠"], ["Facturas", "expense", "#eab308", "💡"], ["Suscripciones", "expense", "#ec4899", "🔁"],
  ["Ocio", "expense", "#06b6d4", "🎉"], ["Salud", "expense", "#ef4444", "🩺"], ["Ropa", "expense", "#f43f5e", "👕"],
  ["Otros gastos", "expense", "#94a3b8", "📦"], ["Nómina", "income", "#10b981", "💼"], ["Otros ingresos", "income", "#14b8a6", "💶"],
];

export async function ensureCategories(uid: number) {
  const [any] = await sql`select 1 from "FinanceCategories" where "UserId" = ${uid} limit 1`;
  if (any) return;
  const rows = DefaultCategories.map(([Name, Kind, Color, Emoji]) => ({ UserId: uid, Name, Kind, Color, Emoji, IsArchived: false }));
  await sql`insert into "FinanceCategories" ${sql(rows)} on conflict do nothing`;
}
const catCols = sql`"Id", "Name", "Kind", "Color", "Emoji", "IsArchived"`;
const categoryDto = (c: Category) => ({ id: c.Id, name: c.Name, kind: c.Kind, color: c.Color, emoji: c.Emoji, isArchived: c.IsArchived });

export async function listCategories(uid: number) {
  await ensureCategories(uid);
  return (await sql<Category[]>`select ${catCols} from "FinanceCategories" where "UserId" = ${uid} order by "Kind", "IsArchived", "Name"`).map(categoryDto);
}

export type CategoryIn = { name: string; kind: string; color: string | null; emoji: string | null; isArchived: boolean | null };
export async function saveCategory(uid: number, id: number | null, i: CategoryIn) {
  const name = required(i.name, "name", 60);
  const kind = oneOf(i.kind, CategoryKinds, "kind");
  let c: Category = { Id: 0, Name: "", Kind: "expense", Color: "#94a3b8", Emoji: null, IsArchived: false };
  if (id !== null) {
    const [row] = await sql<Category[]>`select ${catCols} from "FinanceCategories" where "UserId" = ${uid} and "Id" = ${id}`;
    if (!row) throw notFoundErr();
    c = row;
  }
  const [dup] = await sql`select 1 from "FinanceCategories" where "UserId" = ${uid} and "Id" <> ${c.Id} and "Kind" = ${kind} and "Name" = ${name}`;
  if (dup) throw arg("Ya tienes una categoría con ese nombre.");
  c.Name = name; c.Kind = kind; c.Color = color(i.color, c.Color); c.Emoji = optional(i.emoji, 16);
  if (i.isArchived !== null) c.IsArchived = i.isArchived;
  if (id !== null) {
    await sql`update "FinanceCategories" set "Name" = ${c.Name}, "Kind" = ${c.Kind}, "Color" = ${c.Color}, "Emoji" = ${c.Emoji}, "IsArchived" = ${c.IsArchived} where "Id" = ${c.Id}`;
  } else {
    [{ Id: c.Id }] = await sql`insert into "FinanceCategories" ("UserId", "Name", "Kind", "Color", "Emoji", "IsArchived")
      values (${uid}, ${c.Name}, ${c.Kind}, ${c.Color}, ${c.Emoji}, ${c.IsArchived}) returning "Id"`;
  }
  return categoryDto(c);
}

export async function deleteCategory(uid: number, id: number) {
  const r = await sql`delete from "FinanceCategories" where "UserId" = ${uid} and "Id" = ${id} returning 1`;
  return r.length > 0;
}

// ---------------- movimientos ----------------

type TxRow = {
  Id: number; AccountId: number; AccountName: string | null; Date: Date; AmountCents: number; Kind: string;
  CategoryId: number | null; CategoryName: string | null; CategoryColor: string | null; CategoryEmoji: string | null;
  TransferAccountId: number | null; TransferAccountName: string | null; Note: string | null; RecurringId: number | null;
  HoldingId: number | null; HoldingName: string | null; HoldingUnits: number | null;
};
const txSelect = sql`select t."Id", t."AccountId", a."Name" as "AccountName", t."Date", t."AmountCents", t."Kind",
  t."CategoryId", c."Name" as "CategoryName", c."Color" as "CategoryColor", c."Emoji" as "CategoryEmoji",
  t."TransferAccountId", ta."Name" as "TransferAccountName", t."Note", t."RecurringId", t."HoldingId", h."Name" as "HoldingName", t."HoldingUnits"
  from "FinanceTransactions" t
  left join "FinanceAccounts" a on a."Id" = t."AccountId"
  left join "FinanceAccounts" ta on ta."Id" = t."TransferAccountId"
  left join "FinanceCategories" c on c."Id" = t."CategoryId"
  left join "FinanceHoldings" h on h."Id" = t."HoldingId"`;
const txDto = (t: TxRow) => ({
  id: t.Id, accountId: t.AccountId, accountName: t.AccountName ?? "", date: D(t.Date), amountCents: t.AmountCents, kind: t.Kind,
  categoryId: t.CategoryId, categoryName: t.CategoryName, categoryColor: t.CategoryColor, categoryEmoji: t.CategoryEmoji,
  transferAccountId: t.TransferAccountId, transferAccountName: t.TransferAccountName, note: t.Note, recurringId: t.RecurringId,
  holdingId: t.HoldingId, holdingName: t.HoldingName, isInvestment: t.HoldingUnits !== null,
});
async function loadTx(id: number) {
  const [t] = await sql<TxRow[]>`${txSelect} where t."Id" = ${id}`;
  return txDto(t);
}

export async function listTransactions(uid: number, f: { from?: string; to?: string; accountId: number | null; categoryId: number | null; kind?: string; q?: string; limit: number }) {
  const conds = [sql`t."UserId" = ${uid}`];
  if (f.from) conds.push(sql`t."Date" >= ${ts(parseDate(f.from, "from"))}`);
  if (f.to) conds.push(sql`t."Date" <= ${ts(parseDate(f.to, "to"))}`);
  if (f.accountId !== null) conds.push(sql`(t."AccountId" = ${f.accountId} or t."TransferAccountId" = ${f.accountId})`);
  if (f.categoryId !== null) conds.push(f.categoryId === 0 ? sql`(t."CategoryId" is null and t."Kind" <> 'transfer')` : sql`t."CategoryId" = ${f.categoryId}`);
  if (f.kind) conds.push(sql`t."Kind" = ${oneOf(f.kind, TransactionKinds, "kind")}`);
  const take = Math.min(Math.max(f.limit, 1), 2000);
  const where = conds.reduce((acc, c) => sql`${acc} and ${c}`);
  let list: TxRow[] = await sql<TxRow[]>`${txSelect} where ${where} order by t."Date" desc, t."Id" desc limit ${f.q ? 5000 : take}`;
  if (f.q) {
    const n = fold(f.q);
    list = list.filter((t) => [t.Note, t.CategoryName, t.AccountName, t.HoldingName].some((s) => fold(s ?? "").includes(n))).slice(0, take);
  }
  return list.map(txDto);
}

export type TxIn = {
  accountId: number; date: string | null; amountCents: number; kind: string; categoryId: number | null; transferAccountId: number | null;
  note: string | null; shares: ShareIn[] | null; holdingId: number | null;
};
const accountExists = async (uid: number, id: number) => (await sql`select 1 from "FinanceAccounts" where "UserId" = ${uid} and "Id" = ${id}`).length > 0;

async function validateTx(uid: number, i: TxIn) {
  const kind = oneOf(i.kind, TransactionKinds, "kind");
  cents(i.amountCents, "amountCents");
  const date = parseDate(i.date, "date");
  if (!(await accountExists(uid, i.accountId))) throw arg("La cuenta no existe.");
  let transferTo: number | null = null, category: number | null = null;
  if (kind === "transfer") {
    const dest = i.transferAccountId;
    if (dest === null || !(await accountExists(uid, dest))) throw arg("Elige la cuenta de destino de la transferencia.");
    if (dest === i.accountId) throw arg("La cuenta de origen y la de destino no pueden ser la misma.");
    transferTo = dest;
  } else if (i.categoryId !== null) {
    const [c] = await sql<Category[]>`select "Kind" from "FinanceCategories" where "UserId" = ${uid} and "Id" = ${i.categoryId}`;
    if (!c) throw arg("La categoría no existe.");
    if (c.Kind !== kind) throw arg(kind === "expense" ? "Esa categoría es de ingresos." : "Esa categoría es de gastos.");
    category = i.categoryId;
  }
  return { AccountId: i.accountId, Date: date, AmountCents: i.amountCents, Kind: kind, CategoryId: category, TransferAccountId: transferTo, Note: optional(i.note, 300) };
}

function validShares(shares: ShareIn[] | null, kind: string, total: number): ShareIn[] {
  const list = (shares ?? []).map((x) => ({ name: (x.name ?? "").trim(), amountCents: x.amountCents }));
  if (list.length === 0) return list;
  if (kind !== "expense") throw arg("Solo los gastos se pueden compartir.");
  if (list.length > 20) throw arg("Como mucho 20 personas por gasto compartido.");
  for (const x of list) {
    if (!x.name) throw arg("Cada persona necesita un nombre.");
    if (x.name.length > 60) throw arg("Los nombres admiten como mucho 60 caracteres.");
    if (x.amountCents <= 0) throw arg(`Indica cuánto le toca a ${x.name}.`);
  }
  if (new Set(list.map((x) => x.name.toLowerCase())).size !== list.length) throw arg("Hay nombres repetidos.");
  if (list.reduce((s, x) => s + x.amountCents, 0) > total) throw arg("Entre todos pagan más que el gasto completo.");
  return list;
}

/** Aportación: suma participaciones y lo invertido a la posición (en memoria; quien llama lo guarda). */
function contribute(h: Holding, cents: number) {
  if (h.UnitPrice <= 0) throw arg(`Pon primero el precio actual de «${h.Name}» para saber cuántas participaciones compras.`);
  const units = round(cents / 100 / h.UnitPrice, 10);
  h.Quantity = round(h.Quantity + units, 10);
  h.CostBasisCents += cents;
  return units;
}
const holdingCols = sql`"Id", "Name", "Kind", "Symbol", "Quantity", "CostBasisCents", "UnitPrice", "PriceUpdatedAt", "AnnualRatePct"`;
/**
 * Cuenta remunerada: cada participación vale 1 € al apuntar el saldo y crece a diario según la TAE, así las aportaciones
 * posteriores solo generan intereses desde que entran. El precio crecido no se guarda: se calcula al leer.
 */
const withInterest = (h: Holding): Holding => {
  if (h.Kind !== "savings" || !h.AnnualRatePct) return h;
  const days = Math.max(0, Math.floor(daysBetween(today(), h.PriceUpdatedAt)));
  return { ...h, UnitPrice: round(h.UnitPrice * Math.pow(1 + h.AnnualRatePct / 100, days / 365), 10) };
};
const saveHoldingAmounts = (tx: typeof sql, h: Holding) =>
  tx`update "FinanceHoldings" set "Quantity" = ${h.Quantity}, "CostBasisCents" = ${h.CostBasisCents} where "Id" = ${h.Id}`;

async function createContribution(uid: number, i: TxIn) {
  cents(i.amountCents, "amountCents");
  const date = parseDate(i.date, "date");
  if (!(await accountExists(uid, i.accountId))) throw arg("La cuenta no existe.");
  if (i.holdingId === null) throw arg("Elige la inversión a la que aportar.");
  const [stored] = await sql<Holding[]>`select ${holdingCols} from "FinanceHoldings" where "UserId" = ${uid} and "Id" = ${i.holdingId}`;
  if (!stored) throw arg("La inversión no existe.");
  const h = withInterest(stored);
  const units = contribute(h, i.amountCents);
  const note = optional(i.note, 300) ?? `Aportación a ${h.Name}`;
  const id = await sql.begin(async (tx) => {
    await saveHoldingAmounts(tx as unknown as typeof sql, h);
    const [{ Id }] = await tx`insert into "FinanceTransactions" ("UserId", "AccountId", "Date", "AmountCents", "Kind", "Note", "CreatedAt", "HoldingId", "HoldingUnits")
      values (${uid}, ${i.accountId}, ${ts(date)}, ${i.amountCents}, 'transfer', ${note}, ${ts(new Date())}, ${h.Id}, ${units}) returning "Id"`;
    return Id as number;
  });
  return loadTx(id);
}

export async function createTransaction(uid: number, i: TxIn) {
  if (i.kind === "investment") return createContribution(uid, i);
  const t = await validateTx(uid, i);
  const shares = validShares(i.shares, t.Kind, t.AmountCents);
  const id = await sql.begin(async (tx) => {
    const [{ Id }] = await tx`insert into "FinanceTransactions" ("UserId", "AccountId", "Date", "AmountCents", "Kind", "CategoryId", "TransferAccountId", "Note", "CreatedAt")
      values (${uid}, ${t.AccountId}, ${ts(t.Date)}, ${t.AmountCents}, ${t.Kind}, ${t.CategoryId}, ${t.TransferAccountId}, ${t.Note}, ${ts(new Date())}) returning "Id"`;
    for (const s of shares) await tx`insert into "FinanceTransactionShares" ("UserId", "TransactionId", "Name", "AmountCents") values (${uid}, ${Id}, ${s.name}, ${s.amountCents})`;
    return Id as number;
  });
  return loadTx(id);
}

export async function updateTransaction(uid: number, id: number, i: TxIn) {
  const [cur] = await sql<{ Id: number; Date: Date; RecurringId: number | null; HoldingUnits: number | null }[]>`
    select "Id", "Date", "RecurringId", "HoldingUnits" from "FinanceTransactions" where "UserId" = ${uid} and "Id" = ${id}`;
  if (!cur) return null;
  if (cur.HoldingUnits !== null) {
    const date = parseDate(i.date, "date");
    const unlink = cur.RecurringId !== null && date.getTime() !== cur.Date.getTime();
    await sql`update "FinanceTransactions" set "Date" = ${ts(date)}, "Note" = ${optional(i.note, 300)} ${unlink ? sql`, "RecurringId" = null` : sql``} where "Id" = ${id}`;
    return loadTx(id);
  }
  const t = await validateTx(uid, i);
  const wanted = i.shares !== null ? validShares(i.shares, t.Kind, t.AmountCents) : t.Kind !== "expense" ? [] : null;
  const unlink = cur.RecurringId !== null && t.Date.getTime() !== cur.Date.getTime();
  await sql.begin(async (tx) => {
    await tx`update "FinanceTransactions" set "AccountId" = ${t.AccountId}, "Date" = ${ts(t.Date)}, "AmountCents" = ${t.AmountCents}, "Kind" = ${t.Kind},
             "CategoryId" = ${t.CategoryId}, "TransferAccountId" = ${t.TransferAccountId}, "Note" = ${t.Note} ${unlink ? tx`, "RecurringId" = null` : tx``}
             where "Id" = ${id}`;
    if (wanted !== null) await syncShares(tx as unknown as typeof sql, uid, id, wanted);
  });
  return loadTx(id);
}

/** Ajusta las personas de un gasto ya registrado, emparejando por nombre para no perder lo cobrado. */
async function syncShares(tx: typeof sql, uid: number, txId: number, wanted: ShareIn[]) {
  const old = await tx<{ Id: number; Name: string; PaidTransactionId: number | null }[]>`
    select "Id", "Name", "PaidTransactionId" from "FinanceTransactionShares" where "TransactionId" = ${txId} order by "Id"`;
  const byName = new Map(wanted.map((w) => [w.name.toLowerCase(), w]));
  for (const o of old) {
    const keep = byName.get(o.Name.toLowerCase());
    if (keep) {
      byName.delete(o.Name.toLowerCase());
      await tx`update "FinanceTransactionShares" set "Name" = ${keep.name}, "AmountCents" = ${keep.amountCents} where "Id" = ${o.Id}`;
      if (o.PaidTransactionId !== null) await tx`update "FinanceTransactions" set "AmountCents" = ${keep.amountCents} where "Id" = ${o.PaidTransactionId}`;
      continue;
    }
    await tx`delete from "FinanceTransactionShares" where "Id" = ${o.Id}`;
    if (o.PaidTransactionId !== null) await tx`delete from "FinanceTransactions" where "Id" = ${o.PaidTransactionId}`;
  }
  for (const w of wanted) {
    if (byName.has(w.name.toLowerCase())) {
      await tx`insert into "FinanceTransactionShares" ("UserId", "TransactionId", "Name", "AmountCents") values (${uid}, ${txId}, ${w.name}, ${w.amountCents})`;
    }
  }
}

export async function deleteTransaction(uid: number, id: number) {
  const [t] = await sql<{ AmountCents: number; HoldingId: number | null; HoldingUnits: number | null }[]>`
    select "AmountCents", "HoldingId", "HoldingUnits" from "FinanceTransactions" where "UserId" = ${uid} and "Id" = ${id}`;
  if (!t) return false;
  await sql.begin(async (tx) => {
    if (t.HoldingId !== null && t.HoldingUnits !== null) {
      let units = t.HoldingUnits;
      const [h] = await tx<Holding[]>`select ${holdingCols} from "FinanceHoldings" where "Id" = ${t.HoldingId}`;
      // En una cuenta remunerada el precio vuelve a 1 al cambiar saldo o TAE: las participaciones de antes valen otra cosa.
      if (h?.Kind === "savings") units = Math.max(units, round(t.AmountCents / 100 / withInterest(h).UnitPrice, 10));
      await tx`update "FinanceHoldings" set "Quantity" = greatest(0, "Quantity" - ${units}), "CostBasisCents" = greatest(0, "CostBasisCents" - ${t.AmountCents})
               where "Id" = ${t.HoldingId}`;
    }
    await tx`delete from "FinanceTransactions" where "Id" = ${id}`;
  });
  return true;
}

async function importHash(accountId: number, date: Date, signed: number, note: string | null) {
  const data = new TextEncoder().encode(`${accountId}|${D(date)}|${signed}|${fold(note ?? "").trim()}`);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function importRows(uid: number, accountId: number, rows: { date: string | null; amountCents: number; note: string | null; categoryId: number | null }[] | null) {
  if (!(await accountExists(uid, accountId))) throw arg("La cuenta no existe.");
  if (!rows || rows.length === 0) throw arg("No hay filas que importar.");
  if (rows.length > 5000) throw arg("Como mucho 5000 filas por importación.");
  const cats = new Map((await sql<Category[]>`select "Id", "Kind" from "FinanceCategories" where "UserId" = ${uid}`).map((c) => [c.Id, c.Kind]));
  const existing = new Set((await sql<{ ImportHash: string }[]>`select "ImportHash" from "FinanceTransactions"
    where "UserId" = ${uid} and "AccountId" = ${accountId} and "ImportHash" is not null`).map((r) => r.ImportHash));
  let imported = 0, skipped = 0;
  const now = ts(new Date());
  const toInsert: Record<string, unknown>[] = [];
  for (const row of rows) {
    const date = tryParseDate(row.date);
    if (row.amountCents === 0 || Math.abs(row.amountCents) > MaxCents || !date) { skipped++; continue; }
    const note = optional(row.note, 300);
    const hash = await importHash(accountId, date, row.amountCents, note);
    if (existing.has(hash)) { skipped++; continue; }
    existing.add(hash);
    const kind = row.amountCents < 0 ? "expense" : "income";
    const category = row.categoryId !== null && cats.get(row.categoryId) === kind ? row.categoryId : null;
    toInsert.push({ UserId: uid, AccountId: accountId, Date: fmtDate(date) + "T00:00:00", AmountCents: Math.abs(row.amountCents), Kind: kind, CategoryId: category, Note: note, ImportHash: hash, CreatedAt: now });
    imported++;
  }
  await sql.begin(async (tx) => {
    for (let i = 0; i < toInsert.length; i += 500) await tx`insert into "FinanceTransactions" ${sql(toInsert.slice(i, i + 500))}`;
  });
  return { imported, skipped };
}

// ---------------- presupuestos ----------------

const isPayroll = (category: string | null | undefined, name: string | null | undefined) =>
  fold(category ?? "").trim() === "nomina" || fold(name ?? "").includes("nomina");

type Rec = {
  Id: number; Name: string; AmountCents: number; Kind: string; AccountId: number; AccountName: string | null; CategoryId: number | null;
  CategoryName: string | null; CategoryColor: string | null; CategoryEmoji: string | null; Frequency: string; AnchorDay: number; NextDate: Date;
  IsActive: boolean; HoldingId: number | null; HoldingName: string | null;
};
const recSelect = sql`select r."Id", r."Name", r."AmountCents", r."Kind", r."AccountId", a."Name" as "AccountName", r."CategoryId", c."Name" as "CategoryName",
  c."Color" as "CategoryColor", c."Emoji" as "CategoryEmoji", r."Frequency", r."AnchorDay", r."NextDate", r."IsActive", r."HoldingId", h."Name" as "HoldingName"
  from "FinanceRecurrings" r left join "FinanceAccounts" a on a."Id" = r."AccountId" left join "FinanceCategories" c on c."Id" = r."CategoryId"
  left join "FinanceHoldings" h on h."Id" = r."HoldingId"`;

async function payrollRecurring(uid: number) {
  const list = await sql<Rec[]>`${recSelect} where r."UserId" = ${uid} and r."IsActive" and r."Kind" = 'income' and r."Frequency" = 'monthly' order by r."Id"`;
  const payroll = list.filter((r) => isPayroll(r.CategoryName, r.Name));
  return payroll.reduce<Rec | null>((best, r) => (!best || r.AmountCents > best.AmountCents ? r : best), null);
}

type Period = { start: Date; end: Date };
async function budgetPeriods(uid: number): Promise<{ of: (d: Date) => Period; fromPayday: boolean }> {
  const payroll = await payrollRecurring(uid);
  if (payroll) {
    const anchor = payroll.AnchorDay;
    return {
      of: (d) => {
        let start = onDay(d.getUTCFullYear(), d.getUTCMonth() + 1, anchor);
        if (start > d) { const p = addMonths(d, -1); start = onDay(p.getUTCFullYear(), p.getUTCMonth() + 1, anchor); }
        const n = addMonths(start, 1);
        return { start, end: onDay(n.getUTCFullYear(), n.getUTCMonth() + 1, anchor) };
      },
      fromPayday: true,
    };
  }
  const days = await paydays(uid, today(), null);
  if (days.length === 0) return { of: (d) => ({ start: monthStart(d), end: addMonths(monthStart(d), 1) }), fromPayday: false };
  return {
    of: (d) => {
      const last = [...days].reverse().find((x) => x <= d);
      const start = last ?? monthStart(d);
      const next = days.find((x) => x > start);
      let end = next ?? addMonths(start, 1);
      if (!last && end > addMonths(monthStart(d), 1)) end = addMonths(monthStart(d), 1);
      return { start, end };
    },
    fromPayday: true,
  };
}

/** Días de cobro de la nómina (de más antiguo a más reciente, ≤ hoy, como mucho 14). */
async function paydays(uid: number, t: Date, knownPayroll: Rec | null | undefined): Promise<Date[]> {
  const payroll = knownPayroll === undefined ? await payrollRecurring(uid) : knownPayroll;
  const days: Date[] = [];
  if (payroll) {
    const prev = (d: Date) => { const m = addMonths(d, -1); return onDay(m.getUTCFullYear(), m.getUTCMonth() + 1, payroll.AnchorDay); };
    let d = payroll.NextDate;
    for (let g = 0; d > t && g < 400; g++) d = prev(d);
    for (let i = 0; i < 14; i++) { days.push(d); d = prev(d); }
    return days.reverse();
  }
  const since = addMonths(t, -15);
  const incomes = await sql<{ Date: Date; Note: string | null; CategoryName: string | null }[]>`
    select t."Date", t."Note", c."Name" as "CategoryName" from "FinanceTransactions" t left join "FinanceCategories" c on c."Id" = t."CategoryId"
    where t."UserId" = ${uid} and t."Kind" = 'income' and t."Date" <= ${ts(t)} and t."Date" >= ${ts(since)}`;
  const dates = [...new Set(incomes.filter((x) => isPayroll(x.CategoryName, x.Note)).map((x) => x.Date.getTime()))].sort((a, b) => a - b).map((x) => new Date(x));
  for (const date of dates) if (days.length === 0 || daysBetween(date, days[days.length - 1]) > 20) days.push(date);
  if (days.length > 0 && daysBetween(t, days[days.length - 1]) > 45) days.length = 0;
  return days.slice(-14);
}

export async function listBudgets(uid: number, month: string | null) {
  const { of, fromPayday } = await budgetPeriods(uid);
  const t = today();
  let period = of(t);
  if (month && month.trim()) {
    const m = /^(\d{4})-(\d{2})$/.exec(month);
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw arg("'month' debe tener el formato yyyy-MM.");
    const back = (t.getUTCFullYear() - Number(m[1])) * 12 + t.getUTCMonth() + 1 - Number(m[2]);
    for (let i = 0; i < back && i < 240; i++) period = of(addDays(period.start, -1));
  }
  const budgets = await sql<{ Id: number; CategoryId: number; MonthlyLimitCents: number; CreatedAt: Date; ResetAt: Date | null; Name: string | null; Color: string | null; Emoji: string | null }[]>`
    select b."Id", b."CategoryId", b."MonthlyLimitCents", b."CreatedAt", b."ResetAt", c."Name", c."Color", c."Emoji"
    from "FinanceBudgets" b left join "FinanceCategories" c on c."Id" = b."CategoryId" where b."UserId" = ${uid} order by b."Id"`;
  if (budgets.length === 0) return [];
  const created = (b: { CreatedAt: Date }) => b.CreatedAt.getUTCFullYear() < 2000 ? t : new Date(Date.UTC(b.CreatedAt.getUTCFullYear(), b.CreatedAt.getUTCMonth(), b.CreatedAt.getUTCDate()));
  const firstStart = budgets.map((b) => of(created(b)).start).reduce((a, b) => (b < a ? b : a));
  const from = firstStart < period.start ? firstStart : period.start;
  const catIds = budgets.map((b) => b.CategoryId);
  const expenses = await sql<{ Id: number; Cat: number; Date: Date; AmountCents: number; Others: number }[]>`
    select t."Id", t."CategoryId" as "Cat", t."Date", t."AmountCents",
      coalesce((select sum(s."AmountCents") from "FinanceTransactionShares" s where s."TransactionId" = t."Id" and s."UserId" = ${uid}), 0)::bigint as "Others"
    from "FinanceTransactions" t
    where t."UserId" = ${uid} and t."Kind" = 'expense' and t."CategoryId" = any(${catIds}::int[]) and t."Date" >= ${ts(from)} and t."Date" < ${ts(period.end)}`;
  const spent = (cat: number, s: Date, e: Date) =>
    expenses.filter((x) => x.Cat === cat && x.Date >= s && x.Date < e).reduce((sum, x) => sum + Math.max(0, x.AmountCents - x.Others), 0);
  const list = budgets.map((b) => {
    let carry = 0;
    // Si se reinició, solo se arrastra desde el tramo del reinicio; los tramos anteriores se siguen viendo como estaban.
    const reset = b.ResetAt ? of(b.ResetAt) : null;
    let p = reset && reset.start <= period.start ? reset : of(created(b));
    for (let g = 0; p.start < period.start && g < 240; g++) {
      carry += b.MonthlyLimitCents - spent(b.CategoryId, p.start, p.end);
      const next = of(p.end);
      if (next.start <= p.start) break;
      p = next;
    }
    return {
      id: b.Id, categoryId: b.CategoryId, categoryName: b.Name ?? "", categoryColor: b.Color ?? "#94a3b8", categoryEmoji: b.Emoji,
      monthlyLimitCents: b.MonthlyLimitCents, spentCents: spent(b.CategoryId, period.start, period.end), carryCents: carry,
      isReset: reset !== null && reset.start.getTime() === period.start.getTime(),
      periodStart: D(period.start), periodEnd: D(addDays(period.end, -1)), periodFromPayday: fromPayday,
    };
  });
  const ratio = (b: { monthlyLimitCents: number; carryCents: number; spentCents: number }) =>
    b.monthlyLimitCents + b.carryCents > 0 ? b.spentCents / (b.monthlyLimitCents + b.carryCents) : Number.MAX_VALUE;
  return list.map((b, i) => ({ b, i })).sort((x, y) => ratio(y.b) - ratio(x.b) || x.i - y.i).map((x) => x.b);
}

export async function upsertBudget(uid: number, categoryId: number, limit: number) {
  cents(limit, "monthlyLimitCents");
  const [c] = await sql<Category[]>`select "Kind" from "FinanceCategories" where "UserId" = ${uid} and "Id" = ${categoryId}`;
  if (!c) throw arg("La categoría no existe.");
  if (c.Kind !== "expense") throw arg("Los presupuestos son para categorías de gasto.");
  const [b] = await sql`select "Id" from "FinanceBudgets" where "UserId" = ${uid} and "CategoryId" = ${categoryId}`;
  let id: number;
  if (b) {
    id = b.Id;
    await sql`update "FinanceBudgets" set "MonthlyLimitCents" = ${limit} where "Id" = ${id}`;
  } else {
    [{ Id: id }] = await sql`insert into "FinanceBudgets" ("UserId", "CategoryId", "MonthlyLimitCents", "CreatedAt")
      values (${uid}, ${categoryId}, ${limit}, ${ts(today())}) returning "Id"`;
  }
  return (await listBudgets(uid, null)).find((x) => x.id === id)!;
}

/** Pone a cero lo arrastrado de todos los presupuestos. Los gastos no se tocan y los del tramo actual siguen contando. */
export async function resetBudgets(uid: number) {
  const { of } = await budgetPeriods(uid);
  const t = today();
  // Se guarda el reinicio de un tramo anterior para poder volver a él si este se deshace.
  await sql`update "FinanceBudgets" set "PrevResetAt" = case when "ResetAt" >= ${ts(of(t).start)} then "PrevResetAt" else "ResetAt" end,
    "ResetAt" = ${ts(t)} where "UserId" = ${uid}`;
  return await listBudgets(uid, null);
}

/** Deshace el reinicio del tramo actual: se vuelve a contar lo que sobró o faltó en los anteriores. */
export async function undoResetBudgets(uid: number) {
  const { of } = await budgetPeriods(uid);
  await sql`update "FinanceBudgets" set "ResetAt" = "PrevResetAt", "PrevResetAt" = null
    where "UserId" = ${uid} and "ResetAt" >= ${ts(of(today()).start)}`;
  return await listBudgets(uid, null);
}

export async function deleteBudget(uid: number, id: number) {
  return (await sql`delete from "FinanceBudgets" where "UserId" = ${uid} and "Id" = ${id} returning 1`).length > 0;
}

// ---------------- recurrentes ----------------

async function recurringDtos(uid: number, rows: Rec[]) {
  const ids = rows.map((r) => r.Id);
  const shares = ids.length ? await sql<{ RecurringId: number; Name: string; AmountCents: number }[]>`
    select "RecurringId", "Name", "AmountCents" from "FinanceRecurringShares" where "UserId" = ${uid} and "RecurringId" = any(${ids}::int[]) order by "Id"` : [];
  return rows.map((r) => {
    const mine = shares.filter((s) => s.RecurringId === r.Id).map((s) => ({ name: s.Name, amountCents: s.AmountCents }));
    return {
      id: r.Id, name: r.Name, amountCents: r.AmountCents, kind: r.Kind, accountId: r.AccountId, accountName: r.AccountName ?? "",
      categoryId: r.CategoryId, categoryName: r.CategoryName, categoryColor: r.CategoryColor, categoryEmoji: r.CategoryEmoji,
      frequency: r.Frequency, anchorDay: r.AnchorDay, nextDate: D(r.NextDate), isActive: r.IsActive,
      monthlyEquivalentCents: monthlyEquivalent(r.AmountCents, r.Frequency), shares: mine,
      myShareCents: r.AmountCents - mine.reduce((s, x) => s + x.amountCents, 0), holdingId: r.HoldingId, holdingName: r.HoldingName,
    };
  });
}

export async function listRecurrings(uid: number) {
  return recurringDtos(uid, await sql<Rec[]>`${recSelect} where r."UserId" = ${uid} order by r."IsActive" desc, r."NextDate", r."Id"`);
}

export type RecIn = {
  name: string; amountCents: number; kind: string; accountId: number; categoryId: number | null; frequency: string; nextDate: string;
  isActive: boolean | null; shares: ShareIn[] | null; holdingId: number | null;
};
export async function saveRecurring(uid: number, id: number | null, i: RecIn) {
  const name = required(i.name, "name", 100);
  const kind = oneOf(i.kind, RecurringKinds, "kind");
  const freq = oneOf(i.frequency, Frequencies, "frequency");
  cents(i.amountCents, "amountCents");
  const next = parseDate(i.nextDate, "nextDate");
  if (!(await accountExists(uid, i.accountId))) throw arg("La cuenta no existe.");
  let category: number | null = null, holding: number | null = null;
  if (kind === "investment") {
    if (i.holdingId === null) throw arg("Elige la inversión a la que aportar.");
    const [h] = await sql<Holding[]>`select "Name", "UnitPrice" from "FinanceHoldings" where "UserId" = ${uid} and "Id" = ${i.holdingId}`;
    if (!h) throw arg("La inversión no existe.");
    if (h.UnitPrice <= 0) throw arg(`Pon primero el precio actual de «${h.Name}» para saber cuántas participaciones compra cada aportación.`);
    holding = i.holdingId;
  } else if (i.categoryId !== null) {
    const [c] = await sql<Category[]>`select "Kind" from "FinanceCategories" where "UserId" = ${uid} and "Id" = ${i.categoryId}`;
    if (!c) throw arg("La categoría no existe.");
    if (c.Kind !== kind) throw arg("La categoría no es del mismo tipo (gasto o ingreso).");
    category = i.categoryId;
  }
  const shares = validShares(i.shares, kind, i.amountCents);
  let rid = id;
  if (id !== null) {
    const [r] = await sql`select "IsActive" from "FinanceRecurrings" where "UserId" = ${uid} and "Id" = ${id}`;
    if (!r) throw notFoundErr();
  }
  await sql.begin(async (tx) => {
    if (rid !== null) {
      await tx`update "FinanceRecurrings" set "Name" = ${name}, "Kind" = ${kind}, "Frequency" = ${freq}, "AmountCents" = ${i.amountCents},
               "AccountId" = ${i.accountId}, "CategoryId" = ${category}, "HoldingId" = ${holding}, "NextDate" = ${ts(next)}, "AnchorDay" = ${next.getUTCDate()}
               ${i.isActive !== null ? tx`, "IsActive" = ${i.isActive}` : tx``} where "Id" = ${rid}`;
    } else {
      [{ Id: rid }] = await tx`insert into "FinanceRecurrings" ("UserId", "Name", "AmountCents", "Kind", "AccountId", "CategoryId", "Frequency", "AnchorDay", "NextDate", "IsActive", "CreatedAt", "HoldingId")
        values (${uid}, ${name}, ${i.amountCents}, ${kind}, ${i.accountId}, ${category}, ${freq}, ${next.getUTCDate()}, ${ts(next)}, ${i.isActive ?? true}, ${ts(new Date())}, ${holding})
        returning "Id"`;
    }
    if (i.shares !== null) {
      await tx`delete from "FinanceRecurringShares" where "RecurringId" = ${rid}`;
      for (const s of shares) await tx`insert into "FinanceRecurringShares" ("UserId", "RecurringId", "Name", "AmountCents") values (${uid}, ${rid}, ${s.name}, ${s.amountCents})`;
    }
  });
  await materializeRecurring(uid, today());
  return (await recurringDtos(uid, await sql<Rec[]>`${recSelect} where r."Id" = ${rid}`))[0];
}

export async function deleteRecurring(uid: number, id: number) {
  return (await sql`delete from "FinanceRecurrings" where "UserId" = ${uid} and "Id" = ${id} returning 1`).length > 0;
}

/** Registra los recurrentes activos cuya fecha ya llegó (también los atrasados) y avanza su próxima fecha. */
export async function materializeRecurring(uid: number, t: Date): Promise<number> {
  const due = await sql<{ Id: number; Name: string; AmountCents: number; Kind: string; AccountId: number; CategoryId: number | null; HoldingId: number | null;
    Frequency: string; AnchorDay: number; NextDate: Date }[]>`
    select "Id", "Name", "AmountCents", "Kind", "AccountId", "CategoryId", "HoldingId", "Frequency", "AnchorDay", "NextDate"
    from "FinanceRecurrings" where "UserId" = ${uid} and "IsActive" and "NextDate" <= ${ts(t)} order by "Id"`;
  if (due.length === 0) return 0;
  const ids = due.map((r) => r.Id);
  const shares = await sql<{ RecurringId: number; Name: string; AmountCents: number }[]>`
    select "RecurringId", "Name", "AmountCents" from "FinanceRecurringShares" where "RecurringId" = any(${ids}::int[]) order by "Id"`;
  const holdingIds = [...new Set(due.map((r) => r.HoldingId).filter((x): x is number => x !== null))];
  const holdings = new Map((holdingIds.length ? await sql<Holding[]>`select ${holdingCols} from "FinanceHoldings" where "Id" = any(${holdingIds}::int[])` : []).map((h) => [h.Id, withInterest(h)]));
  const touched = new Set<number>();
  try {
    return await sql.begin(async (tx) => {
      let posted = 0;
      const now = ts(new Date());
      for (const r of due) {
        const dates: Date[] = [];
        let next = r.NextDate;
        for (let g = 0; next <= t && g < 400; g++) { dates.push(next); next = nextOccurrence(next, r.Frequency, r.AnchorDay); }
        const already = new Set((await tx<{ Date: Date }[]>`select "Date" from "FinanceTransactions" where "RecurringId" = ${r.Id}
          and "Date" = any(${dates.map((d) => fmtDate(d) + "T00:00:00")}::timestamp[])`).map((x) => x.Date.getTime()));
        for (const d of dates.filter((d) => !already.has(d.getTime()))) {
          if (r.Kind === "investment") {
            const h = r.HoldingId !== null ? holdings.get(r.HoldingId) : undefined;
            if (!h || !(h.UnitPrice > 0)) continue;
            const units = contribute(h, r.AmountCents);
            touched.add(h.Id);
            await tx`insert into "FinanceTransactions" ("UserId", "AccountId", "Date", "AmountCents", "Kind", "Note", "RecurringId", "CreatedAt", "HoldingId", "HoldingUnits")
              values (${uid}, ${r.AccountId}, ${ts(d)}, ${r.AmountCents}, 'transfer', ${r.Name}, ${r.Id}, ${now}, ${h.Id}, ${units})`;
            posted++;
            continue;
          }
          const [{ Id }] = await tx`insert into "FinanceTransactions" ("UserId", "AccountId", "Date", "AmountCents", "Kind", "CategoryId", "Note", "RecurringId", "CreatedAt")
            values (${uid}, ${r.AccountId}, ${ts(d)}, ${r.AmountCents}, ${r.Kind}, ${r.CategoryId}, ${r.Name}, ${r.Id}, ${now}) returning "Id"`;
          for (const s of shares.filter((s) => s.RecurringId === r.Id)) {
            await tx`insert into "FinanceTransactionShares" ("UserId", "TransactionId", "Name", "AmountCents") values (${uid}, ${Id}, ${s.Name}, ${s.AmountCents})`;
          }
          posted++;
        }
        await tx`update "FinanceRecurrings" set "NextDate" = ${ts(next)} where "Id" = ${r.Id}`;
      }
      for (const id of touched) await saveHoldingAmounts(tx as unknown as typeof sql, holdings.get(id)!);
      return posted;
    });
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return 0; // otra petición los registró a la vez
    throw e;
  }
}

// ---------------- gastos compartidos ----------------

type ShareRow = {
  Id: number; TransactionId: number; Name: string; AmountCents: number; TxDate: Date; TxNote: string | null; CategoryName: string | null;
  RecurringId: number | null; AccountId: number; AccountName: string | null; PaidTransactionId: number | null; PaidDate: Date | null;
};
const shareSelect = sql`select s."Id", s."TransactionId", s."Name", s."AmountCents", t."Date" as "TxDate", t."Note" as "TxNote", c."Name" as "CategoryName",
  t."RecurringId", t."AccountId", a."Name" as "AccountName", s."PaidTransactionId", p."Date" as "PaidDate"
  from "FinanceTransactionShares" s join "FinanceTransactions" t on t."Id" = s."TransactionId"
  left join "FinanceAccounts" a on a."Id" = t."AccountId" left join "FinanceCategories" c on c."Id" = t."CategoryId"
  left join "FinanceTransactions" p on p."Id" = s."PaidTransactionId"`;
const shareDto = (x: ShareRow) => ({
  id: x.Id, transactionId: x.TransactionId, name: x.Name, amountCents: x.AmountCents, date: D(x.TxDate),
  concept: x.TxNote ?? x.CategoryName ?? "Gasto compartido", recurringId: x.RecurringId, accountId: x.AccountId, accountName: x.AccountName ?? "",
  paid: x.PaidTransactionId !== null, paidTransactionId: x.PaidTransactionId, paidDate: x.PaidDate ? D(x.PaidDate) : null,
});
const loadShare = async (uid: number, id: number) => (await sql<ShareRow[]>`${shareSelect} where s."UserId" = ${uid} and s."Id" = ${id}`)[0];

export async function listShares(uid: number, all: boolean, transactionId: number | null) {
  const filter = transactionId !== null ? sql`and s."TransactionId" = ${transactionId}` : !all ? sql`and s."PaidTransactionId" is null` : sql``;
  const rows = await sql<ShareRow[]>`${shareSelect} where s."UserId" = ${uid} ${filter}
    order by (s."PaidTransactionId" is not null), t."Date" desc, s."Id" limit 200`;
  return rows.map(shareDto);
}

export async function markSharePaid(uid: number, id: number) {
  const x = await loadShare(uid, id);
  if (!x) return null;
  if (x.PaidTransactionId === null) {
    await ensureCategories(uid);
    const cats = await sql<Category[]>`select "Id", "Name" from "FinanceCategories" where "UserId" = ${uid} and "Kind" = 'income' and not "IsArchived" order by "Id"`;
    const other = cats.find((c) => fold(c.Name).trim() === "otros ingresos");
    await sql.begin(async (tx) => {
      const [{ Id }] = await tx`insert into "FinanceTransactions" ("UserId", "AccountId", "Date", "AmountCents", "Kind", "CategoryId", "Note", "CreatedAt")
        values (${uid}, ${x.AccountId}, ${ts(today())}, ${x.AmountCents}, 'income', ${other?.Id ?? null},
                ${optional(`${x.Name} · ${x.TxNote ?? "gasto compartido"}`, 300)}, ${ts(new Date())}) returning "Id"`;
      await tx`update "FinanceTransactionShares" set "PaidTransactionId" = ${Id} where "Id" = ${id}`;
    });
  }
  return shareDto(await loadShare(uid, id));
}

export async function markShareUnpaid(uid: number, id: number) {
  const x = await loadShare(uid, id);
  if (!x) return null;
  if (x.PaidTransactionId !== null) {
    await sql.begin(async (tx) => {
      await tx`update "FinanceTransactionShares" set "PaidTransactionId" = null where "Id" = ${id}`;
      await tx`delete from "FinanceTransactions" where "Id" = ${x.PaidTransactionId}`;
    });
  }
  return shareDto(await loadShare(uid, id));
}

// ---------------- deudas e inversiones ----------------

type Debt = { Id: number; Name: string; OutstandingCents: number; InterestRatePct: number; MonthlyPaymentCents: number; Notes: string | null; UpdatedAt: Date };
const debtDto = (d: Debt) => ({
  id: d.Id, name: d.Name, outstandingCents: d.OutstandingCents, interestRatePct: d.InterestRatePct, monthlyPaymentCents: d.MonthlyPaymentCents,
  notes: d.Notes, monthsLeft: monthsLeft(d.OutstandingCents, d.InterestRatePct, d.MonthlyPaymentCents), updatedAt: D(d.UpdatedAt),
});
const debtCols = sql`"Id", "Name", "OutstandingCents", "InterestRatePct", "MonthlyPaymentCents", "Notes", "UpdatedAt"`;
export async function listDebts(uid: number) {
  return (await sql<Debt[]>`select ${debtCols} from "FinanceDebts" where "UserId" = ${uid} order by "OutstandingCents" desc, "Id"`).map(debtDto);
}
export type DebtIn = { name: string; outstandingCents: number; interestRatePct: number; monthlyPaymentCents: number; notes: string | null };
export async function saveDebt(uid: number, id: number | null, i: DebtIn) {
  const name = required(i.name, "name", 100);
  cents(i.outstandingCents, "outstandingCents", false, true);
  cents(i.monthlyPaymentCents, "monthlyPaymentCents", false, true);
  if (Number.isNaN(i.interestRatePct) || i.interestRatePct < 0 || i.interestRatePct > 100) throw arg("'interestRatePct' debe estar entre 0 y 100.");
  if (id !== null && !(await sql`select 1 from "FinanceDebts" where "UserId" = ${uid} and "Id" = ${id}`).length) throw notFoundErr();
  const v = { name, out: i.outstandingCents, rate: i.interestRatePct, pay: i.monthlyPaymentCents, notes: optional(i.notes, 1000), now: ts(new Date()) };
  const [d] = id !== null
    ? await sql<Debt[]>`update "FinanceDebts" set "Name" = ${v.name}, "OutstandingCents" = ${v.out}, "InterestRatePct" = ${v.rate}, "MonthlyPaymentCents" = ${v.pay},
        "Notes" = ${v.notes}, "UpdatedAt" = ${v.now} where "Id" = ${id} returning ${debtCols}`
    : await sql<Debt[]>`insert into "FinanceDebts" ("UserId", "Name", "OutstandingCents", "InterestRatePct", "MonthlyPaymentCents", "Notes", "UpdatedAt")
        values (${uid}, ${v.name}, ${v.out}, ${v.rate}, ${v.pay}, ${v.notes}, ${v.now}) returning ${debtCols}`;
  return debtDto(d);
}
export async function deleteDebt(uid: number, id: number) {
  return (await sql`delete from "FinanceDebts" where "UserId" = ${uid} and "Id" = ${id} returning 1`).length > 0;
}

const holdingValue = (h: Holding) => round(h.Quantity * h.UnitPrice * 100);
const holdingDto = (h: Holding) => {
  const value = holdingValue(h);
  return {
    id: h.Id, name: h.Name, kind: h.Kind, symbol: h.Symbol, quantity: h.Quantity, costBasisCents: h.CostBasisCents, unitPrice: h.UnitPrice,
    valueCents: value, gainCents: value - h.CostBasisCents, priceUpdatedAt: D(h.PriceUpdatedAt),
    annualRatePct: h.AnnualRatePct,
    monthlyInterestCents: h.Kind === "savings" ? round(value * (Math.pow(1 + (h.AnnualRatePct ?? 0) / 100, 1 / 12) - 1)) : null,
  };
};
const allHoldings = async (uid: number) =>
  (await sql<Holding[]>`select ${holdingCols} from "FinanceHoldings" where "UserId" = ${uid} order by "Id"`).map(withInterest);
export async function listHoldings(uid: number) {
  return (await allHoldings(uid)).map(holdingDto).map((h, i) => ({ h, i })).sort((a, b) => b.h.valueCents - a.h.valueCents || a.i - b.i).map((x) => x.h);
}
export type HoldingIn = { name: string; kind: string; symbol: string | null; quantity: number; costBasisCents: number; unitPrice: number;
  /** Solo en cuentas remuneradas (kind = savings), donde quantity es el saldo en euros. */
  annualRatePct: number | null };
export async function saveHolding(uid: number, id: number | null, i: HoldingIn) {
  const name = required(i.name, "name", 100);
  const kind = oneOf(i.kind, HoldingKinds, "kind");
  if (i.quantity < 0 || i.quantity > 1_000_000_000_000) throw arg("'quantity' no es válida.");
  if (i.unitPrice < 0 || i.unitPrice > 1_000_000_000) throw arg("'unitPrice' no es válido.");
  cents(i.costBasisCents, "costBasisCents", false, true);
  let h: Holding | undefined;
  if (id !== null) {
    [h] = await sql<Holding[]>`select ${holdingCols} from "FinanceHoldings" where "UserId" = ${uid} and "Id" = ${id}`;
    if (!h) throw notFoundErr();
  }
  const rate = kind === "savings" ? i.annualRatePct : null;
  if (kind === "savings") {
    if (rate === null || !(rate >= 0 && rate <= 50)) throw arg("La TAE debe estar entre 0 y 50 %.");
    // Si no cambian ni el saldo ni la TAE (p. ej. solo el nombre), los intereses siguen contando desde donde estaban.
    const now = h && withInterest(h);
    if (h && now && h.Kind === "savings" && h.AnnualRatePct === rate && holdingValue(now) === round(i.quantity * 100)) {
      i = { ...i, quantity: h.Quantity, unitPrice: h.UnitPrice };
    } else {
      i = { ...i, unitPrice: 1 };
      h = h && { ...h, UnitPrice: -1 };
    }
  }
  const priceChanged = !h || h.UnitPrice !== i.unitPrice;
  const priceDate = ts(kind === "savings" ? today() : new Date());
  const symbol = optional(i.symbol, 20)?.toUpperCase() ?? null;
  const [saved] = h
    ? await sql<Holding[]>`update "FinanceHoldings" set "Name" = ${name}, "Kind" = ${kind}, "Symbol" = ${symbol}, "Quantity" = ${i.quantity},
        "CostBasisCents" = ${i.costBasisCents}, "UnitPrice" = ${i.unitPrice}, "AnnualRatePct" = ${rate} ${priceChanged ? sql`, "PriceUpdatedAt" = ${priceDate}` : sql``}
        where "Id" = ${h.Id} returning ${holdingCols}`
    : await sql<Holding[]>`insert into "FinanceHoldings" ("UserId", "Name", "Kind", "Symbol", "Quantity", "CostBasisCents", "UnitPrice", "PriceUpdatedAt", "AnnualRatePct")
        values (${uid}, ${name}, ${kind}, ${symbol}, ${i.quantity}, ${i.costBasisCents}, ${i.unitPrice}, ${priceDate}, ${rate}) returning ${holdingCols}`;
  return holdingDto(withInterest(saved));
}
export async function deleteHolding(uid: number, id: number) {
  return (await sql`delete from "FinanceHoldings" where "UserId" = ${uid} and "Id" = ${id} returning 1`).length > 0;
}

// ---------------- resumen y patrimonio ----------------

function monthlyAverages(fl: Flow[], t: Date) {
  const thisMonth = monthStart(t);
  let real = fl.filter((f) => f.Kind !== "transfer");
  if (real.length === 0) return { income: 0, expense: 0, months: 0 };
  const first = monthStart(real.reduce((m, f) => (f.Date < m ? f.Date : m), real[0].Date));
  const months = Math.min(3, monthsBetween(thisMonth, first));
  let divisor: number;
  if (months >= 1) {
    const from = addMonths(thisMonth, -months);
    divisor = months;
    real = real.filter((f) => f.Date >= from && f.Date < thisMonth);
  } else {
    divisor = 1;
    real = real.filter((f) => f.Date >= thisMonth && f.Date <= t);
  }
  const sum = (k: string) => real.filter((f) => f.Kind === k).reduce((s, f) => s + f.AmountCents, 0);
  return { income: round(sum("income") / divisor), expense: round(sum("expense") / divisor), months: Math.max(months, 0) };
}

function periodAverages(fl: Flow[], t: Date, days: Date[]) {
  if (days.length === 0) return monthlyAverages(fl, t);
  const real = fl.filter((f) => f.Kind !== "transfer");
  if (real.length === 0) return { income: 0, expense: 0, months: 0 };
  const first = real.reduce((m, f) => (f.Date < m ? f.Date : m), real[0].Date);
  const current = days[days.length - 1];
  let periods = 0, from = current;
  for (let i = days.length - 2; i >= 0 && periods < 3; i--) {
    if (days[i + 1] <= first) break;
    from = days[i];
    periods++;
  }
  const window = periods > 0 ? real.filter((f) => f.Date >= from && f.Date < current) : real.filter((f) => f.Date >= current && f.Date <= t);
  const divisor = periods > 0 ? periods : 1;
  const sum = (k: string) => window.filter((f) => f.Kind === k).reduce((s, f) => s + f.AmountCents, 0);
  return { income: round(sum("income") / divisor), expense: round(sum("expense") / divisor), months: periods };
}

const sumMap = (m: Map<number, number>) => [...m.values()].reduce((a, b) => a + b, 0);

export async function overview(uid: number) {
  const t = today();
  const posted = await materializeRecurring(uid, t);
  await ensureCategories(uid);
  const accounts = await allAccounts(uid);
  const fl = await flows(uid);
  const bal = balances(accounts, fl);
  const holdings = await allHoldings(uid);
  const debts = await sql<Debt[]>`select ${debtCols} from "FinanceDebts" where "UserId" = ${uid}`;

  const accountsTotal = accounts.reduce((s, a) => s + bal.get(a.Id)!, 0);
  const liquid = accounts.filter((a) => !a.IsArchived && LiquidTypes.includes(a.Type)).reduce((s, a) => s + bal.get(a.Id)!, 0);
  const investments = holdings.reduce((s, h) => s + holdingValue(h), 0);
  const debtTotal = debts.reduce((s, d) => s + d.OutstandingCents, 0);
  const negativeAccounts = accounts.filter((a) => bal.get(a.Id)! < 0).reduce((s, a) => s - bal.get(a.Id)!, 0);
  const assets = accountsTotal + negativeAccounts + investments;
  const liabilities = debtTotal + negativeAccounts;

  const ms = monthStart(t);
  const days = await paydays(uid, t, undefined);
  const periodStart = days.length > 0 ? days[days.length - 1] : ms;
  const monthFlows = fl.filter((f) => f.Date >= periodStart && f.Date <= t);
  const avg = periodAverages(fl, t, days);

  const history = [];
  for (let i = 11; i >= 0; i--) {
    const m = addMonths(ms, -i);
    const end = i === 0 ? t : addDays(addMonths(m, 1), -1);
    history.push({ month: D(m).slice(0, 7), netWorthCents: sumMap(balances(accounts, fl, end)) + investments - debtTotal });
  }

  const categories = new Map((await sql<Category[]>`select ${catCols} from "FinanceCategories" where "UserId" = ${uid}`).map((c) => [c.Id, c]));
  const monthExpenses = await sql<{ CategoryId: number | null; Sum: number }[]>`
    select "CategoryId", sum("AmountCents")::bigint as "Sum" from "FinanceTransactions"
    where "UserId" = ${uid} and "Kind" = 'expense' and "Date" >= ${ts(periodStart)} and "Date" <= ${ts(t)} group by "CategoryId"`;
  const byCategory = monthExpenses.map((x) => {
    const c = x.CategoryId !== null ? categories.get(x.CategoryId) : undefined;
    return c ? { categoryId: c.Id, name: c.Name, color: c.Color, emoji: c.Emoji, amountCents: x.Sum }
      : { categoryId: null, name: "Sin categoría", color: "#64748b", emoji: null, amountCents: x.Sum };
  }).map((x, i) => ({ x, i })).sort((a, b) => b.x.amountCents - a.x.amountCents || a.i - b.i).map((v) => v.x);

  const recurrings = await sql<Rec[]>`${recSelect} where r."UserId" = ${uid} and r."IsActive" order by r."Id"`;
  const upcoming: { recurringId: number; name: string; date: string; amountCents: number; kind: string; categoryEmoji: string | null }[] = [];
  const horizon = addDays(t, 30);
  for (const r of recurrings) {
    let d = r.NextDate;
    for (let g = 0; d <= horizon && g < 10; g++) {
      if (d > t) upcoming.push({ recurringId: r.Id, name: r.Name, date: D(d), amountCents: r.AmountCents, kind: r.Kind, categoryEmoji: r.Kind === "investment" ? "📈" : r.CategoryEmoji });
      d = nextOccurrence(d, r.Frequency, r.AnchorDay);
    }
  }
  const sortedUpcoming = upcoming.map((u, i) => ({ u, i })).sort((a, b) => (a.u.date < b.u.date ? -1 : a.u.date > b.u.date ? 1 : a.i - b.i)).slice(0, 8).map((x) => x.u);

  const pending = await sql<{ AmountCents: number }[]>`select "AmountCents" from "FinanceTransactionShares" where "UserId" = ${uid} and "PaidTransactionId" is null`;
  const atPeriodStart = sumMap(balances(accounts, fl, addDays(periodStart, -1))) + investments - debtTotal;
  const sumKind = (k: string) => monthFlows.filter((f) => f.Kind === k).reduce((s, f) => s + f.AmountCents, 0);
  return {
    hasData: accounts.length > 0 || holdings.length > 0 || debts.length > 0,
    netWorthCents: assets - liabilities, assetsCents: assets, liabilitiesCents: liabilities,
    liquidCents: liquid, accountsCents: accountsTotal, investmentsCents: investments, debtsCents: debtTotal,
    month: D(ms).slice(0, 7), monthIncomeCents: sumKind("income"), monthExpenseCents: sumKind("expense"),
    avgMonthlyIncomeCents: avg.income, avgMonthlyExpenseCents: avg.expense, monthsOfData: avg.months,
    accounts: accounts.map((a) => accountDto(a, bal.get(a.Id)!)),
    budgets: await listBudgets(uid, null),
    upcoming: sortedUpcoming, history, monthByCategory: byCategory, recurringPosted: posted,
    pendingSharesCents: pending.reduce((s, x) => s + x.AmountCents, 0), pendingSharesCount: pending.length,
    periodStart: D(periodStart), periodFromPayday: days.length > 0, netWorthAtPeriodStartCents: atPeriodStart,
  };
}

// ---------------- ¿me lo puedo permitir? ----------------

export type AffordIn = { priceCents: number; mode: string; months: number | null; interestRatePct: number | null; bufferMonths: number | null; accountId: number | null };
export async function afford(uid: number, i: AffordIn) {
  cents(i.priceCents, "priceCents");
  const mode = oneOf(i.mode, ["cash", "financed"], "mode");
  const bufferMonths = Math.min(Math.max(i.bufferMonths ?? 3, 0), 24);
  const t = today();
  await materializeRecurring(uid, t);
  const accounts = await sql<Account[]>`select ${accountCols} from "FinanceAccounts" where "UserId" = ${uid} and not "IsArchived" order by "Id"`;
  const fl = await flows(uid);
  const bal = balances(accounts, fl);
  const liquid = accounts.filter((a) => LiquidTypes.includes(a.Type)).reduce((s, a) => s + bal.get(a.Id)!, 0);
  const avg = periodAverages(fl, t, await paydays(uid, t, undefined));
  const debts = await sql<Debt[]>`select "MonthlyPaymentCents" from "FinanceDebts" where "UserId" = ${uid}`;
  let payFrom: Account | null = null;
  if (i.accountId !== null) {
    payFrom = accounts.find((a) => a.Id === i.accountId) ?? null;
    if (!payFrom) throw arg("La cuenta no existe.");
  }
  const accountAfter = payFrom ? bal.get(payFrom.Id)! - (mode === "cash" ? i.priceCents : 0) : null;
  const debtPayments = debts.reduce((s, d) => s + d.MonthlyPaymentCents, 0);
  const free = avg.income - avg.expense;
  const buffer = bufferMonths * avg.expense;
  const reasons: string[] = [];
  if (avg.months === 0) reasons.push("Aún hay menos de un mes completo de movimientos: el cálculo de ingresos y gastos es provisional.");

  let verdict: string, headline: string, liquidAfter: number;
  let payment: number | null = null, totalInterest: number | null = null, monthsToSave: number | null = null, debtRatio: number | null = null;
  const mes = (m: number) => (m === 1 ? "mes" : "meses");

  if (mode === "cash" && payFrom && accountAfter! < 0) {
    liquidAfter = liquid - i.priceCents;
    verdict = "no";
    headline = `No te llega en ${payFrom.Name}`;
    reasons.push(`En ${payFrom.Name} tienes ${eur(bal.get(payFrom.Id)!)}: te faltan ${eur(-accountAfter!)}.`);
    reasons.push(liquidAfter >= 0
      ? `Con el resto de tus cuentas sí llegarías: pasa ${eur(-accountAfter!)} a ${payFrom.Name} antes de pagar.`
      : `Ni juntando todas tus cuentas llegas: te faltan ${eur(-liquidAfter)}.`);
    const spareAll = Math.max(0, liquid - buffer);
    if (free > 0 && i.priceCents > spareAll) monthsToSave = Math.ceil((i.priceCents - spareAll) / free);
  } else if (mode === "cash") {
    liquidAfter = liquid - i.priceCents;
    const spare = Math.max(0, liquid - buffer);
    if (free > 0 && i.priceCents > spare) monthsToSave = Math.ceil((i.priceCents - spare) / free);
    if (liquidAfter >= buffer && liquid > 0) {
      verdict = "yes";
      headline = "Sí, te lo puedes permitir";
      reasons.push(`Después de pagarlo te quedarían ${eur(liquidAfter)} disponibles.`);
      if (buffer > 0) reasons.push(`Sigues teniendo tu colchón de ${bufferMonths} meses de gastos (${eur(buffer)}).`);
    } else if (liquidAfter >= 0) {
      verdict = "tight";
      headline = "Puedes, pero vas justo";
      const left = avg.expense > 0 ? liquidAfter / avg.expense : 0;
      reasons.push(`Te quedarían ${eur(liquidAfter)}: unos ${one(left)} meses de gastos, por debajo de los ${bufferMonths} de colchón.`);
      if (monthsToSave !== null) reasons.push(`Si ahorras lo de siempre, en ${monthsToSave} ${mes(monthsToSave)} podrías comprarlo sin tocar el colchón.`);
    } else {
      verdict = "no";
      headline = "Ahora mismo no te llega";
      reasons.push(`Te faltan ${eur(-liquidAfter)} de dinero disponible.`);
      if (monthsToSave !== null) reasons.push(`Ahorrando ${eur(free)} al mes, lo tendrías en ${monthsToSave} ${mes(monthsToSave)} sin tocar el colchón.`);
      else if (free <= 0) reasons.push("Ahora mismo gastas lo mismo o más de lo que ingresas, así que no estás ahorrando.");
    }
  } else {
    const months = Math.min(Math.max(i.months ?? 12, 1), 480);
    const rate = Math.min(Math.max(i.interestRatePct ?? 0, 0), 100);
    payment = loanPayment(i.priceCents, rate, months);
    totalInterest = payment * months - i.priceCents;
    liquidAfter = liquid;
    debtRatio = avg.income > 0 ? round((debtPayments + payment) * 100 / avg.income, 1) : null;
    const freeAfter = free - payment;
    if (free > 0 && payment <= free / 2 && (debtRatio === null || debtRatio <= 35)) {
      verdict = "yes";
      headline = "Sí, la cuota encaja";
      reasons.push(`Pagarías ${eur(payment)} al mes y te seguirían sobrando ${eur(freeAfter)}.`);
    } else if (free > 0 && payment <= free && (debtRatio === null || debtRatio <= 45)) {
      verdict = "tight";
      headline = "Puedes, pero te deja muy justo";
      reasons.push(`La cuota de ${eur(payment)} se come gran parte de lo que ahorras (${eur(free)} al mes).`);
    } else {
      verdict = "no";
      headline = "La cuota no te cabe";
      reasons.push(free > 0 && payment <= free
        ? "Aunque la cuota cabe en tu ahorro mensual, tendrías demasiada parte de tus ingresos comprometida en deudas."
        : free > 0 ? `La cuota de ${eur(payment)} es mayor que lo que ahorras al mes (${eur(free)}).`
        : "Ahora mismo no te sobra dinero a final de mes para pagar una cuota.");
    }
    if (debtRatio !== null) reasons.push(`Tus deudas se llevarían el ${one(debtRatio)} % de tus ingresos (lo recomendable es no pasar del 35 %).`);
    if (totalInterest > 0) reasons.push(`En intereses pagarías ${eur(totalInterest)} en total.`);
  }

  if (payFrom && accountAfter! >= 0) {
    if (mode === "cash") reasons.unshift(`Saldría de ${payFrom.Name}: en esa cuenta te quedarían ${eur(accountAfter!)}.`);
    else if (payment !== null) {
      const b = bal.get(payFrom.Id)!;
      reasons.push(b >= payment ? `Las cuotas saldrían de ${payFrom.Name}, que hoy tiene ${eur(b)}.`
        : `Ojo: ${payFrom.Name} tiene ${eur(b)}, menos que una cuota; tendrás que pasarle dinero cada mes.`);
    }
  }
  return {
    verdict, headline, reasons, liquidCents: liquid, liquidAfterCents: liquidAfter, bufferCents: buffer,
    avgMonthlyIncomeCents: avg.income, avgMonthlyExpenseCents: avg.expense, monthlyFreeCents: free,
    monthlyPaymentCents: payment, totalInterestCents: totalInterest, monthsToSave, debtRatioPct: debtRatio, monthsOfData: avg.months,
    accountName: payFrom?.Name ?? null, accountAfterCents: accountAfter,
  };
}

// ---------------- atajo del móvil ----------------

export function parseAmountText(text: string | null | undefined): number | null {
  if (!text || !text.trim()) return null;
  const t = [...text].filter((c) => /[0-9]/.test(c) || c === "," || c === ".").join("");
  if (!t || !/[0-9]/.test(t)) return null;
  const lc = t.lastIndexOf(","), ld = t.lastIndexOf(".");
  let dec: string | null = null;
  if (lc >= 0 && ld >= 0) dec = lc > ld ? "," : ".";
  else if (lc >= 0) dec = t.length - lc - 1 <= 2 ? "," : null;
  else if (ld >= 0) dec = t.length - ld - 1 <= 2 && t.split(".").length - 1 === 1 ? "." : null;
  let whole = t, frac = "";
  if (dec) { const i = t.lastIndexOf(dec); whole = t.slice(0, i); frac = t.slice(i + 1); }
  whole = whole.replace(/[^0-9]/g, "");
  if (whole.length > 12) return null;
  return (whole ? Number(whole) : 0) * 100 + (frac ? Number((frac + "0").slice(0, 2)) : 0);
}

export function quickKind(kind: string | null | undefined): string {
  const k = fold(kind ?? "").trim();
  if (!k || k.startsWith("gast") || k === "expense") return "expense";
  if (k.startsWith("ingres") || k === "income") return "income";
  if (k.startsWith("transf")) return "transfer";
  if (k.startsWith("invers") || k.startsWith("invest") || k.startsWith("aportac")) return "investment";
  throw arg(`Tipo «${kind}» desconocido: usa Gasto, Ingreso, Transferencia o Inversión.`);
}

const ARROW = " → ";
const activeAccounts = (uid: number) => sql<Account[]>`select ${accountCols} from "FinanceAccounts" where "UserId" = ${uid} and not "IsArchived" order by "SortOrder", "Id"`;

function byName<T>(items: T[], name: (x: T) => string, wanted: string | null | undefined): T | null {
  if (!wanted || !wanted.trim()) return null;
  const w = fold(wanted).trim();
  return items.find((x) => fold(name(x)) === w) ?? items.find((x) => fold(name(x)).includes(w) || w.includes(fold(name(x)))) ?? null;
}

export async function quickOptions(uid: number, kind: string | null, account: string | null): Promise<string[]> {
  const k = quickKind(kind);
  if (k === "expense" || k === "income") {
    await ensureCategories(uid);
    return (await sql<{ Name: string }[]>`select "Name" from "FinanceCategories" where "UserId" = ${uid} and "Kind" = ${k} and not "IsArchived" order by "Name"`).map((c) => c.Name);
  }
  const accounts = await activeAccounts(uid);
  const origin = byName(accounts, (a) => a.Name, account);
  if (account && account.trim() && !origin) throw arg(`No hay ninguna cuenta llamada «${account.trim()}».`);
  if (k === "transfer") {
    return origin ? accounts.filter((b) => b.Id !== origin.Id).map((b) => b.Name)
      : accounts.flatMap((a) => accounts.filter((b) => b.Id !== a.Id).map((b) => a.Name + ARROW + b.Name));
  }
  const holdings = await sql<{ Name: string }[]>`select "Name" from "FinanceHoldings" where "UserId" = ${uid} order by "Name"`;
  return origin ? holdings.map((h) => h.Name) : accounts.flatMap((a) => holdings.map((h) => a.Name + ARROW + h.Name));
}

export async function quickAccounts(uid: number): Promise<string[]> {
  const accounts = await activeAccounts(uid);
  const [last] = await sql`select "AccountId" from "FinanceTransactions" where "UserId" = ${uid} and "HoldingUnits" is null order by "Date" desc, "Id" desc limit 1`;
  const lastId = last?.AccountId ?? null;
  return accounts.map((a, i) => ({ a, i })).sort((x, y) => (x.a.Id === lastId ? 0 : 1) - (y.a.Id === lastId ? 0 : 1) || x.i - y.i).map((x) => x.a.Name);
}

const CardWords = new Set(["tarjeta", "card", "visa", "mastercard", "debito", "credito", "debit", "credit", "cuenta", "pay"]);
function accountForCard(accounts: Account[], card: string | null): Account | null {
  if (!card || !card.trim()) return null;
  const words = (s: string) => new Set(fold(s).split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !CardWords.has(t)));
  const cardWords = words(card);
  const exact = accounts.filter((a) => fold(a.Name).trim() === fold(card).trim());
  if (exact.length === 1) return exact[0];
  const hits = accounts.filter((a) => [...words(a.Name)].some((w) => cardWords.has(w)));
  return hits.length === 1 ? hits[0] : null;
}

export type QuickIn = { amount: string | null; category: string | null; account: string | null; note: string | null; merchant: string | null; date: string | null;
  kind: string | null; target: string | null; to: string | null; card: string | null };
export async function quickExpense(uid: number, q: QuickIn): Promise<string> {
  const kind = quickKind(q.kind);
  const amount = parseAmountText(q.amount);
  if (amount === null) throw arg("Falta el importe (por ejemplo 12,50).");
  if (amount <= 0) throw arg("El importe tiene que ser mayor que 0.");
  const accounts = await activeAccounts(uid);
  if (accounts.length === 0) throw arg("Crea primero una cuenta en Finanzas → Patrimonio.");
  const note = optional(q.note, 300) ?? optional(q.merchant, 300);
  const date = !q.date || !q.date.trim() ? today() : parseDate(q.date, "date");
  const e = euros(amount);
  let from = q.account, to = q.to;
  if (q.target && q.target.includes("→")) {
    const i = q.target.indexOf("→");
    from = q.target.slice(0, i).trim();
    to = q.target.slice(i + 1).trim();
  } else if ((kind === "transfer" || kind === "investment") && q.target && q.target.trim()) to ??= q.target;
  const named = byName(accounts, (a) => a.Name, from);
  if (from && from.trim() && !named) throw arg(`No hay ninguna cuenta llamada «${from.trim()}».`);
  const defaultAccount = async (txKind: string) => {
    const [last] = await sql`select "AccountId" from "FinanceTransactions" where "UserId" = ${uid} and "Kind" = ${txKind} and "HoldingUnits" is null
                             order by "Date" desc, "Id" desc limit 1`;
    return accounts.find((a) => a.Id === last?.AccountId) ?? accounts[0];
  };
  const base = { date: D(date), amountCents: amount, note, shares: null, holdingId: null, categoryId: null, transferAccountId: null };

  if (kind === "transfer") {
    const source = named ?? await defaultAccount("expense");
    const dest = byName(accounts, (a) => a.Name, to);
    if (!dest) throw arg(!to || !to.trim() ? "Elige la cuenta de destino (Origen → Destino)." : `No hay ninguna cuenta llamada «${to.trim()}».`);
    if (dest.Id === source.Id) throw arg("El origen y el destino son la misma cuenta.");
    await createTransaction(uid, { ...base, accountId: source.Id, kind: "transfer", transferAccountId: dest.Id });
    return `Transferencia: ${e} de ${source.Name} a ${dest.Name}`;
  }
  if (kind === "investment") {
    const source = named ?? await defaultAccount("expense");
    const holdings = await sql<Holding[]>`select "Id", "Name" from "FinanceHoldings" where "UserId" = ${uid} order by "Id"`;
    const h = byName(holdings, (x) => x.Name, to);
    if (!h) throw arg(!to || !to.trim() ? "Elige la inversión (Cuenta → Inversión)." : `No hay ninguna inversión llamada «${to.trim()}».`);
    await createTransaction(uid, { ...base, accountId: source.Id, kind: "investment", holdingId: h.Id });
    return `Aportación: ${e} de ${source.Name} a ${h.Name}`;
  }
  const byCard = named ? null : accountForCard(accounts, q.card);
  const account = named ?? byCard ?? await defaultAccount(kind);
  const cardHint = !named && !byCard && q.card && q.card.trim() ? ` · tarjeta «${q.card.trim()}» sin cuenta: pon su nombre a la cuenta` : "";
  await ensureCategories(uid);
  const cats = await sql<Category[]>`select "Id", "Name" from "FinanceCategories" where "UserId" = ${uid} and "Kind" = ${kind} order by "Id"`;
  const category = byName(cats, (c) => c.Name, q.category ?? (q.target && !q.target.includes("→") ? q.target : null));
  await createTransaction(uid, { ...base, accountId: account.Id, kind, categoryId: category?.Id ?? null });
  const label = kind === "income" ? "Ingreso" : "Apuntado";
  return `${label}: ${e} en ${category?.Name ?? "sin categoría"} · ${account.Name}` + (note === null ? "" : ` (${note})`) + cardHint;
}

export async function quickSetLastCategory(uid: number, categoryName: string | null): Promise<string> {
  if (!categoryName || !categoryName.trim()) throw arg("Falta la categoría.");
  const since = new Date(Date.now() - 30 * 60_000);
  const [t] = await sql<{ Id: number; Kind: string; AmountCents: number; Note: string | null }[]>`
    select "Id", "Kind", "AmountCents", "Note" from "FinanceTransactions"
    where "UserId" = ${uid} and "Kind" in ('expense', 'income') and "CreatedAt" >= ${ts(since)} order by "Id" desc limit 1`;
  if (!t) throw arg("No hay ningún movimiento apuntado en la última media hora.");
  const cats = await sql<Category[]>`select "Id", "Name" from "FinanceCategories" where "UserId" = ${uid} and "Kind" = ${t.Kind} and not "IsArchived" order by "Id"`;
  const cat = byName(cats, (c) => c.Name, categoryName);
  if (!cat) throw arg(`No hay ninguna categoría llamada «${categoryName.trim()}».`);
  await sql`update "FinanceTransactions" set "CategoryId" = ${cat.Id} where "Id" = ${t.Id}`;
  return `Listo: ${euros(t.AmountCents)}` + (t.Note === null ? "" : ` (${t.Note})`) + ` en ${cat.Name}`;
}

