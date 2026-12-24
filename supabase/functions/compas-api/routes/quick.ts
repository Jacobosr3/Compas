// Atajos del iPhone: apuntar movimientos sin abrir la app (token cmf_… en "Authorization: Bearer"). Respuestas en texto plano.
import { type Context, Hono } from "hono";
import { bearer, ExpensePrefix, rateLimit, resolveToken } from "../lib/auth.ts";
import { text } from "../lib/http.ts";
import * as f from "../lib/finance.ts";
import * as hb from "../lib/habits.ts";

const UNAUTHORIZED = "Token del atajo no válido. Créalo en Perfil → Atajo de movimientos.";
async function authorize(c: Context): Promise<number | null> {
  return await resolveToken(bearer(c), ExpensePrefix);
}
const unauthorized = () => new Response(UNAUTHORIZED, { status: 401, headers: { "content-type": "text/plain; charset=utf-8", "www-authenticate": "Bearer" } });
const isForm = (c: Context) => /^(application\/x-www-form-urlencoded|multipart\/form-data)/i.test(c.req.header("content-type") ?? "");
class BadJson extends Error {}

/** Campos de la petición: query, y encima formulario o JSON (sin distinguir mayúsculas). */
async function fields(c: Context): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  for (const [k, v] of new URL(c.req.url).searchParams) map.set(k.toLowerCase(), v);
  if (isForm(c)) {
    const form = await c.req.formData();
    for (const [k, v] of form) if (typeof v === "string") map.set(k.toLowerCase(), v);
  } else {
    const body = await c.req.text();
    if (body.length > 0) {
      let doc: unknown;
      try { doc = JSON.parse(body); } catch { throw new BadJson(); }
      if (doc && typeof doc === "object" && !Array.isArray(doc)) {
        for (const [k, v] of Object.entries(doc)) map.set(k.toLowerCase(), v === null ? null : typeof v === "string" ? v : JSON.stringify(v));
      }
    }
  }
  return map;
}

async function options(c: Context, kind: string | null, account: string | null) {
  const u = await authorize(c);
  if (u === null) return unauthorized();
  try {
    const list = await f.quickOptions(u, kind, account);
    if (list.length === 0) {
      const k = f.quickKind(kind);
      return text(k === "investment" ? "Añade primero una inversión en Finanzas → Patrimonio." : k === "transfer"
        ? "Necesitas al menos dos cuentas para transferir." : "No hay categorías.", 400);
    }
    return text(list.join("\n"), 200);
  } catch (e) {
    if (e instanceof f.ArgError) return text(e.message, 400);
    throw e;
  }
}
const q = (c: Context, name: string) => { for (const [k, v] of new URL(c.req.url).searchParams) if (k.toLowerCase() === name) return v; return null; };

export const quick = new Hono()
  .use("*", rateLimit("quick", 20))
  .get("/expense/categories", (c) => options(c, "gasto", null))
  .get("/expense/options", (c) => options(c, q(c, "kind"), q(c, "account")))
  .get("/expense/accounts", async (c) => {
    const u = await authorize(c);
    if (u === null) return unauthorized();
    return text((await f.quickAccounts(u)).join("\n"), 200);
  })
  .post("/expense", async (c) => {
    const u = await authorize(c);
    if (u === null) return unauthorized();
    let m: Map<string, string | null>;
    try { m = await fields(c); } catch (e) { if (e instanceof BadJson) return text("El cuerpo no es un JSON válido.", 400); throw e; }
    const g = (a: string, b: string) => m.get(a) ?? m.get(b) ?? null;
    try {
      const msg = await f.quickExpense(u, {
        amount: g("amount", "importe"), category: g("category", "categoria"), account: g("account", "cuenta"), note: g("note", "concepto"),
        merchant: g("merchant", "comercio"), date: g("date", "fecha"), kind: g("kind", "tipo"), target: g("target", "opcion"),
        to: g("to", "destino"), card: g("card", "tarjeta"),
      });
      return text(msg, 200);
    } catch (e) {
      if (e instanceof f.ArgError) return text(e.message, 400);
      throw e;
    }
  })
  .post("/expense/last", async (c) => {
    const u = await authorize(c);
    if (u === null) return unauthorized();
    let category = q(c, "category") ?? q(c, "categoria");
    try {
      if (category === null && isForm(c)) {
        const form = await c.req.formData();
        const v = form.get("category") ?? form.get("categoria");
        category = typeof v === "string" ? v : null;
      } else if (category === null) {
        const body = await c.req.text();
        if (body.length > 0) {
          let doc: unknown;
          try { doc = JSON.parse(body); } catch { return text("El cuerpo no es un JSON válido.", 400); }
          if (doc && typeof doc === "object" && !Array.isArray(doc)) {
            for (const [k, v] of Object.entries(doc)) if ((k.toLowerCase() === "category" || k.toLowerCase() === "categoria") && typeof v === "string") category = v;
          }
        }
      }
      return text(await f.quickSetLastCategory(u, category), 200);
    } catch (e) {
      if (e instanceof f.ArgError) return text(e.message, 400);
      throw e;
    }
  })
  .get("/habit/list", async (c) => {
    const u = await authorize(c);
    if (u === null) return unauthorized();
    const names = await hb.habitNames(u);
    return names.length === 0 ? text("Todavía no tienes hábitos. Créalos en Fitness → Hábitos.", 400) : text(names.join("\n"), 200);
  })
  .post("/habit", async (c) => {
    const u = await authorize(c);
    if (u === null) return unauthorized();
    let m: Map<string, string | null>;
    try { m = await fields(c); } catch (e) { if (e instanceof BadJson) return text("El cuerpo no es un JSON válido.", 400); throw e; }
    const name = m.get("habit") ?? m.get("habito") ?? m.get("hábito") ?? null;
    const raw = m.get("amount") ?? m.get("cantidad") ?? null;
    let amount: number | null = null;
    if (raw !== null && raw.trim() !== "") {
      const n = /-?\d+(?:[.,]\d+)?/.exec(raw);
      if (!n) return text(`Cantidad no válida: «${raw}».`, 400);
      const d = Number(n[0].replace(",", "."));
      amount = Math.sign(d) * Math.round(Math.abs(d));
    }
    try {
      return text(await hb.quickAdd(u, name, amount), 200);
    } catch (e) {
      if (e instanceof hb.ArgError) return text(e.message, 400);
      throw e;
    }
  });
