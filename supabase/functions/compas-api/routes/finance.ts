import { type Context, Hono } from "hono";
import { B, type Body, ValidationError, json, noContent, notFound, query, queryInt, readBody, text } from "../lib/http.ts";
import type { Env } from "../lib/auth.ts";
import * as f from "../lib/finance.ts";

/** Errores de datos → 400 con el mensaje; "no encontrado" → 404. */
async function run(fn: () => Promise<unknown>, empty = false): Promise<Response> {
  try {
    const r = await fn();
    if (empty) return r ? noContent() : notFound();
    return r === null || r === undefined ? notFound() : json(r);
  } catch (e) {
    if (e instanceof f.ArgError) return text(e.message, 400);
    throw e;
  }
}
const uid = (c: Context<Env>) => c.get("uid");
const long0 = (b: Body, k: string) => B.int(b, k) ?? 0;
const num0 = (b: Body, k: string) => B.num(b, k) ?? 0;

function shares(b: Body): f.ShareIn[] | null {
  const list = b.list("shares");
  if (list === null) return null;
  return list.map((x, i) => {
    const s = B.wrap(x);
    if (s.raw("name") === null || s.raw("name") === undefined) throw new ValidationError({ [`Shares[${i}].Name`]: ["The Name field is required."] });
    return { name: B.str(s, "name")!, amountCents: long0(s, "amountCents") };
  });
}
const accountIn = (b: Body): f.AccountIn => {
  B.need(b, "name", "type");
  return { name: B.str(b, "name")!, type: B.str(b, "type")!, initialBalanceCents: long0(b, "initialBalanceCents"), color: B.str(b, "color"),
    isArchived: B.bool(b, "isArchived"), sortOrder: B.int(b, "sortOrder") };
};
const categoryIn = (b: Body): f.CategoryIn => {
  B.need(b, "name", "kind");
  return { name: B.str(b, "name")!, kind: B.str(b, "kind")!, color: B.str(b, "color"), emoji: B.str(b, "emoji"), isArchived: B.bool(b, "isArchived") };
};
const txIn = (b: Body): f.TxIn => {
  B.need(b, "date", "kind");
  return { accountId: long0(b, "accountId"), date: B.str(b, "date"), amountCents: long0(b, "amountCents"), kind: B.str(b, "kind")!,
    categoryId: B.int(b, "categoryId"), transferAccountId: B.int(b, "transferAccountId"), note: B.str(b, "note"), shares: shares(b), holdingId: B.int(b, "holdingId") };
};
const recIn = (b: Body): f.RecIn => {
  B.need(b, "name", "kind", "frequency", "nextDate");
  return { name: B.str(b, "name")!, amountCents: long0(b, "amountCents"), kind: B.str(b, "kind")!, accountId: long0(b, "accountId"),
    categoryId: B.int(b, "categoryId"), frequency: B.str(b, "frequency")!, nextDate: B.str(b, "nextDate")!, isActive: B.bool(b, "isActive"),
    shares: shares(b), holdingId: B.int(b, "holdingId") };
};
const debtIn = (b: Body): f.DebtIn => {
  B.need(b, "name");
  return { name: B.str(b, "name")!, outstandingCents: long0(b, "outstandingCents"), interestRatePct: num0(b, "interestRatePct"),
    monthlyPaymentCents: long0(b, "monthlyPaymentCents"), notes: B.str(b, "notes") };
};
const holdingIn = (b: Body): f.HoldingIn => {
  B.need(b, "name", "kind");
  return { name: B.str(b, "name")!, kind: B.str(b, "kind")!, symbol: B.str(b, "symbol"), quantity: num0(b, "quantity"),
    costBasisCents: long0(b, "costBasisCents"), unitPrice: num0(b, "unitPrice"), annualRatePct: B.num(b, "annualRatePct") };
};
function idOf(c: Context) {
  const v = c.req.param("id") ?? "";
  return /^-?\d+$/.test(v) ? Number(v) : null;
}
/** CRUD de un recurso: GET lista, POST crea, PUT/:id cambia, DELETE/:id borra. */
function crud(app: Hono<Env>, path: string, list: (u: number) => Promise<unknown>, read: (b: Body) => any,
  save: (u: number, id: number | null, i: any) => Promise<unknown>, del: (u: number, id: number) => Promise<boolean>) {
  app.get(path, async (c) => json(await list(uid(c))));
  app.post(path, async (c) => { const i = read(await readBody(c)); return run(() => save(uid(c), null, i)); });
  app.put(`${path}/:id`, async (c) => { const id = idOf(c); if (id === null) return notFound(); const i = read(await readBody(c)); return run(() => save(uid(c), id, i)); });
  app.delete(`${path}/:id`, async (c) => { const id = idOf(c); if (id === null) return notFound(); return run(() => del(uid(c), id), true); });
}
function queryBool(c: Context, name: string): boolean {
  const v = query(c, name);
  if (v === undefined || v === "") return false;
  if (/^true$/i.test(v.trim())) return true;
  if (/^false$/i.test(v.trim())) return false;
  throw new ValidationError({ [name]: [`The value '${v}' is not valid.`] });
}

export const finance = new Hono<Env>()
  .get("/overview", async (c) => json(await f.overview(uid(c))))
  .post("/afford", async (c) => {
    const b = await readBody(c);
    B.need(b, "mode");
    return run(() => f.afford(uid(c), { priceCents: long0(b, "priceCents"), mode: B.str(b, "mode")!, months: B.int(b, "months"),
      interestRatePct: B.num(b, "interestRatePct"), bufferMonths: B.int(b, "bufferMonths"), accountId: B.int(b, "accountId") }));
  })
  .get("/transactions", (c) => run(() => f.listTransactions(uid(c), {
    from: query(c, "from"), to: query(c, "to"), accountId: queryInt(c, "accountId"), categoryId: queryInt(c, "categoryId"),
    kind: query(c, "kind"), q: query(c, "q"), limit: queryInt(c, "limit") ?? 500,
  })))
  .post("/transactions/import", async (c) => {
    const b = await readBody(c);
    const rows = b.list("rows");
    if (rows === null) throw new ValidationError({ Rows: ["The Rows field is required."] });
    const parsed = rows.map((x, i) => {
      const r = B.wrap(x);
      if (r.raw("date") === null || r.raw("date") === undefined) throw new ValidationError({ [`Rows[${i}].Date`]: ["The Date field is required."] });
      return { date: B.str(r, "date"), amountCents: long0(r, "amountCents"), note: B.str(r, "note"), categoryId: B.int(r, "categoryId") };
    });
    return run(() => f.importRows(uid(c), long0(b, "accountId"), parsed));
  })
  .get("/budgets", (c) => run(() => f.listBudgets(uid(c), query(c, "month") ?? null)))
  .put("/budgets", async (c) => {
    const b = await readBody(c);
    return run(() => f.upsertBudget(uid(c), long0(b, "categoryId"), long0(b, "monthlyLimitCents")));
  })
  .post("/budgets/reset", (c) => run(() => f.resetBudgets(uid(c))))
  .delete("/budgets/reset", (c) => run(() => f.undoResetBudgets(uid(c))))
  .delete("/budgets/:id", (c) => { const id = idOf(c); return id === null ? notFound() : run(() => f.deleteBudget(uid(c), id), true); })
  .get("/shares", async (c) => json(await f.listShares(uid(c), queryBool(c, "all"), queryInt(c, "transactionId"))))
  .post("/shares/:id/paid", (c) => { const id = idOf(c); return id === null ? notFound() : run(() => f.markSharePaid(uid(c), id)); })
  .delete("/shares/:id/paid", (c) => { const id = idOf(c); return id === null ? notFound() : run(() => f.markShareUnpaid(uid(c), id)); });

crud(finance, "/accounts", f.listAccounts, accountIn, f.saveAccount, f.deleteAccount);
crud(finance, "/categories", f.listCategories, categoryIn, f.saveCategory, f.deleteCategory);
crud(finance, "/recurrings", f.listRecurrings, recIn, f.saveRecurring, f.deleteRecurring);
crud(finance, "/debts", f.listDebts, debtIn, f.saveDebt, f.deleteDebt);
crud(finance, "/holdings", f.listHoldings, holdingIn, f.saveHolding, f.deleteHolding);
finance.post("/transactions", async (c) => { const i = txIn(await readBody(c)); return run(() => f.createTransaction(uid(c), i)); });
finance.put("/transactions/:id", async (c) => {
  const id = idOf(c);
  if (id === null) return notFound();
  const i = txIn(await readBody(c));
  return run(() => f.updateTransaction(uid(c), id, i));
});
finance.delete("/transactions/:id", (c) => { const id = idOf(c); return id === null ? notFound() : run(() => f.deleteTransaction(uid(c), id), true); });
