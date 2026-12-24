import { type Context, Hono } from "hono";
import { B, type Body, ValidationError, json, noContent, notFound, query, readBody, text } from "../lib/http.ts";
import type { Env } from "../lib/auth.ts";
import { today } from "../lib/time.ts";
import { tryParseDate } from "../lib/finance.ts";
import * as h from "../lib/habits.ts";

async function run(fn: () => Promise<unknown>, mode: "json" | "empty" = "json"): Promise<Response> {
  try {
    const r = await fn();
    if (mode === "empty") return r ? noContent() : notFound();
    return r === null || r === undefined ? notFound() : json(r);
  } catch (e) {
    if (e instanceof h.ArgError) return text(e.message, 400);
    throw e;
  }
}
const uid = (c: Context<Env>) => c.get("uid");
function idOf(c: Context) {
  const v = c.req.param("id") ?? "";
  return /^-?\d+$/.test(v) ? Number(v) : null;
}
function strList(b: Body, k: string): string[] | null {
  const raw = b.raw(k);
  if (raw !== null && raw !== undefined && !Array.isArray(raw)) {
    throw new ValidationError({ [`$.${k}`]: ["The JSON value could not be converted to System.Collections.Generic.List`1[System.String]."], input: ["The input field is required."] });
  }
  const l = b.list(k);
  if (l === null) return null;
  return l.map((x) => {
    if (x !== null && typeof x !== "string") throw new ValidationError({ [`$.${k}`]: ["The JSON value could not be converted to System.String."] });
    return x as string;
  });
}
const habitIn = (b: Body): h.HabitIn => {
  B.need(b, "name");
  return { name: B.str(b, "name")!, emoji: B.str(b, "emoji"), color: B.str(b, "color"), kind: B.str(b, "kind"), category: B.str(b, "category"),
    target: B.int0(b, "target"), unit: B.str(b, "unit"), step: B.int(b, "step"), timeOfDay: B.str(b, "timeOfDay"), daysMask: B.int(b, "daysMask"),
    startDate: B.str(b, "startDate"), reminders: strList(b, "reminders") };
};
const goalIn = (b: Body): h.GoalIn => {
  B.need(b, "title");
  return { title: B.str(b, "title")!, emoji: B.str(b, "emoji"), period: B.str(b, "period"), recurring: B.bool0(b, "recurring"),
    startDate: B.str(b, "startDate"), habitId: B.int(b, "habitId"), thresholdPct: B.int(b, "thresholdPct"), target: B.int(b, "target"), unit: B.str(b, "unit") };
};
function dayParam(c: Context): Date | Response {
  const date = query(c, "date");
  if (!date) return today();
  return tryParseDate(date) ?? text("'date' debe ser yyyy-MM-dd.", 400);
}

export const habits = new Hono<Env>()
  .get("/week", async (c) => {
    const d = dayParam(c);
    return d instanceof Response ? d : json(await h.week(uid(c), d));
  })
  .post("/", async (c) => { const i = habitIn(await readBody(c)); return run(async () => ({ id: await h.createHabit(uid(c), i) })); })
  .put("/order", async (c) => {
    const t = await c.req.text();
    if (!t.trim()) throw new ValidationError({ "": ["A non-empty request body is required."] });
    let ids: unknown;
    try { ids = JSON.parse(t); } catch { throw new ValidationError({ "$": ["The JSON value could not be converted."] }); }
    if (!Array.isArray(ids) || ids.some((x) => !Number.isInteger(x))) throw new ValidationError({ "$": ["The JSON value could not be converted to System.Collections.Generic.List`1[System.Int32]."], ids: ["The ids field is required."] });
    await h.reorderHabits(uid(c), ids as number[]);
    return noContent();
  })
  .put("/:id/log", async (c) => {
    const id = idOf(c);
    if (id === null) return notFound();
    const b = await readBody(c);
    B.need(b, "date");
    return run(() => h.logHabit(uid(c), id, { date: B.str(b, "date"), count: B.int(b, "count"), note: B.str(b, "note") }), "empty");
  })
  .get("/:id/stats", (c) => { const id = idOf(c); return id === null ? notFound() : run(() => h.stats(uid(c), id)); })
  .put("/:id", async (c) => {
    const id = idOf(c);
    if (id === null) return notFound();
    const i = habitIn(await readBody(c));
    return run(() => h.updateHabit(uid(c), id, i), "empty");
  })
  .delete("/:id", (c) => { const id = idOf(c); return id === null ? notFound() : run(() => h.deleteHabit(uid(c), id), "empty"); });

export const goals = new Hono<Env>()
  .get("/", async (c) => {
    const d = dayParam(c);
    return d instanceof Response ? d : json(await h.goalPeriod(uid(c), query(c, "period") ?? "week", d));
  })
  .post("/", async (c) => { const i = goalIn(await readBody(c)); return run(async () => ({ id: await h.createGoal(uid(c), i) })); })
  .put("/:id/value", async (c) => {
    const id = idOf(c);
    if (id === null) return notFound();
    const b = await readBody(c);
    B.need(b, "date");
    return run(() => h.setGoalValue(uid(c), id, { date: B.str(b, "date"), value: B.int0(b, "value") }), "empty");
  })
  .put("/:id", async (c) => {
    const id = idOf(c);
    if (id === null) return notFound();
    const i = goalIn(await readBody(c));
    return run(() => h.updateGoal(uid(c), id, i), "empty");
  })
  .delete("/:id", (c) => { const id = idOf(c); return id === null ? notFound() : run(() => h.deleteGoal(uid(c), id), "empty"); });
