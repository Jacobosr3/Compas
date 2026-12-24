// Conector MCP (Model Context Protocol, HTTP "streamable" sin streaming) para las automatizaciones de Claude.
// Se autentica con un token personal cmp_… en "Authorization: Bearer" o en la ruta (/mcp/cmp_…).
import { type Context, Hono } from "hono";
import { B, type Body, problem, stringify, ValidationError } from "../lib/http.ts";
import { bearer, McpPrefix, rateLimit, resolveToken } from "../lib/auth.ts";
import { addDays, today } from "../lib/time.ts";
import { tryParseDate } from "../lib/finance.ts";
import { GoogleError } from "../lib/google.ts";
import * as f from "../lib/fitness.ts";
import * as push from "../lib/push.ts";
import { instructions, tools } from "../lib/mcpTools.ts";

const ProtocolVersion = "2025-03-26";
class McpError extends Error { constructor(public code: number, message: string) { super(message); } }
class ToolArg extends Error {}

const out = (data: unknown, status = 200) =>
  new Response(stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const toolResult = (text: string, isError = false) => ({ content: [{ type: "text", text }], isError });
const jsonResult = (data: unknown) => toolResult(stringify(data));

const str = (a: Body, k: string) => { try { return B.str(a, k); } catch { throw new ToolArg(`'${k}' debe ser un texto.`); } };
function intArg(a: Body, k: string): number | null {
  const v = a.raw(k);
  if (v === null || v === undefined) return null;
  if (typeof v !== "number" || !Number.isInteger(v)) throw new ToolArg(`'${k}' debe ser un número entero.`);
  return v;
}
const reqDate = (a: Body, k: string) => tryParseDate(str(a, k) ?? "") ?? (() => { throw new ToolArg(`'${k}' debe ser yyyy-MM-dd.`); })();
function optDate(a: Body, k: string, def: Date): Date {
  const v = str(a, k);
  return v ? reqDate(a, k) : def;
}
/** Como .NET: por defecto, de hoy-6 a hoy (el "from" por defecto no depende de "to"). */
const range = (a: Body) => ({ from: optDate(a, "from", addDays(today(), -6)), to: optDate(a, "to", today()) });
const items = (list: unknown[] | null): f.ItemIn[] | null => list === null ? null : list.map((x) => {
  const b = B.wrap(x);
  return { name: B.str(b, "name") ?? "", quantity: B.str(b, "quantity"), calories: B.num(b, "calories") ?? 0, proteinG: B.num(b, "proteinG"),
    carbsG: B.num(b, "carbsG"), fatG: B.num(b, "fatG") };
});
const exercises = (list: unknown[] | null) => list === null ? null : list.map((x) => {
  const e = B.wrap(x);
  return { name: B.str(e, "name") ?? "", notes: B.str(e, "notes"), sets: (e.list("sets") ?? []).map((y) => {
    const s = B.wrap(y);
    return { type: B.str(s, "type") ?? "", weightKg: B.num(s, "weightKg"), reps: B.int(s, "reps") };
  }) };
});
const Urls = ["/", "/agenda", "/proyectos", "/bandeja", "/comidas", "/entrenamientos", "/perfil"];

async function callTool(uid: number, p: Body | null) {
  const name = p ? B.str(p, "name") : null;
  if (!name) throw new McpError(-32602, "Falta el nombre de la herramienta.");
  const a = p!.obj("arguments") ?? B.wrap({});
  try {
    switch (name) {
      case "upsert_workout_session":
        return jsonResult(await f.upsertWorkout(uid, { title: B.str(a, "title") ?? "", date: B.str(a, "date") ?? "", startTime: B.str(a, "startTime"),
          durationMinutes: B.int(a, "durationMinutes"), notes: B.str(a, "notes"), source: B.str(a, "source"), externalId: B.str(a, "externalId"),
          exercises: exercises(a.list("exercises")) }));
      case "list_calendar_events": {
        const from = reqDate(a, "from"), to = reqDate(a, "to");
        if (to < from || (to.getTime() - from.getTime()) / 86_400_000 > 62) {
          throw new ToolArg("El rango debe ser de 62 días como máximo y 'to' no puede ser anterior a 'from'.");
        }
        return jsonResult(await f.listBusy(uid, from, to));
      }
      case "list_workout_sessions": {
        const fr = str(a, "from") ? reqDate(a, "from") : null, to = str(a, "to") ? reqDate(a, "to") : null;
        return jsonResult(await f.listWorkouts(uid, fr, to));
      }
      case "delete_workout_session": {
        const id = intArg(a, "id") ?? (() => { throw new ToolArg("Falta 'id'."); })();
        return await f.deleteWorkout(uid, id) ? toolResult("Borrada.") : toolResult("No existe esa sesión.", true);
      }
      case "get_profile":
        return jsonResult(await f.getProfileOverview(uid, intArg(a, "measurements") ?? 30));
      case "update_profile":
        return jsonResult(await f.updateProfile(uid, { heightCm: B.num(a, "heightCm"), birthDate: B.str(a, "birthDate"), sex: B.str(a, "sex"),
          activityLevel: B.str(a, "activityLevel"), phase: B.str(a, "phase"), phaseStartDate: B.str(a, "phaseStartDate"),
          targetWeightKg: B.num(a, "targetWeightKg"), targetDate: B.str(a, "targetDate"), notes: B.str(a, "notes") }));
      case "log_body_measurement":
        return jsonResult(await f.logMeasurement(uid, { date: B.str(a, "date") ?? "", weightKg: B.num(a, "weightKg"), bodyFatPct: B.num(a, "bodyFatPct"),
          waistCm: B.num(a, "waistCm"), chestCm: B.num(a, "chestCm"), hipCm: B.num(a, "hipCm"), armCm: B.num(a, "armCm"),
          thighCm: B.num(a, "thighCm"), notes: B.str(a, "notes") }));
      case "upsert_lift_goal":
        return jsonResult(await f.upsertLiftGoal(uid, { exerciseName: B.str(a, "exerciseName") ?? "", targetWeightKg: B.num(a, "targetWeightKg") ?? 0,
          targetReps: B.int(a, "targetReps"), hevyExerciseTemplateId: B.str(a, "hevyExerciseTemplateId"), targetDate: B.str(a, "targetDate"),
          notes: B.str(a, "notes"), achieved: B.bool(a, "achieved") }));
      case "delete_lift_goal": {
        const id = intArg(a, "id") ?? (() => { throw new ToolArg("Falta 'id'."); })();
        return await f.deleteLiftGoal(uid, id) ? toolResult("Borrado.") : toolResult("No existe ese objetivo.", true);
      }
      case "set_training_slots": {
        const list = a.list("slots") ?? (() => { throw new ToolArg("Falta 'slots'."); })();
        return jsonResult(await f.setTrainingSlots(uid, list.map((x) => {
          const s = B.wrap(x);
          return { dayOfWeek: B.int0(s, "dayOfWeek"), startTime: B.str(s, "startTime") ?? "", durationMinutes: B.int(s, "durationMinutes"),
            label: B.str(s, "label") };
        })));
      }
      case "upsert_exercise_rules": {
        const list = a.list("rules") ?? (() => { throw new ToolArg("Falta 'rules'."); })();
        return jsonResult(await f.upsertExerciseRules(uid, list.map((x) => {
          const r = B.wrap(x);
          return { exerciseName: B.str(r, "exerciseName") ?? "", repMin: B.int0(r, "repMin"), repMax: B.int0(r, "repMax"),
            incrementKg: B.num(r, "incrementKg") ?? 0, notes: B.str(r, "notes") };
        })));
      }
      case "delete_exercise_rule": {
        const id = intArg(a, "id") ?? (() => { throw new ToolArg("Falta 'id'."); })();
        return await f.deleteExerciseRule(uid, id) ? toolResult("Borrada.") : toolResult("No existe esa regla.", true);
      }
      case "list_pending_meals": {
        const pending = await f.pendingMeals(uid, intArg(a, "limit") ?? 5);
        if (pending.length === 0) return toolResult("No hay comidas pendientes de análisis.");
        const withPhoto = pending.filter((x) => x.photo);
        const summary = pending.map((x) => ({ id: x.meal.id, date: x.meal.date, time: x.meal.time, mealType: x.meal.mealType, note: x.meal.note,
          photoOrder: x.photo ? withPhoto.indexOf(x) + 1 : null }));
        const content: unknown[] = [{ type: "text", text: stringify(summary)
          + "\nLas fotos van a continuación, en el orden indicado por photoOrder (las comidas sin foto solo traen la nota)." }];
        for (const wp of withPhoto) {
          let bin = "";
          const bytes = new Uint8Array(wp.photo!);
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          content.push({ type: "image", data: btoa(bin), mimeType: wp.contentType ?? "image/jpeg" });
        }
        return { content, isError: false };
      }
      case "submit_meal_analysis": {
        const id = intArg(a, "id") ?? 0;
        return jsonResult(await f.submitAnalysis(uid, { id, items: items(a.list("items")), mealType: B.str(a, "mealType"), notes: B.str(a, "notes") }));
      }
      case "send_notification": {
        const title = (str(a, "title") ?? "").trim(), body = (str(a, "body") ?? "").trim();
        let url = str(a, "url") ?? "/";
        if (title.length === 0 || body.length === 0) throw new ToolArg("Faltan 'title' y 'body'.");
        if (title.length > 80 || body.length > 300) throw new ToolArg("Demasiado largo: 'title' máx. 80 caracteres y 'body' máx. 300.");
        if (!Urls.includes(url)) url = "/";
        if (!push.pushConfigured()) return toolResult("Las notificaciones no están configuradas en el servidor.", true);
        const sent = await push.send(uid, { title, body, url });
        if (sent > 0) return toolResult(`Notificación enviada a ${sent} dispositivo(s).`);
        return await push.countDevices(uid) > 0
          ? toolResult("No se pudo entregar la notificación (el servicio de push no respondió). Inténtalo más tarde.", true)
          : toolResult("El usuario no tiene ningún dispositivo con las notificaciones activadas (se activan en Compás → Perfil).", true);
      }
      case "list_activities":
      case "get_nutrition_summary": {
        const { from, to } = range(a);
        if (to < from || (to.getTime() - from.getTime()) / 86_400_000 > 366) {
          throw new ToolArg("Rango no válido (máximo 366 días y 'to' no anterior a 'from').");
        }
        if (name === "get_nutrition_summary") return jsonResult(await f.nutritionSummary(uid, from, to));
        const list = await f.listActivities(uid, from, to);
        return toolResult(list.length === 0 ? "Sin otros entrenamientos en ese periodo." : stringify(list));
      }
      default:
        throw new McpError(-32602, `Herramienta desconocida: ${name}`);
    }
  } catch (e) {
    // Errores de la herramienta (datos mal formados): se devuelven como resultado, para que el modelo pueda corregirlos.
    if (e instanceof ToolArg || e instanceof f.ArgError || e instanceof f.InvalidOp || e instanceof GoogleError) return toolResult(e.message, true);
    if (e instanceof ValidationError) return toolResult("Argumentos no válidos: " + Object.keys(e.errors).join(", ") + ".", true);
    throw e;
  }
}

async function handle(c: Context) {
  const token = bearer(c) ?? c.req.param("token") ?? null;
  const uid = await resolveToken(token, McpPrefix);
  if (uid === null) {
    const r = problem(401);
    r.headers.set("www-authenticate", "Bearer");
    return r;
  }
  let msg: unknown;
  try { msg = JSON.parse(await c.req.text()); } catch { return out(rpcError(null, -32700, "Cuerpo JSON no válido."), 400); }
  if (Array.isArray(msg)) return out(rpcError(null, -32600, "No se admiten lotes JSON-RPC."), 400);
  if (!msg || typeof msg !== "object") return out(rpcError(null, -32700, "Cuerpo JSON no válido."), 400);
  const m = msg as Record<string, unknown>;
  const id = m.id;
  if (id === undefined || id === null) return new Response(null, { status: 202 }); // notificación: sin respuesta
  const method = typeof m.method === "string" ? m.method : null;
  try {
    let result: unknown;
    switch (method) {
      case "initialize":
        result = { protocolVersion: ProtocolVersion, capabilities: { tools: {} }, serverInfo: { name: "compas", version: "1.0.0" }, instructions };
        break;
      case "ping": result = {}; break;
      case "tools/list": result = { tools }; break;
      case "tools/call": result = await callTool(uid, m.params && typeof m.params === "object" && !Array.isArray(m.params) ? B.wrap(m.params) : null); break;
      default: throw new McpError(-32601, `Método no soportado: ${method}`);
    }
    return out({ jsonrpc: "2.0", id, result });
  } catch (e) {
    if (e instanceof McpError) return out(rpcError(id, e.code, e.message));
    throw e;
  }
}

export const mcp = new Hono()
  .use("*", rateLimit("mcp", 120))
  .get("/", () => problem(405))
  .get("/:token", () => problem(405))
  .delete("/", () => new Response(null, { status: 200 }))
  .delete("/:token", () => new Response(null, { status: 200 }))
  .post("/", handle)
  .post("/:token", handle);
