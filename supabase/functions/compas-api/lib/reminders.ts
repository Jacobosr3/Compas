// Avisos de hábitos (alarmas y resumen de las 22:45) y recordatorios de Apple copiados por el atajo.
import { sql } from "./db.ts";
import { dateOnly, fmtDate, localNow, toLocal, today as todayLocal } from "./time.ts";
import { done, type Habit, reminderTimes, scheduled } from "./habits.ts";
import { type PushNotification, send } from "./push.ts";

// ---------------- Avisos de hábitos ----------------

const SummaryAt = 22 * 60 + 45, Window = 15;
const progress = (h: Habit, n: number) => `${n}/${h.Target}${h.Unit === null ? "" : " " + h.Unit}`;

/** Decide qué avisos tocan ahora (hora local) y los manda. En prueba (dry) solo los devuelve. */
export async function runHabitReminders(now: Date, dry: boolean) {
  const day = dateOnly(now);
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  const summaryDue = minute >= SummaryAt && minute < SummaryAt + Window;
  const all = await sql<Habit[]>`select * from "Habits" where not "IsArchived" and "StartDate" <= ${sql.typed(day, 1114)} order by "Id"`;
  const habits = all.filter((h) => scheduled(h, day) && (summaryDue || !!h.Reminders));
  if (habits.length === 0) return [];

  const counts = new Map<number, number>();
  for (const l of await sql<{ HabitId: number; Count: number }[]>`select "HabitId", "Count" from "HabitLogs"
      where "HabitId" in ${sql(habits.map((h) => h.Id))} and "Date" = ${sql.typed(day, 1114)}`) counts.set(l.HabitId, l.Count);
  const sentToday = new Set((await sql<{ UserId: number; Key: string }[]>`select "UserId", "Key" from "ReminderLogs"
      where "Date" = ${sql.typed(day, 1114)}`).map((r) => `${r.UserId}|${r.Key}`));

  const groups = new Map<number, Habit[]>();
  for (const h of habits) (groups.get(h.UserId) ?? groups.set(h.UserId, []).get(h.UserId)!).push(h);
  const due: { userId: number; key: string; m: PushNotification }[] = [];
  for (const [userId, group] of groups) {
    const ordered = [...group].sort((a, b) => a.SortOrder - b.SortOrder);
    for (const h of ordered) {
      const count = counts.get(h.Id) ?? 0;
      for (const t of reminderTimes(h)) {
        const m = /^(\d{2}):(\d{2})$/.exec(t);
        if (!m || +m[1] > 23 || +m[2] > 59) continue;
        const at = +m[1] * 60 + +m[2];
        if (minute < at || minute >= at + Window) continue;
        const key = `h${h.Id}@${t}`;
        if (sentToday.has(`${h.UserId}|${key}`)) continue;
        if (h.Kind === "build" && done(h, count)) continue; // construir: si ya está hecho, no hace falta recordarlo
        const unit = h.Unit === null ? "" : " " + h.Unit;
        const body = h.Kind === "quit"
          ? count > h.Target ? `Hoy llevas ${progress(h, count)}: te has pasado del máximo. Mañana más.`
            : h.Target === 0 ? "Recuerda: hoy, nada. Sigue así." : `Llevas ${progress(h, count)}. No te pases del máximo.`
          : count === 0 ? `Te toca. Objetivo de hoy: ${h.Target}${unit}.` : `Te toca. Llevas ${progress(h, count)}.`;
        due.push({ userId: h.UserId, key, m: { title: `⏰ ${h.Emoji} ${h.Name}`, body, url: "/habitos", tag: `habit-${h.Id}` } });
      }
    }
    if (summaryDue && !sentToday.has(`${userId}|pending`)) {
      const pending = ordered.filter((h) => h.Kind === "build" && !done(h, counts.get(h.Id) ?? 0));
      if (pending.length > 0) {
        let names = pending.slice(0, 4).map((h) => `${h.Name} (${progress(h, counts.get(h.Id) ?? 0)})`).join(", ");
        if (pending.length > 4) names += ` y ${pending.length - 4} más`;
        const title = pending.length === 1 ? "Te queda 1 hábito por cumplir" : `Te quedan ${pending.length} hábitos por cumplir`;
        due.push({ userId, key: "pending", m: { title: `🌙 ${title}`, body: names + ".", url: "/habitos", tag: "habits-pending" } });
      }
    }
  }

  const result = [];
  for (const d of due) {
    let delivered = 0;
    if (!dry) {
      // Primero se apunta y luego se manda: si dos ejecuciones coinciden, la segunda choca con el índice único y no repite.
      const ins = await sql`insert into "ReminderLogs" ("UserId", "Key", "Date", "SentAt")
        values (${d.userId}, ${d.key}, ${sql.typed(day, 1114)}, ${sql.typed(new Date(), 1114)}) on conflict do nothing returning "Id"`;
      if (ins.length === 0) continue;
      delivered = await send(d.userId, d.m);
      console.log(`Aviso de hábitos ${d.key} para el usuario ${d.userId}: ${delivered} dispositivos.`);
    }
    result.push({ userId: d.userId, key: d.key, title: d.m.title, body: d.m.body, delivered });
  }
  return result;
}

// ---------------- Recordatorios de Apple ----------------

type Reminder = { Id: number; Key: string; Title: string; Notes: string | null; ListName: string | null; DueDate: Date | null;
  DueTime: string | null; IsCompleted: boolean };
export type SyncItem = { title: string; due: string | null; list: string | null; completed: boolean; created: string | null; notes: string | null };
export class ReminderArgError extends Error {}
const MaxItems = 1000;

export async function listReminders(uid: number) {
  const sync = (await sql<{ LastSyncAt: Date }[]>`select "LastSyncAt" from "ReminderSyncs" where "UserId" = ${uid} limit 1`)[0];
  const items = await sql<Reminder[]>`select * from "AppleReminders" where "UserId" = ${uid}
    order by ("DueDate" is null), "DueDate", "DueTime", "Title"`;
  return {
    lastSyncAt: sync ? sync.LastSyncAt.toISOString().replace(/Z$/, "0000Z") : null,
    items: items.map((r) => ({ id: r.Id, title: r.Title, notes: r.Notes, listName: r.ListName, dueDate: r.DueDate ? fmtDate(r.DueDate) : null,
      dueTime: r.DueTime, isCompleted: r.IsCompleted })),
  };
}

const clean = (s: string | null | undefined, max: number) => {
  const t = s?.trim();
  return t ? (t.length > max ? t.slice(0, max) : t) : null;
};
async function hash(s: string) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(h, (x) => x.toString(16).padStart(2, "0")).join("").slice(0, 40);
}

/** Sustituye los recordatorios del usuario por los recibidos. Devuelve el texto para la notificación del atajo. */
export async function syncReminders(uid: number, incoming: SyncItem[]): Promise<string> {
  if (incoming.length > MaxItems) throw new ReminderArgError(`Demasiados recordatorios (máximo ${MaxItems}).`);
  const now = sql.typed(new Date(), 1114);
  const parsed = new Map<string, { Title: string; Notes: string | null; ListName: string | null; DueDate: Date | null; DueTime: string | null;
    IsCompleted: boolean }>();
  for (const i of incoming) {
    const title = clean(i.title, 300);
    if (title === null) continue;
    const list = clean(i.list, 100);
    const [date, time] = parseDue(i.due);
    const created = clean(i.created, 60);
    const key = await hash(created !== null ? `${created}|${list ?? ""}|${title}` : `${list ?? ""}|${title}|${i.due ?? ""}`);
    parsed.set(key, { Title: title, Notes: clean(i.notes, 1000), ListName: list, DueDate: date, DueTime: time, IsCompleted: i.completed });
  }
  await sql.begin(async (tx) => {
    const keys = [...parsed.keys()];
    if (keys.length) await tx`delete from "AppleReminders" where "UserId" = ${uid} and not ("Key" in ${tx(keys)})`;
    else await tx`delete from "AppleReminders" where "UserId" = ${uid}`;
    const existing = new Set((await tx<{ Key: string }[]>`select "Key" from "AppleReminders" where "UserId" = ${uid}`).map((r) => r.Key));
    for (const [key, r] of parsed) {
      const row = { ...r, DueDate: r.DueDate ? tx.typed(r.DueDate, 1114) : null, SyncedAt: now };
      if (existing.has(key)) await tx`update "AppleReminders" set ${tx(row)} where "UserId" = ${uid} and "Key" = ${key}`;
      else await tx`insert into "AppleReminders" ${tx({ UserId: uid, Key: key, ...row })}`;
    }
    await tx`insert into "ReminderSyncs" ("UserId", "LastSyncAt", "Count") values (${uid}, ${now}, ${parsed.size})
      on conflict ("UserId") do update set "LastSyncAt" = excluded."LastSyncAt", "Count" = excluded."Count"`;
  });

  const t = todayLocal().getTime();
  const pending = [...parsed.values()].filter((r) => !r.IsCompleted);
  const forToday = pending.filter((r) => r.DueDate?.getTime() === t).length;
  const overdue = pending.filter((r) => r.DueDate !== null && r.DueDate.getTime() < t).length;
  let text = `🔔 ${pending.length} ${pending.length === 1 ? "recordatorio pendiente" : "recordatorios pendientes"} en Compás`;
  if (forToday > 0) text += ` · ${forToday} para hoy`;
  if (overdue > 0) text += ` · ${overdue} ${overdue === 1 ? "vencido" : "vencidos"}`;
  return text;
}

const Months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const IsoRx = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
const SlashRx = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[ ,]+(?:a las\s+)?(\d{1,2})[:.](\d{2}))?/;
const WordRx = /^(\d{1,2})\s+(?:de\s+)?([a-záéíóú]+)\.?\s+(?:de\s+)?(\d{4})(?:[ ,]+(?:a las\s+)?(\d{1,2})[:.](\d{2}))?/i;

function safeDate(y: number, mo: number, d: number, h: string | undefined, mi: string | undefined): Date | null {
  const hour = h ? +h % 24 : 0, min = mi ? +mi % 60 : 0;
  if (y < 1 || y > 9999 || mo < 1 || mo > 12 || d < 1) return null;
  const r = new Date(Date.UTC(y, mo - 1, d, hour, min));
  r.setUTCFullYear(y);
  return r.getUTCMonth() === mo - 1 && r.getUTCDate() === d ? r : null;
}

/** Vencimiento: ISO 8601 o el formato en español del iPhone ("12 dic 2026, 9:00", "12/12/2026 9:00"). Las 00:00 = todo el día. */
export function parseDue(raw: string | null | undefined): [Date | null, string | null] {
  raw = raw?.trim();
  if (!raw) return [null, null];
  let local: Date | null, hasTime: boolean;
  const iso = IsoRx.exec(raw);
  if (iso) {
    local = safeDate(+iso[1], +iso[2], +iso[3], iso[4], iso[5]);
    if (local && iso[6]) local = new Date(local.getTime() + +iso[6] * 1000);
    if (local && iso[7] && raw.length > 10) {
      const z = iso[7].toUpperCase();
      const off = z === "Z" ? 0 : (z[0] === "-" ? -1 : 1) * (+z.slice(1, 3) * 60 + +(z.replace(":", "").slice(3, 5) || 0));
      local = toLocal(new Date(local.getTime() - off * 60_000));
    }
    hasTime = raw.length > 10;
  } else {
    const m = SlashRx.exec(raw);
    if (m) {
      let y = +m[3];
      if (y < 100) y += 2000;
      local = safeDate(y, +m[2], +m[1], m[4], m[5]);
      hasTime = !!m[4];
    } else {
      const w = WordRx.exec(raw);
      if (!w) return [null, null];
      const mon = w[2].toLowerCase();
      const idx = Months.findIndex((x) => mon.startsWith(x));
      if (idx < 0) return [null, null];
      local = safeDate(+w[3], idx + 1, +w[1], w[4], w[5]);
      hasTime = !!w[4];
    }
  }
  if (!local) return [null, null];
  const hh = local.getUTCHours(), mm = local.getUTCMinutes();
  const time = hasTime && (hh !== 0 || mm !== 0) ? `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}` : null;
  return [dateOnly(local), time];
}

const isYes = (s: string | null) => ["true", "1", "sí", "si", "yes", "verdadero"].includes(s?.trim().toLowerCase() ?? "");

/** Lee lo que manda el atajo: JSON ({items:[…]}, una lista o {text}) o bloques de texto que empiezan por «@@». */
export function parseBody(body: string): SyncItem[] {
  body = body.trim();
  if (body.startsWith("{") || body.startsWith("[")) {
    const root = JSON.parse(body);
    if (Array.isArray(root)) return root.map(fromJson).filter((x): x is SyncItem => x !== null);
    if (root && typeof root === "object") {
      for (const [k, v] of Object.entries(root)) {
        const name = k.toLowerCase();
        if (["items", "recordatorios", "reminders"].includes(name) && Array.isArray(v)) return v.map(fromJson).filter((x): x is SyncItem => x !== null);
        if (["text", "texto"].includes(name) && typeof v === "string") return parseText(v);
      }
    }
    return [];
  }
  return parseText(body);
}

function fromJson(e: unknown): SyncItem | null {
  if (!e || typeof e !== "object" || Array.isArray(e)) return null;
  const entries = Object.entries(e as Record<string, unknown>);
  const get = (...names: string[]): string | null => {
    const lower = names.map((n) => n.toLowerCase());
    for (const [k, v] of entries) {
      if (!lower.includes(k.toLowerCase())) continue;
      if (typeof v === "string") return v;
      if (typeof v === "boolean") return v ? "true" : "false";
      if (typeof v === "number") return String(v);
      return null;
    }
    return null;
  };
  const title = get("title", "titulo", "título", "name");
  if (!title?.trim()) return null;
  return { title, due: get("due", "vencimiento", "fecha", "dueDate"), list: get("list", "lista"),
    completed: isYes(get("completed", "completado", "isCompleted", "done")), created: get("created", "creado", "creacion", "creación"),
    notes: get("notes", "notas") };
}

export function parseText(text: string): SyncItem[] {
  const list: SyncItem[] = [];
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  let block: string[] | null = null;
  const flush = () => {
    if (block === null) return;
    const b = block;
    const L = (i: number) => (i < b.length ? b[i].trim() : "");
    const title = L(0);
    if (title.length > 0) {
      const notes = b.length > 5 ? b.slice(5).join("\n").trim() : "";
      list.push({ title, due: L(1), list: L(2), completed: isYes(L(3)), created: L(4), notes: notes.length > 0 ? notes : null });
    }
    block = null;
  };
  for (const line of lines) {
    if (line.trim() === "@@") { flush(); block = []; continue; }
    block?.push(line);
  }
  flush();
  return list;
}

export { localNow };
