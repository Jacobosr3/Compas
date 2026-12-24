import { type Context, Hono } from "hono";
import { B, json, noContent, problem, readBody, text } from "../lib/http.ts";
import type { Env } from "../lib/auth.ts";
import { sql } from "../lib/db.ts";
import { env } from "../lib/config.ts";
import { localNow } from "../lib/time.ts";
import * as push from "../lib/push.ts";
import { listReminders, runHabitReminders } from "../lib/reminders.ts";

const uid = (c: Context<Env>) => c.get("uid");

// ---------------- Notificaciones push ----------------
export const pushRoutes = new Hono<Env>()
  .get("/", async (c) => json({ configured: push.pushConfigured(), publicKey: push.pushConfigured() ? push.pushPublicKey() : null,
    devices: await push.countDevices(uid(c)) }))
  .post("/subscribe", async (c) => {
    const b = await readBody(c);
    B.need(b, "endpoint", "keys");
    if (!push.pushConfigured()) return text("Las notificaciones no están configuradas en el servidor.", 400);
    const keys = b.obj("keys");
    try {
      await push.subscribe(uid(c), B.str(b, "endpoint")!, (keys && B.str(keys, "p256dh")) ?? "", (keys && B.str(keys, "auth")) ?? "", B.str(b, "label"));
    } catch (e) {
      if (e instanceof push.PushArgError) return text(e.message, 400);
      throw e;
    }
    return noContent();
  })
  .post("/unsubscribe", async (c) => {
    const b = await readBody(c);
    B.need(b, "endpoint");
    await push.unsubscribe(uid(c), B.str(b, "endpoint")!);
    return noContent();
  })
  .post("/test", async (c) => {
    const sent = await push.send(uid(c), { title: "🔔 Notificaciones activadas", body: "Así te avisará Compás.", url: "/perfil", tag: "test" });
    if (sent > 0) return json({ sent });
    return text(await push.countDevices(uid(c)) > 0
      ? "No se pudo entregar la notificación. Inténtalo de nuevo en un momento."
      : "No hay ningún dispositivo que reciba notificaciones.", 400);
  });

// ---------------- Recordatorios de Apple (solo lectura) ----------------
export const reminders = new Hono<Env>().get("/", async (c) => json(await listReminders(uid(c))));

// ---------------- Tareas programadas (pg_cron), con la cabecera X-Cron-Secret ----------------
let vaultSecret: string | null = null;
async function cronSecret(): Promise<string> {
  const fromEnv = env("CRON_SECRET");
  if (fromEnv) return fromEnv;
  if (vaultSecret === null) {
    try {
      const r = await sql<{ s: string }[]>`select decrypted_secret as s from vault.decrypted_secrets where name = 'compas_cron_secret' limit 1`;
      vaultSecret = r[0]?.s ?? "";
    } catch { vaultSecret = ""; }
  }
  return vaultSecret;
}
async function sameText(a: string, b: string) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i];
  return d === 0;
}

export const cron = new Hono().post("/habits", async (c) => {
  const secret = await cronSecret();
  if (!secret || !(await sameText(c.req.header("x-cron-secret") ?? "", secret))) return problem(404);
  const dry = (c.req.query("dry") ?? "").toLowerCase() === "true";
  let now = localNow();
  const at = c.req.query("at");
  if (at) {
    if (!dry) return text("'at' solo se admite con dry=true.", 400);
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(at.trim());
    const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0))) : null;
    if (!d || isNaN(d.getTime()) || d.getUTCDate() !== +m![3] || +(m![4] ?? 0) > 23 || +(m![5] ?? 0) > 59) return text("'at' debe ser yyyy-MM-ddTHH:mm.", 400);
    now = d;
  }
  const sent = await runHabitReminders(now, dry);
  const p = (n: number) => String(n).padStart(2, "0");
  return json({ now: `${now.getUTCFullYear()}-${p(now.getUTCMonth() + 1)}-${p(now.getUTCDate())} ${p(now.getUTCHours())}:${p(now.getUTCMinutes())}`, sent });
});
