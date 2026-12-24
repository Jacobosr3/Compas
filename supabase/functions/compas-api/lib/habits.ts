// Hábitos y objetivos (port de HabitService y GoalService de .NET).
import { sql, ts } from "./db.ts";
import { addDays, addMonths, fmtDate, today } from "./time.ts";
import { tryParseDate } from "./finance.ts";

export class ArgError extends Error {}
const arg = (m: string) => new ArgError(m);
const D = (d: Date) => fmtDate(d);
const key = (d: Date) => d.getTime();

export const Kinds = ["build", "quit"];
export const Times = ["any", "morning", "afternoon", "night"];
export const Periods = ["week", "month", "year"];

export type Habit = {
  Id: number; UserId: number; Name: string; Emoji: string; Color: string; Kind: string; Category: string | null; Target: number;
  Unit: string | null; Step: number; TimeOfDay: string; DaysMask: number; Reminders: string | null; SortOrder: number;
  IsArchived: boolean; StartDate: Date; CreatedAt: Date;
};

/** Lunes = 0 … domingo = 6. */
const dowMon = (d: Date) => (d.getUTCDay() + 6) % 7;
export const weekStart = (d: Date) => addDays(d, -dowMon(d));
export const reminderTimes = (h: Habit) => !h.Reminders?.trim() ? [] : h.Reminders.split(",").map((s) => s.trim()).filter(Boolean);
export const scheduled = (h: Habit, d: Date) => d >= h.StartDate && (h.DaysMask & (1 << dowMon(d))) !== 0;
export const done = (h: Habit, count: number) => h.Kind === "quit" ? count <= h.Target : count >= h.Target;

function normalizeReminders(times: string[] | null): string | null {
  if (times === null) return null;
  const list: string[] = [];
  for (const t of times) {
    if (t === null || !String(t).trim()) continue;
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(t).trim());
    const ok = m && (m[1].length === 2 || m[1].length === 1) && +m[1] < 24 && +m[2] < 60;
    if (!ok) throw arg(`Hora de alarma no válida: «${t}».`);
    const v = `${m![1].padStart(2, "0")}:${m![2]}`;
    if (!list.includes(v)) list.push(v);
  }
  if (list.length > 5) throw arg("Como mucho 5 alarmas por hábito.");
  list.sort();
  return list.length === 0 ? null : list.join(",");
}

export function streak(h: Habit, counts: Map<number, number>, t: Date): number {
  let s = 0;
  for (let d = t; d >= h.StartDate; d = addDays(d, -1)) {
    if (!scheduled(h, d)) continue;
    const c = counts.get(key(d)) ?? 0;
    if (done(h, c)) s++;
    else if (key(d) === key(t)) continue;
    else break;
  }
  return s;
}

async function countsSince(habits: Habit[]): Promise<Map<number, Map<number, number>>> {
  const out = new Map<number, Map<number, number>>();
  if (habits.length === 0) return out;
  const ids = habits.map((h) => h.Id);
  const from = new Date(Math.min(...habits.map((h) => h.StartDate.getTime())));
  const logs = await sql<{ HabitId: number; Date: Date; Count: number }[]>`
    select "HabitId", "Date", "Count" from "HabitLogs" where "HabitId" in ${sql(ids)} and "Date" >= ${ts(from)}`;
  for (const l of logs) {
    if (!out.has(l.HabitId)) out.set(l.HabitId, new Map());
    out.get(l.HabitId)!.set(key(l.Date), l.Count);
  }
  return out;
}

const activeHabits = (uid: number) => sql<Habit[]>`
  select * from "Habits" where "UserId" = ${uid} and not "IsArchived" order by "SortOrder", "Id"`;

export async function week(uid: number, anyDay: Date) {
  const t = today();
  const start = weekStart(anyDay);
  const end = addDays(start, 6);
  const habits = await activeHabits(uid);
  const all = await countsSince(habits);
  const ids = habits.map((h) => h.Id);
  const notes = new Map<number, Record<string, string>>();
  if (ids.length) {
    const rows = await sql<{ HabitId: number; Date: Date; Note: string }[]>`
      select "HabitId", "Date", "Note" from "HabitLogs" where "HabitId" in ${sql(ids)} and "Date" >= ${ts(start)} and "Date" <= ${ts(end)}
        and "Note" is not null and "Note" <> '' order by "Id"`;
    for (const r of rows) {
      if (!notes.has(r.HabitId)) notes.set(r.HabitId, {});
      notes.get(r.HabitId)![D(r.Date)] = r.Note;
    }
  }
  const dtos = habits.map((h) => {
    const counts = all.get(h.Id) ?? new Map();
    const wk: Record<string, number> = {};
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const c = counts.get(key(d));
      if (c !== undefined && c !== 0) wk[D(d)] = c;
    }
    return {
      id: h.Id, name: h.Name, emoji: h.Emoji, color: h.Color, kind: h.Kind, category: h.Category, target: h.Target, unit: h.Unit,
      step: h.Step, timeOfDay: h.TimeOfDay, daysMask: h.DaysMask, sortOrder: h.SortOrder, startDate: D(h.StartDate),
      streak: streak(h, counts, t), counts: wk, notes: notes.get(h.Id) ?? {}, reminders: reminderTimes(h),
    };
  });
  const days = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const due = habits.filter((h) => scheduled(h, d));
    const n = d > t ? 0 : due.filter((h) => done(h, all.get(h.Id)?.get(key(d)) ?? 0)).length;
    days.push({ date: D(d), total: due.length, done: n });
  }
  return { start: D(start), today: D(t), days, habits: dtos };
}

export type HabitIn = {
  name: string; emoji: string | null; color: string | null; kind: string | null; category: string | null; target: number;
  unit: string | null; step: number | null; timeOfDay: string | null; daysMask: number | null; startDate: string | null; reminders: string[] | null;
};
const blank = (s: string | null | undefined) => s === null || s === undefined || s.trim() === "";

function apply(h: Partial<Habit>, i: HabitIn) {
  const name = (i.name ?? "").trim();
  if (name.length === 0 || name.length > 60) throw arg("El nombre es obligatorio (máximo 60 caracteres).");
  const kind = blank(i.kind) ? "build" : i.kind!.trim();
  if (!Kinds.includes(kind)) throw arg("Tipo no válido: construir o dejar.");
  const min = kind === "quit" ? 0 : 1;
  if (i.target < min || i.target > 100000) throw arg(kind === "quit" ? "El límite debe estar entre 0 y 100000." : "El objetivo debe estar entre 1 y 100000.");
  const step = i.step ?? 1;
  if (step < 1 || step > 100000) throw arg("Lo que suma cada vez debe estar entre 1 y 100000.");
  const time = blank(i.timeOfDay) ? "any" : i.timeOfDay!.trim();
  if (!Times.includes(time)) throw arg("Momento del día no válido.");
  const mask = i.daysMask ?? 127;
  if (mask < 1 || mask > 127) throw arg("Elige al menos un día de la semana.");
  const color = blank(i.color) ? "#2f3a4a" : i.color!.trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw arg("Color no válido.");
  const emoji = blank(i.emoji) ? "✅" : i.emoji!.trim();
  if (emoji.length > 16) throw arg("Usa un solo emoji.");
  const cat = blank(i.category) ? null : i.category!.trim();
  if (cat && cat.length > 30) throw arg("La categoría tiene un máximo de 30 caracteres.");
  const unit = blank(i.unit) ? null : i.unit!.trim();
  if (unit && unit.length > 12) throw arg("La unidad tiene un máximo de 12 caracteres.");
  if (!blank(i.startDate)) {
    const sd = tryParseDate(i.startDate);
    if (!sd) throw arg("Fecha de inicio no válida.");
    if (sd > today()) throw arg("La fecha de inicio no puede ser futura.");
    h.StartDate = sd;
  }
  h.Reminders = i.reminders === null ? h.Reminders ?? null : normalizeReminders(i.reminders);
  Object.assign(h, { Name: name, Kind: kind, Target: i.target, Step: step, TimeOfDay: time, DaysMask: mask, Color: color.toLowerCase(),
    Emoji: emoji, Category: cat, Unit: unit });
  return h;
}
const cols = ["Name", "Kind", "Target", "Step", "TimeOfDay", "DaysMask", "Color", "Emoji", "Category", "Unit", "Reminders"] as const;

export async function createHabit(uid: number, i: HabitIn): Promise<number> {
  const h = apply({ StartDate: today() }, i);
  const [{ m }] = await sql<{ m: number | null }[]>`select max("SortOrder") m from "Habits" where "UserId" = ${uid}`;
  const row = { UserId: uid, ...Object.fromEntries(cols.map((c) => [c, h[c]])), StartDate: ts(h.StartDate!), SortOrder: (m ?? 0) + 1,
    IsArchived: false, CreatedAt: ts(new Date()) };
  const [{ Id }] = await sql<{ Id: number }[]>`insert into "Habits" ${sql(row)} returning "Id"`;
  return Id;
}
const getHabit = async (uid: number, id: number) =>
  (await sql<Habit[]>`select * from "Habits" where "UserId" = ${uid} and "Id" = ${id}`)[0];

export async function updateHabit(uid: number, id: number, i: HabitIn): Promise<boolean> {
  const h = await getHabit(uid, id);
  if (!h) return false;
  apply(h, i);
  const row = { ...Object.fromEntries(cols.map((c) => [c, h[c]])), StartDate: ts(h.StartDate) };
  await sql`update "Habits" set ${sql(row)} where "Id" = ${id}`;
  return true;
}
export async function deleteHabit(uid: number, id: number): Promise<boolean> {
  const h = await getHabit(uid, id);
  if (!h) return false;
  await sql.begin(async (tx) => {
    await tx`delete from "HabitLogs" where "UserId" = ${uid} and "HabitId" = ${id}`;
    await tx`delete from "Habits" where "Id" = ${id}`;
  });
  return true;
}
export async function reorderHabits(uid: number, ids: number[]) {
  const habits = ids.length ? await sql<{ Id: number }[]>`select "Id" from "Habits" where "UserId" = ${uid} and "Id" in ${sql(ids)}` : [];
  for (const h of habits) await sql`update "Habits" set "SortOrder" = ${ids.indexOf(h.Id) + 1} where "Id" = ${h.Id}`;
}

async function upsertLog(uid: number, habitId: number, date: Date) {
  const found = (await sql<{ Id: number; Count: number; Note: string | null }[]>`
    select "Id", "Count", "Note" from "HabitLogs" where "UserId" = ${uid} and "HabitId" = ${habitId} and "Date" = ${ts(date)}`)[0];
  return found ?? null;
}

export async function logHabit(uid: number, id: number, i: { date: string | null; count: number | null; note: string | null }): Promise<boolean> {
  const h = await getHabit(uid, id);
  if (!h) return false;
  const date = tryParseDate(i.date);
  if (!date) throw arg("'date' debe ser yyyy-MM-dd.");
  if (date > today()) throw arg("No se pueden apuntar días futuros.");
  if (i.count !== null && (i.count < 0 || i.count > 1_000_000)) throw arg("Contador no válido.");
  const note = i.note?.trim() ?? null;
  if (note !== null && note.length > 500) throw arg("La nota tiene un máximo de 500 caracteres.");
  if (date < h.StartDate) await sql`update "Habits" set "StartDate" = ${ts(date)} where "Id" = ${id}`;
  const log = await upsertLog(uid, id, date);
  const count = i.count ?? log?.Count ?? 0;
  const newNote = i.note !== null ? (note ? note : null) : log?.Note ?? null;
  if (log) await sql`update "HabitLogs" set "Count" = ${count}, "Note" = ${newNote}, "UpdatedAt" = ${ts(new Date())} where "Id" = ${log.Id}`;
  else await sql`insert into "HabitLogs" ${sql({ UserId: uid, HabitId: id, Date: ts(date), Count: count, Note: newNote, UpdatedAt: ts(new Date()) })}`;
  return true;
}

export async function stats(uid: number, id: number) {
  const h = await getHabit(uid, id);
  if (!h) return null;
  const t = today();
  const counts = (await countsSince([h])).get(h.Id) ?? new Map<number, number>();
  const c = (d: Date) => counts.get(key(d)) ?? 0;
  let best = 0, run = 0, doneDays = 0;
  for (let d = h.StartDate; d <= t; d = addDays(d, 1)) {
    if (!scheduled(h, d)) continue;
    if (done(h, c(d))) { run++; doneDays++; best = Math.max(best, run); }
    else if (key(d) !== key(t)) run = 0;
  }
  let sched30 = 0, done30 = 0;
  for (let d = addDays(t, -29); d <= t; d = addDays(d, 1)) {
    if (!scheduled(h, d)) continue;
    sched30++;
    if (done(h, c(d))) done30++;
  }
  const last35 = [];
  for (let d = addDays(t, -34); d <= t; d = addDays(d, 1)) {
    const s = scheduled(h, d);
    last35.push({ date: D(d), count: c(d), scheduled: s, done: s && done(h, c(d)) });
  }
  return { currentStreak: streak(h, counts, t), bestStreak: best, daysDone: doneDays, daysScheduled30: sched30, daysDone30: done30, last35 };
}

const norm = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/\p{Mn}/gu, "");

export async function habitNames(uid: number) {
  return (await activeHabits(uid)).map((h) => h.Name);
}

export async function quickAdd(uid: number, name: string | null, amount: number | null): Promise<string> {
  if (name === null || !name.trim()) throw arg("Falta el hábito (campo habit).");
  const habits = await sql<Habit[]>`select * from "Habits" where "UserId" = ${uid} and not "IsArchived" order by "SortOrder", "Id"`;
  const n = norm(name);
  let h = habits.find((x) => norm(x.Name) === n);
  if (!h) {
    const partial = habits.filter((x) => norm(x.Name).includes(n));
    if (partial.length === 1) h = partial[0];
    else if (partial.length > 1) throw arg(`«${name}» coincide con varios hábitos: ${partial.map((x) => x.Name).join(", ")}.`);
    else throw arg(`No hay ningún hábito llamado «${name}».`);
  }
  const add = amount ?? h.Step;
  if (add === 0) throw arg("La cantidad no puede ser 0.");
  if (Math.abs(add) > 1_000_000) throw arg("Cantidad no válida.");
  const t = today();
  const log = await upsertLog(uid, h.Id, t);
  const count = Math.max(0, (log?.Count ?? 0) + add);
  if (log) await sql`update "HabitLogs" set "Count" = ${count}, "UpdatedAt" = ${ts(new Date())} where "Id" = ${log.Id}`;
  else await sql`insert into "HabitLogs" ${sql({ UserId: uid, HabitId: h.Id, Date: ts(t), Count: count, Note: null, UpdatedAt: ts(new Date()) })}`;
  if (t < h.StartDate) await sql`update "Habits" set "StartDate" = ${ts(t)} where "Id" = ${h.Id}`;
  const unit = h.Unit === null ? "" : " " + h.Unit;
  const sign = add > 0 ? "+" : "−";
  const state = h.Kind === "quit"
    ? count > h.Target ? " · te has pasado del máximo" : ""
    : count >= h.Target ? " · ¡cumplido!" : ` · faltan ${h.Target - count}${unit}`;
  return `${h.Emoji} ${h.Name}: ${sign}${Math.abs(add)}${unit} → ${count}/${h.Target}${unit}${state}`;
}

// ---------------- objetivos ----------------

export function periodStart(period: string, d: Date): Date {
  if (period === "month") return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  if (period === "year") return new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return weekStart(d);
}
export const nextStart = (period: string, start: Date) =>
  period === "month" ? addMonths(start, 1) : period === "year" ? addMonths(start, 12) : addDays(start, 7);

type Goal = { Id: number; Title: string; Emoji: string; Period: string; Recurring: boolean; StartPeriod: Date; HabitId: number | null;
  ThresholdPct: number; Target: number; Unit: string | null; SortOrder: number };

export async function goalPeriod(uid: number, period: string, anyDay: Date) {
  if (!Periods.includes(period)) period = "week";
  const start = periodStart(period, anyDay);
  const end = addDays(nextStart(period, start), -1);
  const t = today();
  const goals = await sql<Goal[]>`select * from "Goals" where "UserId" = ${uid} and "Period" = ${period}
    and (case when "Recurring" then "StartPeriod" <= ${ts(start)} else "StartPeriod" = ${ts(start)} end) order by "SortOrder", "Id"`;
  const habitIds = [...new Set(goals.filter((g) => g.HabitId !== null).map((g) => g.HabitId!))];
  const habits = new Map<number, Habit>();
  const logs: { HabitId: number; Date: Date; Count: number }[] = [];
  if (habitIds.length) {
    for (const h of await sql<Habit[]>`select * from "Habits" where "UserId" = ${uid} and "Id" in ${sql(habitIds)}`) habits.set(h.Id, h);
    logs.push(...await sql<typeof logs>`select "HabitId", "Date", "Count" from "HabitLogs" where "UserId" = ${uid}
      and "HabitId" in ${sql(habitIds)} and "Date" >= ${ts(start)} and "Date" <= ${ts(end)}`);
  }
  const entries = new Map<number, number>();
  if (goals.length) {
    for (const e of await sql<{ GoalId: number; Value: number }[]>`select "GoalId", "Value" from "GoalEntries" where "UserId" = ${uid}
      and "GoalId" in ${sql(goals.map((g) => g.Id))} and "PeriodStart" = ${ts(start)}`) entries.set(e.GoalId, e.Value);
  }
  const list = goals.map((g) => {
    const base = { id: g.Id, title: g.Title, emoji: g.Emoji, period: g.Period, recurring: g.Recurring, startPeriod: D(g.StartPeriod) };
    const h = g.HabitId !== null ? habits.get(g.HabitId) : undefined;
    if (h) {
      const counts = new Map(logs.filter((l) => l.HabitId === h.Id).map((l) => [key(l.Date), l.Count]));
      let planned = 0, ok = 0, open = 0;
      for (let d = start; d <= end; d = addDays(d, 1)) {
        if (!scheduled(h, d)) continue;
        planned++;
        if (d > t) { open++; continue; }
        if (done(h, counts.get(key(d)) ?? 0)) ok++;
        else if (key(d) === key(t)) open++;
      }
      const needed = planned === 0 ? 0 : Math.ceil(planned * g.ThresholdPct / 100);
      const isDone = planned > 0 && ok >= needed;
      const failed = !isDone && (planned === 0 ? end < t : ok + open < needed);
      return { ...base, habitId: h.Id, habitName: h.Name, habitEmoji: h.Emoji, habitColor: h.Color, thresholdPct: g.ThresholdPct,
        target: needed, unit: "días", value: ok, planned, done: isDone, failed };
    }
    const value = entries.get(g.Id) ?? 0;
    const isDone = value >= g.Target;
    return { ...base, habitId: null, habitName: null, habitEmoji: null, habitColor: null, thresholdPct: g.ThresholdPct, target: g.Target,
      unit: g.Unit, value, planned: 0, done: isDone, failed: !isDone && end < t };
  });
  return { period, start: D(start), end: D(end), today: D(t), goals: list };
}

export type GoalIn = { title: string; emoji: string | null; period: string | null; recurring: boolean; startDate: string | null;
  habitId: number | null; thresholdPct: number | null; target: number | null; unit: string | null };

async function applyGoal(uid: number, g: Partial<Goal>, i: GoalIn) {
  const title = i.title?.trim() ?? "";
  if (title.length === 0) throw arg("Ponle un nombre al objetivo.");
  if (title.length > 80) throw arg("El nombre es demasiado largo (máximo 80).");
  g.Title = title;
  g.Emoji = blank(i.emoji) ? "🎯" : i.emoji!.trim().slice(0, 16);
  const period = i.period ?? g.Period ?? "week";
  if (!Periods.includes(period)) throw arg("El periodo debe ser week, month o year.");
  g.Period = period;
  g.Recurring = i.recurring;
  let day = today();
  if (i.startDate) {
    const d = tryParseDate(i.startDate);
    if (!d) throw arg("La fecha debe ser yyyy-MM-dd.");
    day = d;
  }
  g.StartPeriod = periodStart(period, day);
  if (i.habitId !== null) {
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int n from "Habits" where "UserId" = ${uid} and "Id" = ${i.habitId}`;
    if (!n) throw arg("Ese hábito no existe.");
    const pct = i.thresholdPct ?? 80;
    if (pct < 1 || pct > 100) throw arg("El porcentaje debe estar entre 1 y 100.");
    Object.assign(g, { HabitId: i.habitId, ThresholdPct: pct, Target: 1, Unit: null });
  } else {
    const target = i.target ?? 1;
    if (target < 1 || target > 1_000_000) throw arg("La meta debe ser un número entre 1 y 1.000.000.");
    const unit = i.unit?.trim();
    Object.assign(g, { HabitId: null, Target: target, Unit: unit ? unit.slice(0, 12) : null });
  }
  g.ThresholdPct ??= 80;
  return g;
}
const goalRow = (g: Partial<Goal>) => ({ Title: g.Title, Emoji: g.Emoji, Period: g.Period, Recurring: g.Recurring, StartPeriod: ts(g.StartPeriod!),
  HabitId: g.HabitId ?? null, ThresholdPct: g.ThresholdPct, Target: g.Target, Unit: g.Unit ?? null });

export async function createGoal(uid: number, i: GoalIn): Promise<number> {
  const g = await applyGoal(uid, {}, i);
  const [{ m }] = await sql<{ m: number | null }[]>`select max("SortOrder") m from "Goals" where "UserId" = ${uid}`;
  const [{ Id }] = await sql<{ Id: number }[]>`insert into "Goals" ${sql({ UserId: uid, ...goalRow(g), SortOrder: (m ?? 0) + 1,
    CreatedAt: ts(new Date()) })} returning "Id"`;
  return Id;
}
const getGoal = async (uid: number, id: number) => (await sql<Goal[]>`select * from "Goals" where "UserId" = ${uid} and "Id" = ${id}`)[0];
export async function updateGoal(uid: number, id: number, i: GoalIn): Promise<boolean> {
  const g = await getGoal(uid, id);
  if (!g) return false;
  await applyGoal(uid, g, i);
  await sql`update "Goals" set ${sql(goalRow(g))} where "Id" = ${id}`;
  return true;
}
export async function deleteGoal(uid: number, id: number): Promise<boolean> {
  const g = await getGoal(uid, id);
  if (!g) return false;
  await sql`delete from "Goals" where "Id" = ${id}`;
  return true;
}
export async function setGoalValue(uid: number, id: number, i: { date: string | null; value: number }): Promise<boolean> {
  const g = await getGoal(uid, id);
  if (!g) return false;
  if (g.HabitId !== null) throw arg("Este objetivo va con su hábito: se completa solo.");
  const d = tryParseDate(i.date);
  if (!d) throw arg("La fecha debe ser yyyy-MM-dd.");
  const start = periodStart(g.Period, d);
  const value = Math.min(1_000_000, Math.max(0, i.value));
  const e = (await sql<{ Id: number }[]>`select "Id" from "GoalEntries" where "UserId" = ${uid} and "GoalId" = ${id} and "PeriodStart" = ${ts(start)}`)[0];
  if (e) await sql`update "GoalEntries" set "Value" = ${value}, "UpdatedAt" = ${ts(new Date())} where "Id" = ${e.Id}`;
  else await sql`insert into "GoalEntries" ${sql({ UserId: uid, GoalId: id, PeriodStart: ts(start), Value: value, UpdatedAt: ts(new Date()) })}`;
  return true;
}
