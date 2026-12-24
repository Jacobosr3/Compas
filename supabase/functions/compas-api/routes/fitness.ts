import { type Context, Hono } from "hono";
import { B, type Body, ValidationError, json, noContent, notFound, query, readBody, text } from "../lib/http.ts";
import type { Env } from "../lib/auth.ts";
import { ExpensePrefix, QuickPrefix, WidgetPrefix } from "../lib/auth.ts";
import { addDays, today } from "../lib/time.ts";
import { tryParseDate } from "../lib/finance.ts";
import { GoogleError } from "../lib/google.ts";
import { publicUrl } from "../lib/config.ts";
import * as f from "../lib/fitness.ts";

async function run(fn: () => Promise<unknown>, mode: "json" | "empty" = "json"): Promise<Response> {
  try {
    const r = await fn();
    if (mode === "empty") return r ? noContent() : notFound();
    return r === null || r === undefined ? notFound() : json(r);
  } catch (e) {
    if (e instanceof f.ArgError) return text(e.message, 400);
    throw e;
  }
}
const uid = (c: Context<Env>) => c.get("uid");
function idOf(c: Context) {
  const v = c.req.param("id") ?? "";
  return /^-?\d+$/.test(v) ? Number(v) : null;
}
const withId = (c: Context, fn: (id: number) => Promise<Response> | Response) => { const id = idOf(c); return id === null ? notFound() : fn(id); };
/** Entero de la URL con valor por defecto (como [FromQuery] int x = n). */
function queryIntOr(c: Context, name: string, def: number): number {
  const v = query(c, name);
  if (v === undefined) return def;
  if (!/^\s*[-+]?\d+\s*$/.test(v)) throw new ValidationError({ [name]: [`The value '${v}' is not valid for ${name}.`] });
  return Number(v);
}
/** from/to opcionales en yyyy-MM-dd; un valor mal escrito devuelve 400 con el mensaje de .NET. */
function optDate(c: Context, name: string): Date | null | Response {
  const v = query(c, name);
  if (!v) return null;
  return tryParseDate(v) ?? text(`'${name}' debe ser yyyy-MM-dd.`, 400);
}
function rangeOr(c: Context, back: number): { from: Date; to: Date } | Response {
  let t = today(), fr = addDays(t, -back);
  const a = optDate(c, "from"); if (a instanceof Response) return a; if (a) fr = a;
  const b = optDate(c, "to"); if (b instanceof Response) return b; if (b) t = b;
  if (t < fr || (t.getTime() - fr.getTime()) / 86_400_000 > 366) return text("Rango no válido (máximo 366 días).", 400);
  return { from: fr, to: t };
}
function listOf(b: Body, k: string, path: string, read: (x: Body, p: string) => unknown) {
  const l = b.list(k);
  return l === null ? null : l.map((x, i) => read(B.wrap(x), `${path}[${i}]`));
}
function need(b: Body, prefix: string, ...keys: string[]) {
  const missing = keys.filter((k) => b.raw(k) === null || b.raw(k) === undefined);
  const cap = (k: string) => k[0].toUpperCase() + k.slice(1);
  if (missing.length) throw new ValidationError(Object.fromEntries(missing.map((k) => [`${prefix}${cap(k)}`, [`The ${cap(k)} field is required.`]])));
}
async function readArray(c: Context): Promise<Body[]> {
  const t = await c.req.text();
  if (!t.trim()) throw new ValidationError({ "": ["A non-empty request body is required."] });
  let v: unknown;
  try { v = JSON.parse(t); } catch { throw new ValidationError({ "$": ["The JSON value could not be converted."] }); }
  if (!Array.isArray(v)) throw new ValidationError({ "$": ["The JSON value could not be converted."] });
  return v.map((x) => B.wrap(x));
}
const itemIn = (x: Body, p: string): f.ItemIn => {
  need(x, p + ".", "name");
  return { name: B.str(x, "name")!, quantity: B.str(x, "quantity"), calories: B.num(x, "calories") ?? 0, proteinG: B.num(x, "proteinG"),
    carbsG: B.num(x, "carbsG"), fatG: B.num(x, "fatG") };
};

// ---------------- Perfil ----------------
export const profile = new Hono<Env>()
  .get("/", async (c) => json(await f.getProfileOverview(uid(c), queryIntOr(c, "measurements", 60))))
  .put("/", async (c) => {
    const b = await readBody(c);
    return run(() => f.updateProfile(uid(c), { heightCm: B.num(b, "heightCm"), birthDate: B.str(b, "birthDate"), sex: B.str(b, "sex"),
      activityLevel: B.str(b, "activityLevel"), phase: B.str(b, "phase"), phaseStartDate: B.str(b, "phaseStartDate"),
      targetWeightKg: B.num(b, "targetWeightKg"), targetDate: B.str(b, "targetDate"), notes: B.str(b, "notes") }));
  })
  .post("/measurements", async (c) => {
    const b = await readBody(c);
    need(b, "", "date");
    return run(() => f.logMeasurement(uid(c), { date: B.str(b, "date")!, weightKg: B.num(b, "weightKg"), bodyFatPct: B.num(b, "bodyFatPct"),
      waistCm: B.num(b, "waistCm"), chestCm: B.num(b, "chestCm"), hipCm: B.num(b, "hipCm"), armCm: B.num(b, "armCm"), thighCm: B.num(b, "thighCm"),
      notes: B.str(b, "notes") }));
  })
  .delete("/measurements/:id", (c) => withId(c, (id) => run(() => f.deleteMeasurement(uid(c), id), "empty")))
  .put("/lift-goals", async (c) => {
    const b = await readBody(c);
    need(b, "", "exerciseName");
    return run(() => f.upsertLiftGoal(uid(c), { exerciseName: B.str(b, "exerciseName")!, targetWeightKg: B.num(b, "targetWeightKg") ?? 0,
      targetReps: B.int(b, "targetReps"), hevyExerciseTemplateId: B.str(b, "hevyExerciseTemplateId"), targetDate: B.str(b, "targetDate"),
      notes: B.str(b, "notes"), achieved: B.bool(b, "achieved") }));
  })
  .delete("/lift-goals/:id", (c) => withId(c, (id) => run(() => f.deleteLiftGoal(uid(c), id), "empty")))
  .put("/training-slots", async (c) => {
    const list = (await readArray(c)).map((x, i) => {
      need(x, `[${i}].`, "startTime");
      return { dayOfWeek: B.int0(x, "dayOfWeek"), startTime: B.str(x, "startTime")!, durationMinutes: B.int(x, "durationMinutes"), label: B.str(x, "label") };
    });
    return run(() => f.setTrainingSlots(uid(c), list));
  })
  .put("/exercise-rules", async (c) => {
    const list = (await readArray(c)).map((x, i) => {
      need(x, `[${i}].`, "exerciseName");
      return { exerciseName: B.str(x, "exerciseName")!, repMin: B.int0(x, "repMin"), repMax: B.int0(x, "repMax"), incrementKg: B.num(x, "incrementKg") ?? 0,
        notes: B.str(x, "notes") };
    });
    return run(() => f.upsertExerciseRules(uid(c), list));
  })
  .delete("/exercise-rules/:id", (c) => withId(c, (id) => run(() => f.deleteExerciseRule(uid(c), id), "empty")));

// ---------------- Comidas ----------------
export const meals = new Hono<Env>()
  .get("/", async (c) => {
    const a = optDate(c, "from"); if (a instanceof Response) return a;
    const b = optDate(c, "to"); if (b instanceof Response) return b;
    return json(await f.listMeals(uid(c), a, b));
  })
  .post("/", async (c) => {
    const b = await readBody(c);
    need(b, "", "date");
    const items = listOf(b, "items", "Items", itemIn) as f.ItemIn[] | null;
    return run(() => f.createMeal(uid(c), { date: B.str(b, "date")!, time: B.str(b, "time"), mealType: B.str(b, "mealType"), note: B.str(b, "note"),
      photoBase64: B.str(b, "photoBase64"), photoContentType: B.str(b, "photoContentType"), items }));
  })
  .get("/targets", async (c) => {
    const date = query(c, "date");
    if (!date) return json(await f.getTargets(uid(c)));
    const d = tryParseDate(date);
    return d ? json(await f.getDayTargets(uid(c), d)) : text("'date' debe ser yyyy-MM-dd.", 400);
  })
  .put("/targets", async (c) => {
    const b = await readBody(c);
    return run(() => f.setMacroTargets(uid(c), { proteinG: B.num(b, "proteinG") ?? 0, carbsG: B.num(b, "carbsG") ?? 0, fatG: B.num(b, "fatG") ?? 0 }));
  })
  .delete("/targets", async (c) => json(await f.resetMacroTargets(uid(c))))
  .get("/summary", async (c) => {
    const r = rangeOr(c, 6);
    return r instanceof Response ? r : json(await f.nutritionSummary(uid(c), r.from, r.to));
  })
  .get("/:id/photo", (c) => withId(c, async (id) => {
    const p = await f.getPhoto(uid(c), id);
    if (!p) return notFound();
    return new Response(new Uint8Array(p.data), { headers: { "content-type": p.contentType, "cache-control": "private, max-age=3600" } });
  }))
  .put("/:id/confirm", (c) => withId(c, async (id) => {
    const b = await readBody(c);
    const items = listOf(b, "items", "Items", itemIn) as f.ItemIn[] | null;
    return run(() => f.confirmMeal(uid(c), id, { items, mealType: B.str(b, "mealType"), date: B.str(b, "date"), time: B.str(b, "time"), note: B.str(b, "note") }));
  }))
  .put("/:id/note", (c) => withId(c, async (id) => {
    const b = await readBody(c);
    return run(() => f.updateMealNote(uid(c), id, { note: B.str(b, "note"), reanalyze: B.bool0(b, "reanalyze") }));
  }))
  .post("/:id/reanalyze", (c) => withId(c, (id) => run(() => f.reanalyzeMeal(uid(c), id))))
  .delete("/:id", (c) => withId(c, (id) => run(() => f.deleteMeal(uid(c), id), "empty")));

// ---------------- Otros entrenamientos y pasos ----------------
const activityIn = (b: Body): f.ActivityIn => {
  need(b, "", "date", "name", "category", "intensity");
  return { date: B.str(b, "date")!, name: B.str(b, "name")!, category: B.str(b, "category")!, durationMinutes: B.int0(b, "durationMinutes"),
    intensity: B.str(b, "intensity")!, bodyFocus: B.str(b, "bodyFocus"), distanceKm: B.num(b, "distanceKm"), calories: B.num(b, "calories"),
    notes: B.str(b, "notes") };
};
export const activities = new Hono<Env>()
  .get("/", async (c) => {
    const r = rangeOr(c, 30);
    return r instanceof Response ? r : json(await f.listActivities(uid(c), r.from, r.to));
  })
  .get("/names", async (c) => json(await f.knownNames(uid(c))))
  .get("/steps", async (c) => json(await f.stepsOverview(uid(c), queryIntOr(c, "days", 7))))
  .put("/steps", async (c) => {
    const b = await readBody(c);
    const raw = B.str(b, "date");
    let date = today();
    if (raw) { const d = tryParseDate(raw); if (!d) return text("'date' debe ser yyyy-MM-dd.", 400); date = d; }
    try { await f.setSteps(uid(c), date, B.int0(b, "steps")); }
    catch (e) { if (e instanceof f.ArgError) return text(e.message, 400); throw e; }
    return json(await f.stepsOverview(uid(c), 7));
  })
  .post("/", async (c) => { const i = activityIn(await readBody(c)); return run(() => f.createActivity(uid(c), i)); })
  .put("/:id", (c) => withId(c, async (id) => { const i = activityIn(await readBody(c)); return run(() => f.updateActivity(uid(c), id, i)); }))
  .delete("/:id", (c) => withId(c, (id) => run(() => f.deleteActivity(uid(c), id), "empty")));

// ---------------- Sesiones de pesas y tokens del conector ----------------
export const workouts = new Hono<Env>()
  .get("/workouts", async (c) => {
    const a = optDate(c, "from"); if (a instanceof Response) return a;
    const b = optDate(c, "to"); if (b instanceof Response) return b;
    return json(await f.listWorkouts(uid(c), a, b));
  })
  .put("/workouts/:id/completed", (c) => withId(c, async (id) => {
    const b = await readBody(c);
    return run(() => f.setWorkoutCompleted(uid(c), id, B.bool0(b, "completed")), "empty");
  }))
  .delete("/workouts/:id", (c) => withId(c, async (id) => {
    try { return await run(() => f.deleteWorkout(uid(c), id), "empty"); }
    catch (e) { if (e instanceof GoogleError) return text(e.message, 409); throw e; }
  }))
  .get("/tokens", async (c) => json(await f.listTokens(uid(c))))
  .post("/tokens", async (c) => {
    const b = await readBody(c);
    const kind = (B.str(b, "kind") ?? "").toLowerCase();
    const base = publicUrl();
    if (kind === "quick") {
      const { dto, value } = await f.createToken(uid(c), B.str(b, "name"), QuickPrefix);
      return json({ token: dto, value, mcpUrl: "", quickMealUrl: `${base}/api/quick/meal`, quickExpenseUrl: null });
    }
    if (kind === "expense") {
      const { dto, value } = await f.createToken(uid(c), B.str(b, "name"), ExpensePrefix);
      return json({ token: dto, value, mcpUrl: "", quickMealUrl: null, quickExpenseUrl: `${base}/api/quick/expense` });
    }
    if (kind === "widget") {
      const { dto, value } = await f.createToken(uid(c), B.str(b, "name"), WidgetPrefix);
      return json({ token: dto, value, mcpUrl: "", quickMealUrl: null, quickExpenseUrl: null });
    }
    const { dto, value } = await f.createToken(uid(c), B.str(b, "name"));
    return json({ token: dto, value, mcpUrl: `${base}/mcp/${value}`, quickMealUrl: null, quickExpenseUrl: null });
  })
  .delete("/tokens/:id", (c) => withId(c, (id) => run(() => f.revokeToken(uid(c), id), "empty")));
