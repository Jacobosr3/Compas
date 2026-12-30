// Perfil, comidas, objetivos de nutrición, otros entrenamientos, pasos, sesiones de pesas y tokens
// (port de ProfileService, MealService, ActivityService, WorkoutService y ApiTokenService de .NET).
import { analyzeSoon } from "./mealRoutine.ts";
import { Buffer } from "node:buffer";
import { sql, ts, tsn } from "./db.ts";
import { addDays, fmt, fmtDate, today } from "./time.ts";
import { round } from "./util.ts";
import { tryParseDate } from "./finance.ts";
import { type Evt, GoogleError, pushDelete, pushNewEvent, pushUpdate, trySyncIfStale } from "./google.ts";
import { ExpensePrefix, McpPrefix, QuickPrefix, sha256Hex } from "./auth.ts";

export class ArgError extends Error {}
const arg = (m: string) => new ArgError(m);
const D = (d: Date | null | undefined) => (d ? fmtDate(d) : null);
const utcDate = () => { const n = new Date(); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate())); };
const key = (d: Date) => d.getTime();
const blank = (s: string | null | undefined) => s === null || s === undefined || s.trim() === "";

function parseDate(text: string | null | undefined, field: string): Date {
  return tryParseDate(text) ?? (() => { throw arg(`'${field}' debe tener el formato yyyy-MM-dd.`); })();
}
function checkRange(v: number | null | undefined, min: number, max: number, field: string) {
  if (v !== null && v !== undefined && (Number.isNaN(v) || v < min || v > max)) throw arg(`'${field}' debe estar entre ${min} y ${max}.`);
}
/** "HH:mm" exacto (00:00-23:59). */
export function tryParseTime(text: string | null | undefined): string | null {
  if (typeof text !== "string") return null;
  const m = /^(\d{2}):(\d{2})$/.exec(text);
  return m && +m[1] < 24 && +m[2] < 60 ? text : null;
}
/** Número con punto de miles: 12.345. */
const thousands = (n: number) => Math.trunc(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");

// ---------------- Perfil ----------------

type Profile = {
  Id: number; HeightCm: number | null; BirthDate: Date | null; Sex: string | null; ActivityLevel: string | null; Phase: string;
  PhaseStartDate: Date | null; TargetWeightKg: number | null; TargetDate: Date | null; Notes: string | null;
  ProteinTargetG: number | null; CarbsTargetG: number | null; FatTargetG: number | null;
};
const emptyProfile = (): Profile => ({ Id: 0, HeightCm: null, BirthDate: null, Sex: null, ActivityLevel: null, Phase: "Maintenance",
  PhaseStartDate: null, TargetWeightKg: null, TargetDate: null, Notes: null, ProteinTargetG: null, CarbsTargetG: null, FatTargetG: null });
const getProfile = async (uid: number) => (await sql<Profile[]>`select * from "UserProfiles" where "UserId" = ${uid} order by "Id" limit 1`)[0];

const profileDto = (p: Profile) => ({ heightCm: p.HeightCm, birthDate: D(p.BirthDate), sex: p.Sex, activityLevel: p.ActivityLevel, phase: p.Phase,
  phaseStartDate: D(p.PhaseStartDate), targetWeightKg: p.TargetWeightKg, targetDate: D(p.TargetDate), notes: p.Notes });
type Measurement = { Id: number; Date: Date; WeightKg: number | null; BodyFatPct: number | null; WaistCm: number | null; ChestCm: number | null;
  HipCm: number | null; ArmCm: number | null; ThighCm: number | null; Notes: string | null };
const measurementDto = (m: Measurement) => ({ id: m.Id, date: D(m.Date), weightKg: m.WeightKg, bodyFatPct: m.BodyFatPct, waistCm: m.WaistCm,
  chestCm: m.ChestCm, hipCm: m.HipCm, armCm: m.ArmCm, thighCm: m.ThighCm, notes: m.Notes });
type LiftGoal = { Id: number; ExerciseName: string; HevyExerciseTemplateId: string | null; TargetWeightKg: number; TargetReps: number;
  TargetDate: Date | null; Notes: string | null; Achieved: boolean };
const liftGoalDto = (g: LiftGoal) => ({ id: g.Id, exerciseName: g.ExerciseName, hevyExerciseTemplateId: g.HevyExerciseTemplateId,
  targetWeightKg: g.TargetWeightKg, targetReps: g.TargetReps, targetDate: D(g.TargetDate), notes: g.Notes, achieved: g.Achieved });
type Slot = { Id: number; DayOfWeek: number; StartTime: string; DurationMinutes: number; Label: string | null };
const slotDto = (t: Slot) => ({ id: t.Id, dayOfWeek: t.DayOfWeek, startTime: t.StartTime, durationMinutes: t.DurationMinutes, label: t.Label });
type Rule = { Id: number; ExerciseName: string; RepMin: number; RepMax: number; IncrementKg: number; Notes: string | null };
const ruleDto = (r: Rule) => ({ id: r.Id, exerciseName: r.ExerciseName, repMin: r.RepMin, repMax: r.RepMax, incrementKg: r.IncrementKg, notes: r.Notes });
const cmpOrd = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export async function getProfileOverview(uid: number, measurementCount: number) {
  const p = (await getProfile(uid)) ?? emptyProfile();
  const n = Math.min(200, Math.max(1, measurementCount));
  const ms = await sql<Measurement[]>`select * from "BodyMeasurements" where "UserId" = ${uid} order by "Date" desc limit ${n}`;
  const goals = await sql<LiftGoal[]>`select * from "LiftGoals" where "UserId" = ${uid} order by "ExerciseName"`;
  const slots = await sql<Slot[]>`select * from "TrainingSlots" where "UserId" = ${uid} order by "DayOfWeek", "StartTime"`;
  const rules = await sql<Rule[]>`select * from "ExerciseRules" where "UserId" = ${uid} order by "ExerciseName"`;
  return { profile: profileDto(p), measurements: ms.map(measurementDto), liftGoals: goals.map(liftGoalDto), trainingSlots: slots.map(slotDto),
    exerciseRules: rules.map(ruleDto) };
}

const Sexes = ["male", "female"];
const ActivityLevels = ["sedentary", "light", "moderate", "active", "very_active"];
const Phases = ["Bulk", "Maintenance", "Cut"];
export type ProfileIn = { heightCm: number | null; birthDate: string | null; sex: string | null; activityLevel: string | null; phase: string | null;
  phaseStartDate: string | null; targetWeightKg: number | null; targetDate: string | null; notes: string | null };

function parsePhase(v: string): string | null {
  const t = v.trim();
  if (/^-?\d+$/.test(t)) { const i = Number(t); return i >= 0 && i < Phases.length ? Phases[i] : null; }
  return Phases.find((p) => p.toLowerCase() === t.toLowerCase()) ?? null;
}

const profileCols = ["HeightCm", "BirthDate", "Sex", "ActivityLevel", "Phase", "PhaseStartDate", "TargetWeightKg", "TargetDate", "Notes",
  "ProteinTargetG", "CarbsTargetG", "FatTargetG"] as const;
async function saveProfile(uid: number, p: Profile, isNew: boolean) {
  const row: Record<string, unknown> = Object.fromEntries(profileCols.map((c) => [c, p[c] instanceof Date ? ts(p[c] as Date) : p[c]]));
  row.UpdatedAt = ts(new Date());
  if (isNew) await sql`insert into "UserProfiles" ${sql({ UserId: uid, ...row })}`;
  else await sql`update "UserProfiles" set ${sql(row)} where "Id" = ${p.Id}`;
}

export async function updateProfile(uid: number, i: ProfileIn) {
  checkRange(i.heightCm, 50, 260, "heightCm");
  checkRange(i.targetWeightKg, 25, 400, "targetWeightKg");
  if (i.sex && !Sexes.includes(i.sex)) throw arg("'sex' debe ser male o female.");
  if (i.activityLevel && !ActivityLevels.includes(i.activityLevel)) throw arg("'activityLevel' debe ser sedentary, light, moderate, active o very_active.");
  let phase: string | null = null;
  if (i.phase) {
    phase = parsePhase(i.phase);
    if (!phase) throw arg("'phase' debe ser Bulk, Maintenance o Cut.");
  }
  const found = await getProfile(uid);
  const p = found ?? emptyProfile();
  if (i.heightCm !== null) p.HeightCm = i.heightCm;
  if (i.birthDate) p.BirthDate = parseDate(i.birthDate, "birthDate");
  if (i.sex) p.Sex = i.sex;
  if (i.activityLevel) p.ActivityLevel = i.activityLevel;
  if (i.targetWeightKg !== null) p.TargetWeightKg = i.targetWeightKg;
  if (i.targetDate) p.TargetDate = parseDate(i.targetDate, "targetDate");
  if (i.notes !== null) p.Notes = i.notes;
  if (i.phaseStartDate) p.PhaseStartDate = parseDate(i.phaseStartDate, "phaseStartDate");
  if (phase) {
    if (phase !== p.Phase && !i.phaseStartDate) p.PhaseStartDate = utcDate();
    p.Phase = phase;
  }
  await saveProfile(uid, p, !found);
  return profileDto(p);
}

export type MeasurementIn = { date: string; weightKg: number | null; bodyFatPct: number | null; waistCm: number | null; chestCm: number | null;
  hipCm: number | null; armCm: number | null; thighCm: number | null; notes: string | null };
const measureFields = [["waistCm", "WaistCm"], ["chestCm", "ChestCm"], ["hipCm", "HipCm"], ["armCm", "ArmCm"], ["thighCm", "ThighCm"]] as const;

export async function logMeasurement(uid: number, i: MeasurementIn) {
  const date = parseDate(i.date, "date");
  checkRange(i.weightKg, 25, 400, "weightKg");
  checkRange(i.bodyFatPct, 1, 70, "bodyFatPct");
  for (const [k] of measureFields) checkRange(i[k], 10, 250, k);
  if ([i.weightKg, i.bodyFatPct, ...measureFields.map(([k]) => i[k])].every((v) => v === null)) throw arg("Indica al menos un valor (peso o alguna medida).");
  const found = (await sql<Measurement[]>`select * from "BodyMeasurements" where "UserId" = ${uid} and "Date" = ${ts(date)} limit 1`)[0];
  const m: Measurement = found ?? { Id: 0, Date: date, WeightKg: null, BodyFatPct: null, WaistCm: null, ChestCm: null, HipCm: null, ArmCm: null, ThighCm: null, Notes: null };
  if (i.weightKg !== null) m.WeightKg = i.weightKg;
  if (i.bodyFatPct !== null) m.BodyFatPct = i.bodyFatPct;
  for (const [k, c] of measureFields) if (i[k] !== null) m[c] = i[k];
  if (i.notes !== null) m.Notes = i.notes;
  const row = { WeightKg: m.WeightKg, BodyFatPct: m.BodyFatPct, WaistCm: m.WaistCm, ChestCm: m.ChestCm, HipCm: m.HipCm, ArmCm: m.ArmCm,
    ThighCm: m.ThighCm, Notes: m.Notes };
  if (found) await sql`update "BodyMeasurements" set ${sql(row)} where "Id" = ${m.Id}`;
  else m.Id = (await sql<{ Id: number }[]>`insert into "BodyMeasurements" ${sql({ UserId: uid, Date: ts(date), ...row })} returning "Id"`)[0].Id;
  return measurementDto(m);
}

async function deleteOwned(table: string, uid: number, id: number): Promise<boolean> {
  const r = await sql`delete from ${sql(table)} where "UserId" = ${uid} and "Id" = ${id}`;
  return r.count > 0;
}
export const deleteMeasurement = (uid: number, id: number) => deleteOwned("BodyMeasurements", uid, id);
export const deleteLiftGoal = (uid: number, id: number) => deleteOwned("LiftGoals", uid, id);
export const deleteExerciseRule = (uid: number, id: number) => deleteOwned("ExerciseRules", uid, id);

export type LiftGoalIn = { exerciseName: string; targetWeightKg: number; targetReps: number | null; hevyExerciseTemplateId: string | null;
  targetDate: string | null; notes: string | null; achieved: boolean | null };

export async function upsertLiftGoal(uid: number, i: LiftGoalIn) {
  const name = i.exerciseName?.trim();
  if (!name) throw arg("El nombre del ejercicio es obligatorio.");
  if (name.length > 200) throw arg("El nombre del ejercicio es demasiado largo.");
  checkRange(i.targetWeightKg, 0, 1000, "targetWeightKg");
  if (i.targetReps !== null && (i.targetReps < 1 || i.targetReps > 100)) throw arg("'targetReps' debe estar entre 1 y 100.");
  const found = (await sql<LiftGoal[]>`select * from "LiftGoals" where "UserId" = ${uid} and lower("ExerciseName") = ${name.toLowerCase()} order by "Id" limit 1`)[0];
  const g: LiftGoal = found ?? { Id: 0, ExerciseName: name, HevyExerciseTemplateId: null, TargetWeightKg: 0, TargetReps: 1, TargetDate: null, Notes: null, Achieved: false };
  g.ExerciseName = name;
  g.TargetWeightKg = i.targetWeightKg;
  if (i.targetReps !== null) g.TargetReps = i.targetReps;
  if (i.hevyExerciseTemplateId !== null) g.HevyExerciseTemplateId = i.hevyExerciseTemplateId.length === 0 ? null : i.hevyExerciseTemplateId;
  if (i.targetDate !== null) g.TargetDate = i.targetDate.length === 0 ? null : parseDate(i.targetDate, "targetDate");
  if (i.notes !== null) g.Notes = i.notes;
  if (i.achieved !== null) g.Achieved = i.achieved;
  const row = { ExerciseName: g.ExerciseName, HevyExerciseTemplateId: g.HevyExerciseTemplateId, TargetWeightKg: g.TargetWeightKg,
    TargetReps: g.TargetReps, TargetDate: tsn(g.TargetDate), Notes: g.Notes, Achieved: g.Achieved };
  if (found) await sql`update "LiftGoals" set ${sql(row)} where "Id" = ${g.Id}`;
  else g.Id = (await sql<{ Id: number }[]>`insert into "LiftGoals" ${sql({ UserId: uid, ...row })} returning "Id"`)[0].Id;
  return liftGoalDto(g);
}

export type SlotIn = { dayOfWeek: number; startTime: string; durationMinutes: number | null; label: string | null };
export async function setTrainingSlots(uid: number, inputs: SlotIn[]) {
  if (inputs.length > 21) throw arg("Demasiados huecos (máximo 21).");
  const slots: Omit<Slot, "Id">[] = [];
  for (const i of inputs) {
    if (i.dayOfWeek < 1 || i.dayOfWeek > 7) throw arg("'dayOfWeek' debe estar entre 1 (lunes) y 7 (domingo).");
    const start = tryParseTime(i.startTime);
    if (!start) throw arg("'startTime' debe tener el formato HH:mm.");
    const duration = i.durationMinutes ?? 75;
    if (duration < 20 || duration > 240) throw arg("'durationMinutes' debe estar entre 20 y 240.");
    const label = i.label?.trim();
    if (label && label.length > 50) throw arg("'label' es demasiado largo (máximo 50).");
    slots.push({ DayOfWeek: i.dayOfWeek, StartTime: start, DurationMinutes: duration, Label: label ? label : null });
  }
  const saved: Slot[] = [];
  await sql.begin(async (tx) => {
    await tx`delete from "TrainingSlots" where "UserId" = ${uid}`;
    for (const s of slots) saved.push({ ...s, Id: (await tx<{ Id: number }[]>`insert into "TrainingSlots" ${tx({ UserId: uid, ...s })} returning "Id"`)[0].Id });
  });
  return saved.sort((a, b) => a.DayOfWeek - b.DayOfWeek || cmpOrd(a.StartTime, b.StartTime)).map(slotDto);
}

export type RuleIn = { exerciseName: string; repMin: number; repMax: number; incrementKg: number; notes: string | null };
export async function upsertExerciseRules(uid: number, inputs: RuleIn[]) {
  if (inputs.length === 0 || inputs.length > 200) throw arg("Envía entre 1 y 200 reglas.");
  for (const i of inputs) {
    const name = i.exerciseName?.trim();
    if (!name || name.length > 200) throw arg("Cada regla necesita un nombre de ejercicio (máximo 200 caracteres).");
    if (i.repMin < 1 || i.repMin > 100 || i.repMax < 1 || i.repMax > 100 || i.repMin > i.repMax)
      throw arg(`'${name}': repMin y repMax deben estar entre 1 y 100, con repMin <= repMax.`);
    checkRange(i.incrementKg, 0, 50, `incrementKg de '${name}'`);
  }
  const existing = await sql<Rule[]>`select * from "ExerciseRules" where "UserId" = ${uid} order by "Id"`;
  const result: Rule[] = [];
  const pending = new Set<Rule>();
  for (const i of inputs) {
    const name = i.exerciseName.trim();
    let rule = existing.find((r) => r.ExerciseName.toLowerCase() === name.toLowerCase());
    if (!rule) { rule = { Id: 0, ExerciseName: name, RepMin: 0, RepMax: 0, IncrementKg: 0, Notes: null }; existing.push(rule); }
    rule.ExerciseName = name; rule.RepMin = i.repMin; rule.RepMax = i.repMax; rule.IncrementKg = i.incrementKg;
    if (i.notes !== null) rule.Notes = i.notes;
    pending.add(rule);
    result.push(rule);
  }
  await sql.begin(async (tx) => {
    for (const r of pending) {
      const row = { ExerciseName: r.ExerciseName, RepMin: r.RepMin, RepMax: r.RepMax, IncrementKg: r.IncrementKg, Notes: r.Notes };
      if (r.Id) await tx`update "ExerciseRules" set ${tx(row)} where "Id" = ${r.Id}`;
      else r.Id = (await tx<{ Id: number }[]>`insert into "ExerciseRules" ${tx({ UserId: uid, ...row })} returning "Id"`)[0].Id;
    }
  });
  return result.map(ruleDto);
}

// ---------------- Otros entrenamientos y pasos ----------------

export const Categories = ["cardio", "team", "racket", "bodyweight", "combat", "outdoor", "mobility", "other"];
export const Intensities = ["light", "moderate", "vigorous"];
export const Focuses = ["legs", "upper", "full", "core"];
const Met: Record<string, [number, number, number]> = {
  cardio: [5, 8, 11], team: [5, 7, 9], racket: [4.5, 6, 7.5], bodyweight: [3.5, 5, 8], combat: [6, 8, 10.5], outdoor: [4, 6, 8], mobility: [2.5, 3, 4],
};
export function estimate(category: string, intensity: string, minutes: number, weightKg: number | null) {
  const [l, m, v] = Met[category] ?? [3.5, 5, 7];
  const met = intensity === "light" ? l : intensity === "vigorous" ? v : m;
  return round((met - 1) * (weightKg ?? 70) * minutes / 60);
}
export const StepsBaseline = 5000;
export const stepsKcal = (steps: number, weightKg: number | null) => round(Math.max(0, steps - StepsBaseline) * (weightKg ?? 70) * 0.0005);

async function latestWeight(uid: number): Promise<number | null> {
  const r = await sql<{ WeightKg: number }[]>`select "WeightKg" from "BodyMeasurements" where "UserId" = ${uid} and "WeightKg" is not null
    order by "Date" desc limit 1`;
  return r[0]?.WeightKg ?? null;
}

type Activity = { Id: number; Date: Date; Name: string; Category: string; DurationMinutes: number; Intensity: string; BodyFocus: string | null;
  DistanceKm: number | null; Calories: number; CaloriesManual: boolean; Notes: string | null };
const activityDto = (a: Activity) => ({ id: a.Id, date: D(a.Date), name: a.Name, category: a.Category, durationMinutes: a.DurationMinutes,
  intensity: a.Intensity, bodyFocus: a.BodyFocus, distanceKm: a.DistanceKm, calories: a.Calories, caloriesManual: a.CaloriesManual, notes: a.Notes });

/**
 * Solo se guardan los otros entrenamientos de la semana actual (lunes a domingo). Los de semanas anteriores se pasan a
 * "ActivityDayCalories", que conserva únicamente las kcal de cada día y los nombres (para las sugerencias).
 */
let lastArchive = 0;
export async function archiveOldActivities() {
  if (Date.now() - lastArchive < 10 * 60_000) return;
  lastArchive = Date.now();
  await sql`select compas_archive_activities()`;
}

export async function listActivities(uid: number, from: Date, to: Date) {
  await archiveOldActivities();
  return (await sql<Activity[]>`select * from "TrainingActivities" where "UserId" = ${uid} and "Date" >= ${ts(from)} and "Date" <= ${ts(to)}
    order by "Date" desc, "Id" desc`).map(activityDto);
}
export async function knownNames(uid: number) {
  await archiveOldActivities();
  const rows = await sql<{ Name: string; Category: string }[]>`select "Name", "Category" from (
      select "Name", "Category", "Date", "Id" as o from "TrainingActivities" where "UserId" = ${uid}
      union all
      select n."Name", n."Category", d."Date", -n.o from "ActivityDayCalories" d,
        unnest(d."Names", d."Categories") with ordinality as n("Name", "Category", o) where d."UserId" = ${uid}
    ) x order by "Date" desc, o desc limit 300`;
  const seen = new Set<string>();
  return rows.filter((r) => { const k = r.Name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .map((r) => ({ name: r.Name, category: r.Category }));
}

/** kcal de actividad por día (otros entrenamientos más los pasos), con sus nombres. */
export async function caloriesByDay(uid: number, from: Date, to: Date) {
  await archiveOldActivities();
  const result = new Map<number, { calories: number; names: string[] }>();
  for (const d of await sql<{ Date: Date; Calories: number; Names: string[] }[]>`select "Date", "Calories", "Names" from "ActivityDayCalories"
    where "UserId" = ${uid} and "Date" >= ${ts(from)} and "Date" <= ${ts(to)}`) {
    result.set(key(d.Date), { calories: d.Calories, names: [...d.Names] });
  }
  for (const a of await sql<{ Date: Date; Calories: number; Name: string }[]>`select "Date", "Calories", "Name" from "TrainingActivities"
    where "UserId" = ${uid} and "Date" >= ${ts(from)} and "Date" <= ${ts(to)} order by "Id"`) {
    const cur = result.get(key(a.Date)) ?? { calories: 0, names: [] };
    cur.calories += a.Calories; cur.names.push(a.Name);
    result.set(key(a.Date), cur);
  }
  const steps = await sql<{ Date: Date; Steps: number }[]>`select "Date", "Steps" from "DailySteps" where "UserId" = ${uid}
    and "Date" >= ${ts(from)} and "Date" <= ${ts(to)} order by "Id"`;
  if (steps.length === 0) return result;
  const weight = await latestWeight(uid);
  for (const s of steps) {
    const kcal = stepsKcal(s.Steps, weight);
    if (kcal <= 0) continue;
    const cur = result.get(key(s.Date)) ?? { calories: 0, names: [] };
    cur.names.push(`${thousands(s.Steps)} pasos`);
    cur.calories += kcal;
    result.set(key(s.Date), cur);
  }
  return result;
}

export async function setSteps(uid: number, date: Date, steps: number): Promise<string> {
  if (steps < 0 || steps > 200000) throw arg("Los pasos deben estar entre 0 y 200.000.");
  const t = today();
  if (date > t) throw arg("No se pueden apuntar pasos de un día que aún no ha llegado.");
  const row = (await sql<{ Id: number }[]>`select "Id" from "DailySteps" where "UserId" = ${uid} and "Date" = ${ts(date)} limit 1`)[0];
  if (row) await sql`update "DailySteps" set "Steps" = ${steps}, "UpdatedAt" = ${ts(new Date())} where "Id" = ${row.Id}`;
  else await sql`insert into "DailySteps" ${sql({ UserId: uid, Date: ts(date), Steps: steps, UpdatedAt: ts(new Date()) })}`;
  const kcal = stepsKcal(steps, await latestWeight(uid));
  const day = key(date) === key(t) ? "hoy" : key(date) === key(addDays(t, -1)) ? "ayer" : D(date);
  return kcal > 0
    ? `👣 ${thousands(steps)} pasos ${day}: +${thousands(kcal)} kcal al objetivo de comidas.`
    : `👣 ${thousands(steps)} pasos ${day}: aún no pasas de ${thousands(StepsBaseline)}, así que no suma kcal.`;
}

export async function stepsOverview(uid: number, days: number) {
  days = Math.min(366, Math.max(1, days));
  const t = today();
  const from = addDays(t, 1 - days);
  const rows = await sql<{ Date: Date; Steps: number; UpdatedAt: Date }[]>`select "Date", "Steps", "UpdatedAt" from "DailySteps"
    where "UserId" = ${uid} and "Date" >= ${ts(from)} and "Date" <= ${ts(t)}`;
  const weight = await latestWeight(uid);
  const byDay = new Map(rows.map((r) => [key(r.Date), r]));
  const list = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i);
    const r = byDay.get(key(d));
    list.push(r ? { date: D(d), steps: r.Steps, calories: stepsKcal(r.Steps, weight) } : { date: D(d), steps: null, calories: 0 });
  }
  let last: Date | null;
  if (rows.length === 0) {
    last = (await sql<{ UpdatedAt: Date }[]>`select "UpdatedAt" from "DailySteps" where "UserId" = ${uid} order by "UpdatedAt" desc limit 1`)[0]?.UpdatedAt ?? null;
  } else last = new Date(Math.max(...rows.map((r) => r.UpdatedAt.getTime())));
  return { baseline: StepsBaseline, lastSyncAt: last ? fmt(last) + "Z" : null, days: list };
}

export type ActivityIn = { date: string; name: string; category: string; durationMinutes: number; intensity: string; bodyFocus: string | null;
  distanceKm: number | null; calories: number | null; notes: string | null };

async function applyActivity(uid: number, i: ActivityIn) {
  const date = tryParseDate(i.date);
  if (!date) throw arg("'date' debe ser yyyy-MM-dd.");
  if (date > addDays(today(), 1)) throw arg("No se pueden apuntar entrenamientos de días futuros.");
  const name = (i.name ?? "").trim();
  if (name.length === 0) throw arg("Pon el nombre del deporte o actividad.");
  if (name.length > 80) throw arg("El nombre es demasiado largo (máx. 80).");
  if (!Categories.includes(i.category)) throw arg("Categoría no válida.");
  if (!Intensities.includes(i.intensity)) throw arg("Intensidad no válida.");
  if (i.bodyFocus && !Focuses.includes(i.bodyFocus)) throw arg("Zona trabajada no válida.");
  if (i.durationMinutes < 5 || i.durationMinutes > 600) throw arg("La duración tiene que estar entre 5 y 600 minutos.");
  if (i.distanceKm !== null && (Number.isNaN(i.distanceKm) || i.distanceKm < 0 || i.distanceKm > 500)) throw arg("Distancia no válida.");
  if (i.calories !== null && (Number.isNaN(i.calories) || i.calories < 0 || i.calories > 5000)) throw arg("Las kcal tienen que estar entre 0 y 5000.");
  const notes = blank(i.notes) ? null : i.notes!.trim().slice(0, 500);
  let calories: number, manual: boolean;
  if (i.calories !== null) { calories = round(i.calories); manual = true; }
  else {
    const w = (await sql<{ WeightKg: number }[]>`select "WeightKg" from "BodyMeasurements" where "UserId" = ${uid} and "WeightKg" is not null
        and "Date" <= ${ts(date)} order by "Date" desc limit 1`)[0]?.WeightKg
      ?? (await sql<{ WeightKg: number }[]>`select "WeightKg" from "BodyMeasurements" where "UserId" = ${uid} and "WeightKg" is not null
        order by "Date" limit 1`)[0]?.WeightKg ?? null;
    calories = estimate(i.category, i.intensity, i.durationMinutes, w); manual = false;
  }
  return { Date: date, Name: name, Category: i.category, DurationMinutes: i.durationMinutes, Intensity: i.intensity,
    BodyFocus: blank(i.bodyFocus) ? null : i.bodyFocus, DistanceKm: i.distanceKm, Notes: notes, Calories: calories, CaloriesManual: manual };
}
/** Lunes de la semana de ese día. */
const weekStartMon = (d: Date) => addDays(d, -((d.getUTCDay() + 6) % 7));

export async function createActivity(uid: number, i: ActivityIn) {
  const a = await applyActivity(uid, i);
  if (a.Date < weekStartMon(today())) throw arg("Solo se pueden apuntar otros entrenamientos de esta semana (desde el lunes).");
  const [{ Id }] = await sql<{ Id: number }[]>`insert into "TrainingActivities" ${sql({ UserId: uid, ...a, Date: ts(a.Date), CreatedAt: ts(new Date()) })} returning "Id"`;
  return activityDto({ Id, ...a });
}
export async function updateActivity(uid: number, id: number, i: ActivityIn) {
  const found = (await sql<{ Id: number }[]>`select "Id" from "TrainingActivities" where "UserId" = ${uid} and "Id" = ${id}`)[0];
  if (!found) return null;
  const a = await applyActivity(uid, i);
  if (a.Date < weekStartMon(today())) throw arg("Solo se pueden apuntar otros entrenamientos de esta semana (desde el lunes).");
  await sql`update "TrainingActivities" set ${sql({ ...a, Date: ts(a.Date) })} where "Id" = ${id}`;
  return activityDto({ Id: id, ...a });
}
export const deleteActivity = (uid: number, id: number) => deleteOwned("TrainingActivities", uid, id);

// ---------------- Comidas y objetivos ----------------

export const MaxPhotoBytes = 3 * 1024 * 1024;
const PhotoTypes = ["image/jpeg", "image/png", "image/webp"];
const MealTypes = ["breakfast", "lunch", "snack", "dinner", "other"];
type Item = { name: string; quantity: string | null; calories: number; proteinG: number | null; carbsG: number | null; fatG: number | null };
type Meal = { Id: number; Date: Date; Time: string | null; MealType: string | null; Note: string | null; HasPhoto: boolean; Status: string;
  ItemsJson: string; TotalCalories: number; ProteinG: number | null; CarbsG: number | null; FatG: number | null; AnalysisNotes: string | null;
  CreatedAt: Date; AnalyzedAt: Date | null; ConfirmedAt: Date | null };

function parseItems(json: string): Item[] {
  const raw = JSON.parse(json || "[]") as Record<string, unknown>[] | null;
  return (raw ?? []).map((x) => {
    const g = (k: string) => { const e = Object.entries(x).find(([kk]) => kk.toLowerCase() === k.toLowerCase()); return e ? e[1] : undefined; };
    return { name: (g("name") ?? null) as string, quantity: (g("quantity") ?? null) as string | null, calories: (g("calories") ?? 0) as number,
      proteinG: (g("proteinG") ?? null) as number | null, carbsG: (g("carbsG") ?? null) as number | null, fatG: (g("fatG") ?? null) as number | null };
  });
}
export const mealDto = (m: Meal) => ({ id: m.Id, date: D(m.Date), time: m.Time, mealType: m.MealType, note: m.Note, hasPhoto: m.HasPhoto,
  status: m.Status, items: parseItems(m.ItemsJson), totalCalories: m.TotalCalories, proteinG: m.ProteinG, carbsG: m.CarbsG, fatG: m.FatG,
  analysisNotes: m.AnalysisNotes, createdAt: m.CreatedAt, analyzedAt: m.AnalyzedAt, confirmedAt: m.ConfirmedAt });

const mealCols = sql`"Id", "Date", "Time", "MealType", "Note", "Photo" is not null as "HasPhoto", "Status", "ItemsJson", "TotalCalories",
  "ProteinG", "CarbsG", "FatG", "AnalysisNotes", "CreatedAt", "AnalyzedAt", "ConfirmedAt"`;
const getMeal = async (uid: number, id: number) => (await sql<Meal[]>`select ${mealCols} from "MealLogs" where "UserId" = ${uid} and "Id" = ${id}`)[0];

function cleanMealType(type: string | null | undefined): string | null {
  if (blank(type)) return null;
  const t = type!.trim().toLowerCase();
  if (MealTypes.includes(t)) return t;
  throw arg("'mealType' debe ser breakfast, lunch, snack, dinner u other.");
}
function cleanTime(time: string | null | undefined): string | null {
  if (blank(time)) return null;
  if (tryParseTime(time)) return time!;
  throw arg("La hora debe tener el formato HH:mm.");
}
function checkMacro(v: number | null, what: string) {
  if (v !== null && (Number.isNaN(v) || v < 0 || v > 1000)) throw arg(`${what} debe estar entre 0 y 1000 g.`);
}
export type ItemIn = { name: string; quantity: string | null; calories: number; proteinG: number | null; carbsG: number | null; fatG: number | null };
export function cleanItems(inputs: ItemIn[] | null): Item[] {
  if (!inputs || inputs.length === 0) throw arg("Indica al menos un alimento.");
  if (inputs.length > 40) throw arg("Demasiados alimentos (máximo 40).");
  return inputs.map((i) => {
    const name = i.name?.trim();
    if (!name) throw arg("Cada alimento necesita un nombre.");
    if (name.length > 120) throw arg(`El nombre '${name.slice(0, 20)}…' es demasiado largo (máximo 120).`);
    if (Number.isNaN(i.calories) || i.calories < 0 || i.calories > 5000) throw arg(`Las calorías de '${name}' deben estar entre 0 y 5000.`);
    checkMacro(i.proteinG, `Las proteínas de '${name}'`);
    checkMacro(i.carbsG, `Los hidratos de '${name}'`);
    checkMacro(i.fatG, `Las grasas de '${name}'`);
    const qty = i.quantity?.trim();
    if (qty && qty.length > 80) throw arg(`La cantidad de '${name}' es demasiado larga (máximo 80).`);
    return { name, quantity: qty ? qty : null, calories: round(i.calories, 1), proteinG: i.proteinG, carbsG: i.carbsG, fatG: i.fatG };
  });
}
function applyItems(items: Item[]) {
  const sum = (f: (i: Item) => number | null) => items.some((i) => f(i) !== null) ? round(items.reduce((s, i) => s + (f(i) ?? 0), 0), 1) : null;
  return { ItemsJson: JSON.stringify(items), TotalCalories: round(items.reduce((s, i) => s + i.calories, 0), 1),
    ProteinG: sum((i) => i.proteinG), CarbsG: sum((i) => i.carbsG), FatG: sum((i) => i.fatG) };
}

function decodeBase64(b64: string): Uint8Array | null {
  const s = b64.replace(/[\s]/g, "");
  if (s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  try { return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); } catch { return null; }
}

export type MealIn = { date: string; time: string | null; mealType: string | null; note: string | null; photoBase64: string | null;
  photoContentType: string | null; items: ItemIn[] | null };

export async function createMeal(uid: number, i: MealIn) {
  const date = parseDate(i.date, "date");
  const note = i.note?.trim() ?? null;
  if (note && note.length > 500) throw arg("La nota es demasiado larga (máximo 500).");
  let photo: Uint8Array | null = null;
  let contentType: string | null = null;
  if (!blank(i.photoBase64)) {
    contentType = i.photoContentType?.trim().toLowerCase() ?? null;
    if (!contentType || !PhotoTypes.includes(contentType)) throw arg("La foto debe ser JPEG, PNG o WebP.");
    let b64 = i.photoBase64!;
    const comma = b64.indexOf(",");
    if (b64.toLowerCase().startsWith("data:") && comma >= 0) b64 = b64.slice(comma + 1);
    if (b64.length > MaxPhotoBytes * 4 / 3 + 8) throw arg("La foto pesa más de 3 MB.");
    photo = decodeBase64(b64);
    if (!photo) throw arg("La foto no es base64 válido.");
    if (photo.length > MaxPhotoBytes) throw arg("La foto pesa más de 3 MB.");
    if (photo.length === 0) photo = null;
  }
  const manual = i.items && i.items.length > 0 ? cleanItems(i.items) : null;
  if (!photo && !note && !manual) throw arg("Añade una foto, una nota o los alimentos con sus calorías.");
  const now = ts(new Date());
  const row: Record<string, unknown> = {
    UserId: uid, Date: ts(date), Time: cleanTime(i.time), MealType: cleanMealType(i.mealType), Note: note ? note : null,
    Photo: photo ? Buffer.from(photo) : null, PhotoContentType: photo ? contentType : null, Status: "Pending", ItemsJson: "[]", TotalCalories: 0,
    ProteinG: null, CarbsG: null, FatG: null, AnalysisNotes: null, CreatedAt: now, UpdatedAt: now, AnalyzedAt: null, ConfirmedAt: null,
  };
  if (manual) Object.assign(row, applyItems(manual), { Status: "Confirmed", ConfirmedAt: now });
  const [{ Id }] = await sql<{ Id: number }[]>`insert into "MealLogs" ${sql(row)} returning "Id"`;
  if (!manual) analyzeSoon(uid);
  return mealDto((await getMeal(uid, Id))!);
}

export async function listMeals(uid: number, from: Date | null, to: Date | null) {
  return (await sql<Meal[]>`select ${mealCols} from "MealLogs" where "UserId" = ${uid}
    ${from ? sql`and "Date" >= ${ts(from)}` : sql``} ${to ? sql`and "Date" <= ${ts(to)}` : sql``}
    order by "Date" desc, "Time" desc, "Id" desc limit 500`).map(mealDto);
}
export async function getPhoto(uid: number, id: number) {
  const r = (await sql<{ Photo: Uint8Array | null; PhotoContentType: string | null }[]>`select "Photo", "PhotoContentType" from "MealLogs"
    where "UserId" = ${uid} and "Id" = ${id}`)[0];
  return r?.Photo ? { data: r.Photo, contentType: r.PhotoContentType ?? "image/jpeg" } : null;
}
/** Comidas pendientes de analizar, con su foto (para el conector de Claude). */
export async function pendingMeals(uid: number, limit: number) {
  const n = Math.min(10, Math.max(1, limit));
  const rows = await sql<(Meal & { Photo: Uint8Array | null; PhotoContentType: string | null })[]>`select ${mealCols}, "Photo", "PhotoContentType"
    from "MealLogs" where "UserId" = ${uid} and "Status" = 'Pending' order by "Date", "Id" limit ${n}`;
  return rows.map((m) => ({ meal: mealDto(m), photo: m.Photo, contentType: m.PhotoContentType }));
}
export class InvalidOp extends Error {}
export async function submitAnalysis(uid: number, i: { id: number; items: ItemIn[] | null; mealType: string | null; notes: string | null }) {
  const m = await getMeal(uid, i.id);
  if (!m) throw arg("No existe esa comida.");
  if (m.Status === "Confirmed") throw new InvalidOp("Esa comida ya está confirmada por el usuario y no se puede modificar.");
  const items = cleanItems(i.items);
  const notes = i.notes?.trim();
  if (notes && notes.length > 1000) throw arg("Las notas son demasiado largas (máximo 1000).");
  const type = cleanMealType(i.mealType);
  const now = ts(new Date());
  await sql`update "MealLogs" set ${sql({ ...applyItems(items), ...(type ? { MealType: type } : {}), AnalysisNotes: notes ? notes : null,
    Status: "Proposed", AnalyzedAt: now, UpdatedAt: now })} where "Id" = ${m.Id}`;
  return mealDto((await getMeal(uid, m.Id))!);
}

export type ConfirmIn = { items: ItemIn[] | null; mealType: string | null; date: string | null; time: string | null; note: string | null };
export async function confirmMeal(uid: number, id: number, i: ConfirmIn) {
  const m = await getMeal(uid, id);
  if (!m) return null;
  const set: Record<string, unknown> = {};
  if (i.items !== null) Object.assign(set, applyItems(cleanItems(i.items)));
  else if (m.Status === "Pending") throw arg("Aún no hay alimentos: espera al análisis o añádelos a mano.");
  if (i.mealType !== null) set.MealType = cleanMealType(i.mealType);
  if (i.date) set.Date = ts(parseDate(i.date, "date"));
  if (i.time !== null) set.Time = cleanTime(i.time);
  if (i.note !== null) {
    const note = i.note.trim();
    if (note.length > 500) throw arg("La nota es demasiado larga (máximo 500).");
    set.Note = note.length === 0 ? null : note;
  }
  const now = ts(new Date());
  await sql`update "MealLogs" set ${sql({ ...set, Status: "Confirmed", ConfirmedAt: now, UpdatedAt: now })} where "Id" = ${id}`;
  return mealDto((await getMeal(uid, id))!);
}
const resetAnalysis = { Status: "Pending", ItemsJson: "[]", TotalCalories: 0, ProteinG: null, CarbsG: null, FatG: null, AnalysisNotes: null,
  AnalyzedAt: null, ConfirmedAt: null };
export async function updateMealNote(uid: number, id: number, i: { note: string | null; reanalyze: boolean }) {
  const m = await getMeal(uid, id);
  if (!m) return null;
  const note = i.note?.trim() ?? "";
  if (note.length > 500) throw arg("La nota es demasiado larga (máximo 500).");
  if (note.length === 0 && !m.HasPhoto) throw arg("Una comida sin foto necesita una descripción.");
  await sql`update "MealLogs" set ${sql({ Note: note.length === 0 ? null : note, ...(i.reanalyze ? resetAnalysis : {}), UpdatedAt: ts(new Date()) })}
    where "Id" = ${id}`;
  if (i.reanalyze) analyzeSoon(uid);
  return mealDto((await getMeal(uid, id))!);
}
export async function reanalyzeMeal(uid: number, id: number) {
  const m = await getMeal(uid, id);
  if (!m) return null;
  if (!m.HasPhoto) throw arg("Sin foto no hay nada que analizar: edita los alimentos a mano.");
  await sql`update "MealLogs" set ${sql({ ...resetAnalysis, UpdatedAt: ts(new Date()) })} where "Id" = ${id}`;
  analyzeSoon(uid);
  return mealDto((await getMeal(uid, id))!);
}
export const deleteMeal = (uid: number, id: number) => deleteOwned("MealLogs", uid, id);

const activityFactor = (level: string | null) =>
  ({ sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, very_active: 1.9 } as Record<string, number>)[level ?? ""] ?? 1.2;
const phaseDelta = (phase: string) => (phase === "Bulk" ? 300 : phase === "Cut" ? -500 : 0);

export function macroTargets(weightKg: number, targetCalories: number, phase: string) {
  const protein = round(weightKg * (phase === "Cut" ? 2.2 : 1.8));
  const fat = round(weightKg * (phase === "Cut" ? 0.8 : 0.9));
  const carbs = Math.max(0, round((targetCalories - protein * 4 - fat * 9) / 4));
  return { protein, carbs, fat };
}

type Targets = {
  weightKg: number | null; bmr: number | null; maintenanceCalories: number | null; targetCalories: number | null; phase: string; note: string | null;
  proteinTargetG: number | null; carbsTargetG: number | null; fatTargetG: number | null; macroSource: string; autoProteinTargetG: number | null;
  autoCarbsTargetG: number | null; autoFatTargetG: number | null; date: string | null; activityCalories: number; activities: string[] | null;
  baseTargetCalories: number | null;
};
const targetsBase = (o: Partial<Targets> & { phase: string }): Targets => ({
  weightKg: null, bmr: null, maintenanceCalories: null, targetCalories: null, note: null, proteinTargetG: null, carbsTargetG: null,
  fatTargetG: null, macroSource: "auto", autoProteinTargetG: null, autoCarbsTargetG: null, autoFatTargetG: null, date: null, activityCalories: 0,
  activities: null, baseTargetCalories: null, ...o,
});

async function targets(uid: number, t: Date): Promise<Targets> {
  const p = await getProfile(uid);
  const phase = p?.Phase ?? "Maintenance";
  const weight = await latestWeight(uid);
  const manual = p && p.ProteinTargetG !== null && p.CarbsTargetG !== null && p.FatTargetG !== null ? [p.ProteinTargetG, p.CarbsTargetG, p.FatTargetG] : null;
  const missing: string[] = [];
  if (p?.HeightCm == null) missing.push("altura");
  if (p?.BirthDate == null) missing.push("fecha de nacimiento");
  if (p?.Sex == null) missing.push("sexo");
  if (weight === null) missing.push("peso (registra una medida)");
  if (missing.length > 0) {
    const note = "Faltan datos en el perfil: " + missing.join(", ") + ".";
    return manual
      ? targetsBase({ weightKg: weight, phase, note, proteinTargetG: manual[0], carbsTargetG: manual[1], fatTargetG: manual[2], macroSource: "manual" })
      : targetsBase({ weightKg: weight, phase, note });
  }
  const birth = p!.BirthDate!;
  let age = t.getUTCFullYear() - birth.getUTCFullYear();
  const back = new Date(Date.UTC(t.getUTCFullYear() - age, t.getUTCMonth(), t.getUTCDate()));
  if (t.getUTCMonth() === 1 && t.getUTCDate() === 29 && back.getUTCMonth() !== 1) back.setUTCDate(0);
  if (birth > back) age--;
  const bmr = 10 * weight! + 6.25 * p!.HeightCm! - 5 * age + (p!.Sex === "male" ? 5 : -161);
  const maintenance = bmr * activityFactor(p!.ActivityLevel);
  const note = p!.ActivityLevel === null ? "Sin nivel de actividad en el perfil: se asume sedentario (x1,2), así que el mantenimiento puede estar infravalorado." : null;
  const target = round(maintenance + phaseDelta(phase));
  const auto = macroTargets(weight!, target, phase);
  const [gp, gc, gf] = manual ?? [auto.protein, auto.carbs, auto.fat];
  return targetsBase({ weightKg: weight, bmr: round(bmr), maintenanceCalories: round(maintenance), targetCalories: target, phase, note,
    proteinTargetG: gp, carbsTargetG: gc, fatTargetG: gf, macroSource: manual ? "manual" : "auto", autoProteinTargetG: auto.protein,
    autoCarbsTargetG: auto.carbs, autoFatTargetG: auto.fat });
}
export const getTargets = (uid: number) => targets(uid, today());

function withActivity(t: Targets, day: Date, kcal: number, names: string[]): Targets {
  const date = D(day);
  if (kcal <= 0) return { ...t, date, baseTargetCalories: t.targetCalories };
  const extra = round(kcal / 4);
  const add = (v: number | null, n: number) => (v === null ? null : v + n);
  return { ...t, date, activityCalories: kcal, activities: names, baseTargetCalories: t.targetCalories, targetCalories: add(t.targetCalories, kcal),
    carbsTargetG: add(t.carbsTargetG, extra), autoCarbsTargetG: add(t.autoCarbsTargetG, extra) };
}
export async function getDayTargets(uid: number, day: Date) {
  const base = await targets(uid, today());
  const act = (await caloriesByDay(uid, day, day)).get(key(day));
  return withActivity(base, day, act?.calories ?? 0, act?.names ?? []);
}
export async function setMacroTargets(uid: number, i: { proteinG: number; carbsG: number; fatG: number }) {
  for (const [v, name] of [[i.proteinG, "proteinG"], [i.carbsG, "carbsG"], [i.fatG, "fatG"]] as const)
    if (Number.isNaN(v) || v < 0 || v > 1500) throw arg(`'${name}' debe estar entre 0 y 1500 g.`);
  const found = await getProfile(uid);
  const p = found ?? emptyProfile();
  p.ProteinTargetG = round(i.proteinG); p.CarbsTargetG = round(i.carbsG); p.FatTargetG = round(i.fatG);
  await saveProfile(uid, p, !found);
  return getTargets(uid);
}
export async function resetMacroTargets(uid: number) {
  const p = await getProfile(uid);
  if (p && (p.ProteinTargetG ?? p.CarbsTargetG ?? p.FatTargetG) !== null) {
    await sql`update "UserProfiles" set "ProteinTargetG" = null, "CarbsTargetG" = null, "FatTargetG" = null, "UpdatedAt" = ${ts(new Date())} where "Id" = ${p.Id}`;
  }
  return getTargets(uid);
}

export async function nutritionSummary(uid: number, from: Date, to: Date) {
  const meals = await sql<{ Date: Date; TotalCalories: number; ProteinG: number | null; CarbsG: number | null; FatG: number | null }[]>`
    select "Date", "TotalCalories", "ProteinG", "CarbsG", "FatG" from "MealLogs" where "UserId" = ${uid} and "Status" = 'Confirmed'
      and "Date" >= ${ts(from)} and "Date" <= ${ts(to)}`;
  const t0 = await targets(uid, today());
  const activity = await caloriesByDay(uid, from, to);
  const actOf = (d: number) => activity.get(d)?.calories ?? 0;
  type MealRow = typeof meals[number];
  const groups = new Map<number, MealRow[]>();
  for (const m of meals) { const k = key(m.Date); if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(m); }
  const days = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([k, g]) => {
    const s = (f: (x: MealRow) => number) => round(g.reduce((acc, x) => acc + f(x), 0));
    return { date: D(new Date(k)), meals: g.length, calories: s((x) => x.TotalCalories), proteinG: s((x) => x.ProteinG ?? 0),
      carbsG: s((x) => x.CarbsG ?? 0), fatG: s((x) => x.FatG ?? 0), activityCalories: actOf(k),
      targetCalories: t0.targetCalories === null ? null : t0.targetCalories + actOf(k) };
  });
  const avg = days.length === 0 ? 0 : round(days.reduce((s, d) => s + d.calories, 0) / days.length);
  const avgTarget = t0.targetCalories === null || days.length === 0 ? t0.targetCalories
    : round(days.reduce((s, d) => s + (d.targetCalories ?? 0), 0) / days.length);
  const [{ pending, proposed }] = await sql<{ pending: number; proposed: number }[]>`select
    count(*) filter (where "Status" = 'Pending')::int pending, count(*) filter (where "Status" = 'Proposed')::int proposed
    from "MealLogs" where "UserId" = ${uid}`;
  const t = today();
  const todayTargets = withActivity(t0, t, actOf(key(t)), activity.get(key(t))?.names ?? []);
  return { from: D(from), to: D(to), days, averageCalories: avg, pendingMeals: pending, proposedMeals: proposed, targets: todayTargets,
    averageTargetCalories: avgTarget };
}

// ---------------- Sesiones de pesas ----------------

const DefaultDuration = 75;
type WorkoutSet = { type: string; weightKg: number | null; reps: number | null };
type WorkoutExercise = { name: string; notes: string | null; sets: WorkoutSet[] };
type Workout = { Id: number; Title: string; Date: Date; StartTime: string | null; DurationMinutes: number | null; Notes: string | null;
  Completed: boolean; Source: string | null; ExternalId: string | null; ExercisesJson: string; CalendarEventId: number | null };

function parseExercises(json: string): WorkoutExercise[] {
  const raw = JSON.parse(json || "[]") as Record<string, unknown>[] | null;
  const pick = (x: Record<string, unknown>, k: string) => Object.entries(x ?? {}).find(([kk]) => kk.toLowerCase() === k.toLowerCase())?.[1];
  return (raw ?? []).map((e) => ({ name: (pick(e, "name") ?? null) as string, notes: (pick(e, "notes") ?? null) as string | null,
    sets: ((pick(e, "sets") as Record<string, unknown>[] | null | undefined) ?? []).map((s) => ({ type: (pick(s, "type") ?? null) as string,
      weightKg: (pick(s, "weightKg") ?? null) as number | null, reps: (pick(s, "reps") ?? null) as number | null })) }));
}
export const workoutDto = (w: Workout) => ({ id: w.Id, title: w.Title, date: D(w.Date), startTime: w.StartTime, durationMinutes: w.DurationMinutes,
  notes: w.Notes, completed: w.Completed, source: w.Source, externalId: w.ExternalId, exercises: parseExercises(w.ExercisesJson) });

export async function listWorkouts(uid: number, from: Date | null, to: Date | null) {
  return (await sql<Workout[]>`select * from "WorkoutSessions" where "UserId" = ${uid}
    ${from ? sql`and "Date" >= ${ts(from)}` : sql``} ${to ? sql`and "Date" <= ${ts(to)}` : sql``}
    order by "Date", "StartTime", "Id"`).map(workoutDto);
}
export async function setWorkoutCompleted(uid: number, id: number, completed: boolean) {
  const r = await sql`update "WorkoutSessions" set "Completed" = ${completed}, "UpdatedAt" = ${ts(new Date())} where "UserId" = ${uid} and "Id" = ${id}`;
  return r.count > 0;
}
const getEvt = async (uid: number, id: number) => (await sql<Evt[]>`select "Id", "Title", "StartTime", "EndTime", "IsAllDay", "Notes", "Source",
  "ExternalId", "ExternalCalendarId" from "CalendarEvents" where "UserId" = ${uid} and "Id" = ${id}`)[0];

async function removeCalendarEvent(uid: number, w: Workout) {
  if (w.CalendarEventId === null) return;
  const evt = await getEvt(uid, w.CalendarEventId);
  if (evt) {
    await pushDelete(uid, evt);
    await sql`delete from "CalendarEvents" where "Id" = ${evt.Id}`;
  }
  w.CalendarEventId = null;
  await sql`update "WorkoutSessions" set "CalendarEventId" = null where "Id" = ${w.Id}`;
}
/** Borra la sesión y su evento; si Google no deja borrarlo, lanza GoogleError sin borrar nada. */
export async function deleteWorkout(uid: number, id: number) {
  const w = (await sql<Workout[]>`select * from "WorkoutSessions" where "UserId" = ${uid} and "Id" = ${id}`)[0];
  if (!w) return false;
  await removeCalendarEvent(uid, w);
  await sql`delete from "WorkoutSessions" where "Id" = ${id}`;
  return true;
}

export async function listBusy(uid: number, from: Date, to: Date) {
  await trySyncIfStale(uid, 10);
  const events = await sql<{ Title: string; StartTime: Date; EndTime: Date; IsAllDay: boolean }[]>`select "Title", "StartTime", "EndTime", "IsAllDay"
    from "CalendarEvents" where "UserId" = ${uid} and "StartTime" < ${ts(addDays(to, 1))} and "EndTime" > ${ts(from)} order by "StartTime"`;
  const f = (d: Date) => fmt(d).slice(0, 16);
  return events.map((e) => ({ title: e.Title, start: f(e.StartTime), end: f(e.EndTime), allDay: e.IsAllDay }));
}

const fmtKg = (n: number) => String(round(n, 2));
function describe(w: Workout) {
  const lines: string[] = [];
  if (!blank(w.Notes)) lines.push(w.Notes!, "");
  for (const ex of parseExercises(w.ExercisesJson)) {
    const sets = ex.sets.map((s) => {
      const load = s.weightKg !== null ? `${fmtKg(s.weightKg)} kg` : "pc";
      const tag = s.type === "warmup" ? " (cal.)" : s.type === "dropset" ? " (drop)" : s.type === "failure" ? " (fallo)" : "";
      return `${load}${s.reps !== null ? `×${s.reps}` : ""}${tag}`;
    });
    lines.push(`${ex.name}: ${sets.join(", ")}`);
  }
  return lines.join("\n").trimEnd();
}

async function syncCalendarEvent(uid: number, w: Workout): Promise<string | null> {
  try {
    if (w.StartTime === null) {
      if (w.CalendarEventId === null) return null;
      await removeCalendarEvent(uid, w);
      return null;
    }
    const [hh, mm] = w.StartTime.split(":").map(Number);
    const start = new Date(w.Date.getTime() + (hh * 60 + mm) * 60_000);
    const end = new Date(start.getTime() + (w.DurationMinutes ?? DefaultDuration) * 60_000);
    const title = "Entreno: " + w.Title;
    const notes = describe(w);
    const evt = w.CalendarEventId !== null ? await getEvt(uid, w.CalendarEventId) : undefined;
    if (!evt) {
      const [{ Id }] = await sql<{ Id: number }[]>`insert into "CalendarEvents" ("Title", "StartTime", "EndTime", "IsAllDay", "Source", "Notes", "UserId")
        values (${title}, ${ts(start)}, ${ts(end)}, false, 'Manual', ${notes}, ${uid}) returning "Id"`;
      w.CalendarEventId = Id;
      await sql`update "WorkoutSessions" set "CalendarEventId" = ${Id} where "Id" = ${w.Id}`;
      return await pushNewEvent(uid, { Id, Title: title, StartTime: start, EndTime: end, IsAllDay: false, Notes: notes, Source: "Manual",
        ExternalId: null, ExternalCalendarId: null }, null);
    }
    await pushUpdate(uid, evt, { title, start, end, isAllDay: false, notes });
    await sql`update "CalendarEvents" set "Title" = ${title}, "StartTime" = ${ts(start)}, "EndTime" = ${ts(end)}, "IsAllDay" = false,
      "Notes" = ${notes} where "Id" = ${evt.Id}`;
    return null;
  } catch (e) {
    if (e instanceof GoogleError) return "La sesión se ha guardado, pero el evento de Google Calendar no se pudo crear o actualizar: " + e.message;
    throw e;
  }
}

export type WorkoutIn = { title: string; date: string; startTime: string | null; durationMinutes: number | null; notes: string | null;
  source: string | null; externalId: string | null; exercises: WorkoutExercise[] | null };
export async function upsertWorkout(uid: number, i: WorkoutIn) {
  if (blank(i.title)) throw arg("El título es obligatorio.");
  const date = tryParseDate(i.date);
  if (!date) throw arg("La fecha debe tener el formato yyyy-MM-dd.");
  let startText: string | null = null;
  if (!blank(i.startTime)) {
    startText = tryParseTime(i.startTime!.trim());
    if (!startText) throw arg("'startTime' debe tener el formato HH:mm.");
  }
  if (i.durationMinutes !== null && (i.durationMinutes < 15 || i.durationMinutes > 300)) throw arg("'durationMinutes' debe estar entre 15 y 300.");
  const title = i.title.trim();
  const source = blank(i.source) ? null : i.source!.trim();
  const externalId = blank(i.externalId) ? null : i.externalId!.trim();
  const existing = externalId !== null
    ? (await sql<Workout[]>`select * from "WorkoutSessions" where "UserId" = ${uid} and "Source" is not distinct from ${source} and "ExternalId" = ${externalId} limit 1`)[0]
    : (await sql<Workout[]>`select * from "WorkoutSessions" where "UserId" = ${uid} and "Date" = ${ts(date)} and "Title" = ${title} limit 1`)[0];
  const row = { Title: title, Date: ts(date), StartTime: startText, DurationMinutes: startText === null ? null : i.durationMinutes ?? DefaultDuration,
    Notes: i.notes, Source: source, ExternalId: externalId, ExercisesJson: JSON.stringify(i.exercises ?? []), UpdatedAt: ts(new Date()) };
  let w: Workout;
  if (existing) {
    await sql`update "WorkoutSessions" set ${sql(row)} where "Id" = ${existing.Id}`;
    w = (await sql<Workout[]>`select * from "WorkoutSessions" where "Id" = ${existing.Id}`)[0];
  } else {
    w = (await sql<Workout[]>`insert into "WorkoutSessions" ${sql({ UserId: uid, ...row, Completed: false })} returning *`)[0];
  }
  const warning = await syncCalendarEvent(uid, w);
  return { created: !existing, session: workoutDto(w), calendarWarning: warning };
}

// ---------------- Tokens ----------------

type Token = { Id: number; Name: string; Prefix: string; CreatedAt: Date; LastUsedAt: Date | null };
const tokenDto = (t: Token) => ({ id: t.Id, name: t.Name, prefix: t.Prefix, createdAt: t.CreatedAt, lastUsedAt: t.LastUsedAt });
export async function listTokens(uid: number) {
  return (await sql<Token[]>`select "Id", "Name", "Prefix", "CreatedAt", "LastUsedAt" from "ApiTokens" where "UserId" = ${uid}
    order by "CreatedAt" desc`).map(tokenDto);
}
export async function createToken(uid: number, name: string | null, prefix = McpPrefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const value = prefix + btoa(String.fromCharCode(...bytes)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const clean = blank(name) ? (prefix === QuickPrefix ? "Atajo de comida" : prefix === ExpensePrefix ? "Atajo de gastos" : "Conector") : name!.trim();
  const [t] = await sql<Token[]>`insert into "ApiTokens" ${sql({ UserId: uid, Name: clean.slice(0, 100), TokenHash: (await sha256Hex(value)).toUpperCase(),
    Prefix: value.slice(0, 8), CreatedAt: ts(new Date()) })} returning "Id", "Name", "Prefix", "CreatedAt", "LastUsedAt"`;
  return { dto: tokenDto(t), value };
}
export const revokeToken = (uid: number, id: number) => deleteOwned("ApiTokens", uid, id);
