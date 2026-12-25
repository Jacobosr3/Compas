// Atajos del iPhone: apuntar movimientos sin abrir la app (token cmf_… en "Authorization: Bearer"). Respuestas en texto plano.
import { type Context, Hono } from "hono";
import { bearer, ExpensePrefix, rateLimit, resolveToken } from "../lib/auth.ts";
import { problem, text } from "../lib/http.ts";
import * as f from "../lib/finance.ts";
import { tryParseDate } from "../lib/finance.ts";
import { today } from "../lib/time.ts";
import { widgetPlan } from "../lib/planner.ts";
import * as hb from "../lib/habits.ts";
import * as fit from "../lib/fitness.ts";
import { parseBody, ReminderArgError, type SyncItem, syncReminders } from "../lib/reminders.ts";
import { QuickPrefix, WidgetPrefix } from "../lib/auth.ts";
import { fmtDate, fmtHm, localNow } from "../lib/time.ts";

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
  })
  .post("/meal", async (c) => {
    const u = await resolveToken(bearer(c), QuickPrefix);
    if (u === null) {
      const r = problem(401);
      r.headers.set("www-authenticate", "Bearer");
      return r;
    }
    const contentType = (c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const len = Number(c.req.header("content-length") ?? "0");
    if (len > 4 * 1024 * 1024) return text("La foto es demasiado grande: reduce su tamaño en el atajo (máx. 3 MB).", 413);
    const body = new Uint8Array(await c.req.arrayBuffer());
    if (body.length > 4 * 1024 * 1024) return text("La foto es demasiado grande: reduce su tamaño en el atajo (máx. 3 MB).", 413);
    const note = q(c, "note"), date = q(c, "date"), time = q(c, "time");
    if (body.length === 0 && (note === null || !note.trim())) return text("Envía la foto en el cuerpo de la petición.", 400);
    const now = localNow();
    let b64: string | null = null;
    if (body.length) {
      let bin = "";
      for (let i = 0; i < body.length; i += 0x8000) bin += String.fromCharCode(...body.subarray(i, i + 0x8000));
      b64 = btoa(bin);
    }
    try {
      const meal = await fit.createMeal(u, {
        date: date === null || !date.trim() ? fmtDate(now) : date, time: time === null || !time.trim() ? fmtHm(now) : time, mealType: null,
        note, photoBase64: b64, photoContentType: body.length ? contentType : null, items: null,
      });
      return Response.json({ id: meal.id, date: meal.date, time: meal.time, status: meal.status });
    } catch (e) {
      if (e instanceof fit.ArgError) return text(e.message, 400);
      throw e;
    }
  })
  // Widgets del iPhone (Scriptable): solo lectura, con su propio token cmw_.
  .get("/widget/kcal", async (c) => {
    const u = await resolveToken(bearer(c), WidgetPrefix);
    if (u === null) return unauthorized();
    const day = today();
    const s = await fit.nutritionSummary(u, day, day);
    const eaten = s.days[0];
    return Response.json({
      date: s.to, calories: eaten?.calories ?? 0, targetCalories: s.targets.targetCalories,
      proteinG: eaten?.proteinG ?? 0, proteinTargetG: s.targets.proteinTargetG,
      carbsG: eaten?.carbsG ?? 0, carbsTargetG: s.targets.carbsTargetG,
      fatG: eaten?.fatG ?? 0, fatTargetG: s.targets.fatTargetG,
    });
  })
  .get("/widget/plan", async (c) => {
    const u = await resolveToken(bearer(c), WidgetPrefix);
    return u === null ? unauthorized() : Response.json(await widgetPlan(u));
  })
  .get("/widget/finance", async (c) => {
    const u = await resolveToken(bearer(c), WidgetPrefix);
    if (u === null) return unauthorized();
    const accounts = (await f.listAccounts(u)).filter((a) => !a.isArchived);
    const recent = await f.listTransactions(u, { to: fmtDate(today()), accountId: null, categoryId: null, limit: 6 });
    return Response.json({
      accounts: accounts.map((a) => ({ name: a.name, balanceCents: a.balanceCents, color: a.color })),
      recent: recent.map((t) => ({
        date: t.date, amountCents: t.amountCents, kind: t.kind,
        label: t.note || t.categoryName || (t.kind === "transfer" ? "Transferencia" : "Sin categoría"),
        account: t.accountName, toAccount: t.transferAccountName ?? null, emoji: t.categoryEmoji ?? null, color: t.categoryColor ?? null,
      })),
    });
  })
  .post("/steps", async (c) => {
    const u = await authorize(c);
    if (u === null) return unauthorized();
    let m: Map<string, string | null>;
    try { m = await fields(c); } catch (e) { if (e instanceof BadJson) return text("El cuerpo no es un JSON válido.", 400); throw e; }
    const raw = m.get("steps") ?? m.get("pasos") ?? null;
    if (raw === null || !raw.trim()) return text("Faltan los pasos (campo «steps»).", 400);
    const steps = parseSteps(raw);
    if (steps === null) return text(`Pasos no válidos: «${raw}».`, 400);
    let date = today();
    const rawDate = m.get("date") ?? m.get("fecha") ?? null;
    if (rawDate !== null && rawDate.trim()) {
      const d = parseQuickDate(rawDate.trim());
      if (!d) return text(`Fecha no válida: «${rawDate}». Usa yyyy-MM-dd.`, 400);
      date = d;
    }
    try {
      return text(await fit.setSteps(u, date, steps), 200);
    } catch (e) {
      if (e instanceof fit.ArgError) return text(e.message, 400);
      throw e;
    }
  })
  .post("/reminders", async (c) => {
    const u = await authorize(c);
    if (u === null) {
      return new Response("Token del atajo no válido. Créalo en Perfil → Atajo de movimientos.",
        { status: 401, headers: { "content-type": "text/plain; charset=utf-8", "www-authenticate": "Bearer" } });
    }
    if (Number(c.req.header("content-length") ?? "0") > 1024 * 1024) return text("El cuerpo es demasiado grande.", 413);
    let items: SyncItem[];
    try {
      const ct = (c.req.header("content-type") ?? "").toLowerCase();
      if (ct.startsWith("application/x-www-form-urlencoded") || ct.startsWith("multipart/form-data")) {
        const form = await c.req.parseBody();
        const t = typeof form["text"] === "string" ? form["text"] as string : "";
        items = parseBody(t.length > 0 ? t : typeof form["texto"] === "string" ? form["texto"] as string : "");
      } else items = parseBody(await c.req.text());
      return text(await syncReminders(u, items), 200);
    } catch (e) {
      if (e instanceof ReminderArgError || e instanceof SyntaxError) return text("No se pudieron leer los recordatorios: " + (e as Error).message, 400);
      throw e;
    }
  });

/** Un número de pasos: «8432», «8.432», «8,432», «8 432» o «8432,6» → 8432 / 8433. */
function parseOne(raw: string): number | null {
  const m = /\d(?:[\d.,]|[ \u00a0\u202f](?=\d{3}\b))*/.exec(raw);
  if (!m) return null;
  let s = m[0].replace(/[ \u00a0\u202f]/g, "");
  const last = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  if (last >= 0 && s.length - last - 1 !== 3) s = s.slice(0, last).replace(/[.,]/g, "") + "." + s.slice(last + 1);
  else s = s.replace(/[.,]/g, "");
  const v = Number(s);
  return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
}
/**
 * Pasos que manda el atajo. Si llega una lista (un valor por línea, p. ej. «Muestras de salud» agrupadas por día con
 * huecos rellenados a 0), se suman sus valores en vez de pegar los dígitos.
 */
export function parseSteps(raw: string): number | null {
  const values = raw.split(/[\r\n]+/).map(parseOne).filter((v): v is number => v !== null);
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0);
}
function parseQuickDate(s: string): Date | null {
  if (s.length >= 10) { const d = tryParseDate(s.slice(0, 10)); if (d) return d; }
  const m = /^(\d{1,2})([\/-])(\d{1,2})\2(\d{2}|\d{4})$/.exec(s);
  if (!m || (m[2] === "-" && m[4].length !== 4)) return null;
  let y = Number(m[4]);
  if (m[4].length === 2) y += y <= 49 ? 2000 : 1900;
  return tryParseDate(`${String(y).padStart(4, "0")}-${m[3].padStart(2, "0")}-${m[1].padStart(2, "0")}`);
}
