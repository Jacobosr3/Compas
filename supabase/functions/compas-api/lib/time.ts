// Fechas "ingenuas" como las DateTime de .NET sin zona: un Date de JS cuyos campos UTC son la hora de pared.
// - Lo que viene de la base de datos (timestamp without time zone) se lee así tal cual.
// - DateTime.UtcNow → utcNow(); DateTime.Now / DateTime.Today (hora de Madrid, como el servidor .NET) → localNow() / today().

export const TZ = "Europe/Madrid";
const DAY = 86_400_000;

const fmtParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

/** Hora de pared de Madrid de un instante real. */
export function toLocal(instant: Date): Date {
  const p: Record<string, string> = {};
  for (const x of fmtParts.formatToParts(instant)) p[x.type] = x.value;
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second, instant.getUTCMilliseconds()));
}

/** Instante real (UTC) de una hora de pared de Madrid. */
export function localToUtc(local: Date): Date {
  // Se prueba con el desfase de ese momento; en el cambio de hora se reajusta una vez.
  let guess = new Date(local.getTime() - (toLocal(local).getTime() - local.getTime()));
  const diff = toLocal(guess).getTime() - local.getTime();
  if (diff !== 0) guess = new Date(guess.getTime() - diff);
  return guess;
}

export const utcNow = () => new Date();
export const localNow = () => toLocal(new Date());
export const today = () => dateOnly(localNow());

export const dateOnly = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
export const addMinutes = (d: Date, n: number) => new Date(d.getTime() + n * 60_000);
export const addHours = (d: Date, n: number) => new Date(d.getTime() + n * 3_600_000);
export function addMonths(d: Date, n: number): Date {
  // Como DateTime.AddMonths: si el día no existe en el mes destino, se queda en el último día.
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
  const target = new Date(Date.UTC(y, m, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const last = daysInMonth(target.getUTCFullYear(), target.getUTCMonth() + 1);
  target.setUTCDate(Math.min(d.getUTCDate(), last));
  return target;
}
export const addYears = (d: Date, n: number) => addMonths(d, n * 12);
export const daysInMonth = (year: number, month1: number) => new Date(Date.UTC(year, month1, 0)).getUTCDate();
/** Día de la semana como .NET: 0 = domingo … 6 = sábado. */
export const dow = (d: Date) => d.getUTCDay();
export const diffDays = (a: Date, b: Date) => Math.round((dateOnly(a).getTime() - dateOnly(b).getTime()) / DAY);
export const minutesBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60_000;
export const sameDay = (a: Date, b: Date) => dateOnly(a).getTime() === dateOnly(b).getTime();
export const atTime = (day: Date, hh: number, mm: number) => new Date(dateOnly(day).getTime() + (hh * 60 + mm) * 60_000);

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** Formato de System.Text.Json para DateTime sin zona: 2026-12-23T10:05:00 (fracción solo si la hay). */
export function fmt(d: Date): string {
  const base = `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  const ms = d.getUTCMilliseconds();
  return ms ? `${base}.${pad(ms, 3).replace(/0+$/, "")}` : base;
}
/** Formato de DateOnly: 2026-12-23. */
export const fmtDate = (d: Date) => fmt(d).slice(0, 10);
/** Formato de TimeOnly / "HH:mm". */
export const fmtHm = (d: Date) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;

/**
 * Lee una fecha como System.Text.Json en ASP.NET: sin zona → tal cual (Unspecified); con "Z" → hora UTC tal cual
 * (Kind Utc; utc = true); con desfase (+01:00) → convertida a la hora de Madrid (Kind Local, como el servidor .NET).
 */
export function parseDateKind(v: unknown): { d: Date; utc: boolean } | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return { d: v, utc: false };
  if (typeof v !== "string") throw new BadDate(String(v));
  const s = v.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,7}))?)?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
  if (!m) throw new BadDate(s);
  const [, y, mo, da, hh = "0", mi = "0", ss = "0", frac = "", zone] = m;
  const ms = frac ? Math.floor(Number("0." + frac) * 1000) : 0;
  const naive = new Date(Date.UTC(+y, +mo - 1, +da, +hh, +mi, +ss, ms));
  if (Number.isNaN(naive.getTime()) || naive.getUTCDate() !== +da) throw new BadDate(s);
  if (!zone) return { d: naive, utc: false };
  if (zone.toUpperCase() === "Z") return { d: naive, utc: true };
  const z = zone.replace(":", "");
  const offsetMin = (z[0] === "-" ? -1 : 1) * (Number(z.slice(1, 3)) * 60 + Number(z.slice(3, 5)));
  return { d: toLocal(new Date(naive.getTime() - offsetMin * 60_000)), utc: false };
}
export const parseDate = (v: unknown) => parseDateKind(v)?.d ?? null;
/** Como el ToLocal() de los controladores .NET: una hora UTC ("...Z") se pasa a la hora de Madrid. */
export function parseDateLocal(v: unknown): Date | null {
  const r = parseDateKind(v);
  return r ? (r.utc ? toLocal(r.d) : r.d) : null;
}
/** DateOnly de la URL (yyyy-MM-dd). */
export function parseDateOnly(v: string): Date {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v.trim());
  if (!m) throw new BadDate(v);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCDate() !== +m[3]) throw new BadDate(v);
  return d;
}

/** "HH:mm" o "HH:mm:ss" → minutos desde medianoche; null si no es válida. */
export function parseHm(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v.trim());
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  return h < 24 && mi < 60 ? h * 60 + mi : null;
}

export class BadDate extends Error {
  constructor(public value: string) { super(`Fecha no válida: ${value}`); }
}
