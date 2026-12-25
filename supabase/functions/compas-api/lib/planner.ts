// Planificador del día (port de PlannerService + HeuristicPlanningEngine de .NET).
import { sql, ts } from "./db.ts";
import { addDays, addMinutes, atTime, dateOnly, diffDays, fmt, fmtDate, localNow } from "./time.ts";

const WORKDAY_START_MIN = 8 * 60, BREAK_AFTER = 90, BREAK_DURATION = 15;
const INT_MAX = 2147483647;
const MAX_SPILL_DAYS = 14, WEEK_DUE_LEAD_DAYS = 2;

type Task = {
  Id: number; Title: string; ProjectId: number | null; ProjectName: string | null; Priority: string;
  EstimatedMinutes: number; DueDate: Date | null; Status: string;
};
type Evt = { Id: number; Title: string; StartTime: Date; EndTime: Date };
type Kind = "Task" | "CalendarEvent" | "Break" | "Free";
type Block = { kind: Kind; start: Date; end: Date; task: Task | null; evt: Evt | null; reason: string };

// ---------------- Motor ----------------

const rank = (p: string) => ({ Urgent: 4, High: 3, Medium: 2, Low: 1 } as Record<string, number>)[p] ?? 2;
const truncMin = (a: Date, b: Date) => Math.trunc((b.getTime() - a.getTime()) / 60_000);

function dueLabel(due: Date | null, now: Date): string | null {
  if (!due) return null;
  const days = diffDays(due, now);
  if (days < 0) return "está vencida";
  if (days === 0) return "vence hoy";
  if (days === 1) return "vence mañana";
  if (days <= 7) return "vence esta semana";
  return "no es urgente todavía";
}

function buildReason(t: Task, available: number, label: string | null, gapEndsAtEvent: boolean) {
  const parts: string[] = [];
  if (label !== null && label !== "no es urgente todavía") parts.push(label);
  else if (t.DueDate === null) parts.push("sin fecha de vencimiento");
  parts.push(({ Urgent: "prioridad urgente", High: "prioridad alta", Low: "prioridad baja" } as Record<string, string>)[t.Priority] ?? "prioridad media");
  parts.push(`${t.EstimatedMinutes} min`);
  if (gapEndsAtEvent) parts.push(`cabe antes de tu próximo evento (${available} min libres)`);
  const text = parts.join(" · ");
  return text[0].toUpperCase() + text.slice(1) + ".";
}

function pickBest(cands: Task[], available: number, budgetLeft: number, now: Date, preferred: number[] | null, gapEndsAtEvent: boolean) {
  const limit = Math.min(available, budgetLeft);
  if (preferred) {
    for (const id of preferred) {
      const chosen = cands.find((t) => t.Id === id);
      if (chosen && chosen.EstimatedMinutes <= limit) return { task: chosen, reason: "Colocada en el orden que has elegido." };
    }
  }
  const best = cands
    .filter((t) => t.EstimatedMinutes <= limit)
    .sort((a, b) =>
      (a.DueDate ? dateOnly(a.DueDate).getTime() : Infinity) - (b.DueDate ? dateOnly(b.DueDate).getTime() : Infinity) ||
      rank(b.Priority) - rank(a.Priority) || a.EstimatedMinutes - b.EstimatedMinutes || a.Id - b.Id)[0];
  return best ? { task: best, reason: buildReason(best, available, dueLabel(best.DueDate, now), gapEndsAtEvent) } : null;
}

function buildPlan(day: Date, events: Evt[], pending: Task[], effectiveStart: Date, budget: number | null, preferred: number[] | null, exactStart: boolean): Block[] {
  const state = { budgetLeft: budget ?? INT_MAX };
  const dayStart = atTime(day, 8, 0), dayEnd = addDays(dateOnly(day), 1);
  let cursor = exactStart || effectiveStart > dayStart ? effectiveStart : dayStart;
  const blocks: Block[] = [];
  const remaining = pending.filter((t) => t.EstimatedMinutes > 0).sort((a, b) => a.Id - b.Id);

  const fillGap = (gapStart: Date, gapEnd: Date, gapEndsAtEvent: boolean) => {
    let c = gapStart, sinceBreak = 0;
    while (c < gapEnd) {
      const available = truncMin(c, gapEnd);
      if (available < 1) break;
      const cand = pickBest(remaining, available, state.budgetLeft, c, preferred, gapEndsAtEvent);
      if (!cand) {
        blocks.push({ kind: "Free", start: c, end: gapEnd, task: null, evt: null,
          reason: state.budgetLeft < available
            ? "Hueco libre: dentro del tiempo que has indicado no cabe ninguna tarea más."
            : "Hueco libre: ninguna tarea pendiente encaja aquí." });
        return;
      }
      const end = addMinutes(c, cand.task.EstimatedMinutes);
      blocks.push({ kind: "Task", start: c, end, task: cand.task, evt: null, reason: cand.reason });
      remaining.splice(remaining.indexOf(cand.task), 1);
      sinceBreak += cand.task.EstimatedMinutes;
      if (state.budgetLeft !== INT_MAX) state.budgetLeft -= cand.task.EstimatedMinutes;
      c = end;
      if (state.budgetLeft > 0 && sinceBreak >= BREAK_AFTER && c < gapEnd) {
        let breakEnd = addMinutes(c, BREAK_DURATION);
        if (breakEnd > gapEnd) breakEnd = gapEnd;
        blocks.push({ kind: "Break", start: c, end: breakEnd, task: null, evt: null, reason: "Descanso recomendado tras un bloque largo de concentración." });
        c = breakEnd;
        sinceBreak = 0;
      }
    }
  };

  const ordered = events.filter((e) => e.EndTime > cursor && e.StartTime < dayEnd).sort((a, b) => a.StartTime.getTime() - b.StartTime.getTime());
  for (const e of ordered) {
    const gapStart = cursor, gapEnd = e.StartTime < dayEnd ? e.StartTime : dayEnd;
    if (gapEnd > gapStart) fillGap(gapStart, gapEnd, true);
    const evStart = e.StartTime > cursor ? e.StartTime : cursor;
    if (e.EndTime > evStart) blocks.push({ kind: "CalendarEvent", start: evStart, end: e.EndTime, task: null, evt: e, reason: "Evento fijo de tu agenda." });
    if (e.EndTime > cursor) cursor = e.EndTime;
  }
  if (cursor < dayEnd) fillGap(cursor, dayEnd, false);
  const last = blocks[blocks.length - 1];
  if (last && last.kind === "Free" && last.end.getTime() === dayEnd.getTime() && state.budgetLeft > 0) blocks.pop();
  return blocks.map((b, i) => [b, i] as const).sort((x, y) => x[0].start.getTime() - y[0].start.getTime() || x[1] - y[1]).map((x) => x[0]);
}

// ---------------- Servicio ----------------

type EntryRow = {
  Id: number; Kind: string; Start: Date; End: Date; Reason: string | null; WasRescheduled: boolean;
  WorkItemId: number | null; CalendarEventId: number | null; TaskTitle: string | null; Priority: string | null;
  ProjectName: string | null; EventTitle: string | null;
};

async function runDto(uid: number, run: { Id: number; PlanDate: string; GeneratedAt: Date }) {
  const rows = await sql<EntryRow[]>`
    select e."Id", e."Kind", e."Start", e."End", e."Reason", e."WasRescheduled", e."WorkItemId", e."CalendarEventId",
           w."Title" as "TaskTitle", w."Priority", p."Name" as "ProjectName", ce."Title" as "EventTitle"
    from "PlanEntries" e
    left join "WorkItems" w on w."Id" = e."WorkItemId" and w."UserId" = ${uid}
    left join "Projects" p on p."Id" = w."ProjectId" and p."UserId" = ${uid}
    left join "CalendarEvents" ce on ce."Id" = e."CalendarEventId" and ce."UserId" = ${uid}
    where e."PlanRunId" = ${run.Id} order by e."Start", e."Id"`;
  const now = localNow();
  const entries = rows.map((e) => ({
    id: e.Id, kind: e.Kind,
    title: e.Kind === "Task" ? e.TaskTitle ?? "Tarea" : e.Kind === "CalendarEvent" ? e.EventTitle ?? "Evento" : e.Kind === "Break" ? "Descanso" : "Hueco libre",
    start: e.Start, end: e.End, projectName: e.ProjectName, priority: e.Priority, reason: e.Reason,
    wasRescheduled: e.WasRescheduled, isCurrent: e.Start <= now && now < e.End,
    workItemId: e.WorkItemId, calendarEventId: e.CalendarEventId,
  }));
  return { date: run.PlanDate, generatedAt: run.GeneratedAt, entries, nowEntry: entries.find((x) => x.isCurrent) ?? null };
}

type LatestRun = { Id: number; PlanDate: string; GeneratedAt: Date };
const latestRun = async (uid: number, day: Date) =>
  (await sql<LatestRun[]>`select "Id", "PlanDate", "GeneratedAt" from "PlanRuns"
                          where "UserId" = ${uid} and "PlanDate" = ${fmtDate(day)}::date order by "GeneratedAt" desc, "Id" desc limit 1`)[0];

type GenOpts = {
  budget?: number | null; preferred?: number[] | null; spill?: boolean; exactStart?: boolean; projectIds?: number[] | null;
  spillDays?: number | null; dueLeadDays?: number | null; spillFromMidnight?: boolean;
};

export async function generate(uid: number, date: Date, effectiveStart: Date, o: GenOpts = {}) {
  const prev = await latestRun(uid, date);
  const prevEntries = prev
    ? await sql<{ WorkItemId: number | null; Start: Date }[]>`select "WorkItemId", "Start" from "PlanEntries" where "PlanRunId" = ${prev.Id}`
    : [];
  const dayStart = dateOnly(date);
  const maxDays = o.spill ? Math.min(Math.max(o.spillDays ?? MAX_SPILL_DAYS, 1), MAX_SPILL_DAYS) : 1;
  const horizonEnd = addDays(dayStart, maxDays);

  const events = await sql<Evt[]>`
    select "Id", "Title", "StartTime", "EndTime" from "CalendarEvents"
    where "UserId" = ${uid} and "StartTime" < ${ts(horizonEnd)} and "EndTime" > ${ts(dayStart)} and not "IsAllDay"
    order by "StartTime", "Id"`;
  const pending = await sql<Task[]>`
    select w."Id", w."Title", w."ProjectId", p."Name" as "ProjectName", w."Priority", w."EstimatedMinutes", w."DueDate", w."Status"
    from "WorkItems" w left join "Projects" p on p."Id" = w."ProjectId" and p."UserId" = ${uid}
    where w."UserId" = ${uid} and w."ParentId" is null and w."Status" in ('Pending', 'Scheduled')
      and coalesce(p."Status", 'Active') <> 'OnHold' order by w."Id"`;

  const blocks: Block[] = [];
  let remaining = o.projectIds && o.projectIds.length ? pending.filter((t) => o.projectIds!.includes(t.ProjectId ?? 0)) : [...pending];
  let budgetLeft = o.budget ?? null;
  let planDay = dayStart, planStart = effectiveStart;

  for (let i = 0; i < maxDays; i++) {
    const day = planDay;
    const cands = o.dueLeadDays == null
      ? remaining
      : remaining.filter((t) => t.DueDate === null || addDays(dateOnly(t.DueDate), -o.dueLeadDays!) <= day);
    const dayBlocks = buildPlan(planDay, events, cands, planStart, budgetLeft, o.preferred ?? null, i === 0 ? !!o.exactStart : !!o.spillFromMidnight);
    blocks.push(...dayBlocks);
    const placed = new Set(dayBlocks.filter((b) => b.kind === "Task" && b.task).map((b) => b.task!));
    if (placed.size === 0 && i > 0 && o.dueLeadDays == null) break;
    remaining = remaining.filter((t) => !placed.has(t));
    if (budgetLeft !== null) {
      budgetLeft -= [...placed].reduce((s, t) => s + t.EstimatedMinutes, 0);
      if (budgetLeft <= 0) break;
    }
    if (!remaining.some((t) => t.EstimatedMinutes > 0)) break;
    planDay = addDays(planDay, 1);
    planStart = planDay;
  }

  const generatedAt = new Date();
  const run = await sql.begin(async (tx) => {
    const [r] = await tx<LatestRun[]>`insert into "PlanRuns" ("PlanDate", "GeneratedAt", "UserId")
      values (${fmtDate(dayStart)}::date, ${ts(generatedAt)}, ${uid}) returning "Id", "PlanDate", "GeneratedAt"`;
    if (blocks.length) {
      const rows = blocks.map((b) => ({
        PlanRunId: r.Id, WorkItemId: b.task?.Id ?? null, CalendarEventId: b.evt?.Id ?? null, Kind: b.kind,
        Start: b.start.toISOString().replace("Z", ""), End: b.end.toISOString().replace("Z", ""), Reason: b.reason,
        WasRescheduled: b.kind === "Task" && !!prev && prevEntries.some((e) => e.WorkItemId === b.task!.Id && e.Start.getTime() !== b.start.getTime()),
      }));
      await tx`insert into "PlanEntries" ${tx(rows)}`;
    }
    // Refleja la asignación en la propia tarea; las programadas que se quedan fuera vuelven a la bandeja.
    const placedTasks = blocks.filter((b) => b.kind === "Task" && b.task);
    for (const b of placedTasks) {
      await tx`update "WorkItems" set "ScheduledStart" = ${ts(b.start)}, "ScheduledEnd" = ${ts(b.end)},
                 "Status" = case when "Status" = 'Pending' then 'Scheduled' else "Status" end
               where "Id" = ${b.task!.Id} and "UserId" = ${uid}`;
    }
    const placedIds = placedTasks.map((b) => b.task!.Id);
    const unplaced = pending.filter((t) => !placedIds.includes(t.Id) && t.Status === "Scheduled").map((t) => t.Id);
    if (unplaced.length) {
      await tx`update "WorkItems" set "Status" = 'Pending', "ScheduledStart" = null, "ScheduledEnd" = null
               where "UserId" = ${uid} and "Id" = any(${unplaced}::int[])`;
    }
    return r;
  });
  return runDto(uid, run);
}

export async function getToday(uid: number) {
  const now = localNow(), today = dateOnly(now);
  const run = await latestRun(uid, today);
  return run ? runDto(uid, run) : generate(uid, today, now);
}

/**
 * Plan de hoy para el widget del iPhone. Solo lee: si hoy aún no se ha organizado, no genera el plan y devuelve los eventos.
 * Incluye lo ya hecho (done) para que el widget sepa cuándo empezó un hueco; los descansos y huecos no se mandan.
 */
export async function widgetPlan(uid: number) {
  const day = dateOnly(localNow());
  const run = await latestRun(uid, day);
  type Row = { Title: string; Start: Date; End: Date; Color: string | null; Status: string | null; IsTask: boolean };
  const rows = run
    ? await sql<Row[]>`
      select coalesce(w."Title", ce."Title") as "Title", e."Start", e."End", p."ColorHex" as "Color", w."Status", w."Id" is not null as "IsTask"
      from "PlanEntries" e
      left join "WorkItems" w on w."Id" = e."WorkItemId" and w."UserId" = ${uid}
      left join "Projects" p on p."Id" = w."ProjectId" and p."UserId" = ${uid}
      left join "CalendarEvents" ce on ce."Id" = e."CalendarEventId" and ce."UserId" = ${uid}
      where e."PlanRunId" = ${run.Id} and e."Start" < ${ts(addDays(day, 1))} and (w."Id" is not null or ce."Id" is not null)
        and coalesce(w."Status", '') <> 'Cancelled'
      order by e."Start", e."Id"`
    : await sql<Row[]>`
      select "Title", "StartTime" as "Start", "EndTime" as "End", null as "Color", null as "Status", false as "IsTask" from "CalendarEvents"
      where "UserId" = ${uid} and "StartTime" < ${ts(addDays(day, 1))} and "EndTime" > ${ts(day)} and not "IsAllDay"
      order by "StartTime", "Id"`;
  // Recordatorios de Apple de hoy y atrasados (los que no tienen fecha no se mandan).
  const reminders = await sql<{ Title: string; DueDate: Date; DueTime: string | null }[]>`
    select "Title", "DueDate", "DueTime" from "AppleReminders"
    where "UserId" = ${uid} and not "IsCompleted" and "DueDate" < ${ts(addDays(day, 1))}
    order by "DueDate", "DueTime", "Title" limit 30`;
  return {
    date: fmtDate(day), planned: !!run,
    reminders: reminders.map((r) => ({ title: r.Title.trim(), date: fmtDate(r.DueDate), time: r.DueTime })),
    items: rows.map((r) => ({
      title: r.Title.trim(), start: fmt(r.Start).slice(0, 16), end: fmt(r.End).slice(0, 16), kind: r.IsTask ? "task" : "event",
      color: r.Color, done: r.Status === "Completed",
    })),
  };
}

export function generateDay(uid: number, date: Date | null, minutes: number | null) {
  const d = date ?? dateOnly(localNow());
  return generate(uid, d, dateOnly(d), { budget: minutes });
}

export function replanFromNow(uid: number, minutes: number | null, projectIds: number[]) {
  const now = localNow();
  return generate(uid, dateOnly(now), now, { budget: minutes, spill: true, exactStart: true, projectIds, spillFromMidnight: true });
}

/** Días que quedan de la semana (lunes a domingo) contando hoy: lunes = 7 … domingo = 1. */
const daysLeftInWeek = (d: Date) => 7 - ((d.getUTCDay() + 6) % 7);

export function planWeek(uid: number, projectIds: number[]) {
  const now = localNow(), today = dateOnly(now);
  return generate(uid, today, now, { spill: true, exactStart: true, projectIds, spillDays: daysLeftInWeek(today), dueLeadDays: WEEK_DUE_LEAD_DAYS });
}

export async function reorderToday(uid: number, ids: number[], minutes: number | null, projectIds: number[]) {
  const now = localNow(), today = dateOnly(now);
  const run = await latestRun(uid, today);
  let firstStart: Date | null = null, lastStart: Date | null = null, fromMidnight = false;
  if (run) {
    const starts = await sql<{ Start: Date }[]>`select "Start" from "PlanEntries" where "PlanRunId" = ${run.Id}`;
    for (const { Start } of starts) {
      if (!firstStart || Start < firstStart) firstStart = Start;
      if (!lastStart || Start > lastStart) lastStart = Start;
    }
    fromMidnight = starts.some((e) => dateOnly(e.Start) > today && e.Start.getTime() === dateOnly(e.Start).getTime());
  }
  const spill = lastStart !== null && dateOnly(lastStart) > today;
  const left = daysLeftInWeek(today);
  const spillDays = spill && dateOnly(lastStart!) < addDays(today, left) ? left : null;
  return generate(uid, today, firstStart ?? now, {
    budget: minutes, preferred: ids, spill, exactStart: true, projectIds, spillDays, spillFromMidnight: spill && fromMidnight,
  });
}

export async function clearScheduled(uid: number) {
  await sql`update "WorkItems" set "Status" = 'Pending', "ScheduledStart" = null, "ScheduledEnd" = null
            where "UserId" = ${uid} and "Status" in ('Scheduled', 'InProgress')`;
  const [run] = await sql<LatestRun[]>`insert into "PlanRuns" ("PlanDate", "GeneratedAt", "UserId")
    values (${fmtDate(dateOnly(localNow()))}::date, ${ts(new Date())}, ${uid}) returning "Id", "PlanDate", "GeneratedAt"`;
  return runDto(uid, run);
}

