// Conexión con Google Calendar (port de GoogleCalendarService de .NET): OAuth, calendarios, sincronización y escritura.
import { sql, ts } from "./db.ts";
import { env } from "./config.ts";
import { protect, seal, unprotect, unseal } from "./crypto.ts";
import { addDays, dateOnly, fmt, fmtDate, localNow, localToUtc, parseDateKind, toLocal } from "./time.ts";

export class GoogleError extends Error {
  constructor(message: string, public needsReconnect = false) { super(message); }
}

const SCOPES = "openid email https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events";
const WRITE_SCOPE = "https://www.googleapis.com/auth/calendar.events";
const SYNC_DAYS = 90, SYNC_PAST_DAYS = 14;

const opt = {
  clientId: () => env("GOOGLE_CLIENT_ID"),
  clientSecret: () => env("GOOGLE_CLIENT_SECRET"),
  defaultClientUrl: () => env("GOOGLE_DEFAULT_CLIENT_URL") || "https://compas-jacobo.jacosanro.workers.dev",
  redirectUri: () => env("GOOGLE_REDIRECT_URI") || opt.defaultClientUrl().replace(/\/$/, "") + "/api/google/callback",
  authUrl: () => env("GOOGLE_AUTH_URL") || "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: () => env("GOOGLE_TOKEN_URL") || "https://oauth2.googleapis.com/token",
  revokeUrl: () => env("GOOGLE_REVOKE_URL") || "https://oauth2.googleapis.com/revoke",
  userInfoUrl: () => env("GOOGLE_USERINFO_URL") || "https://openidconnect.googleapis.com/v1/userinfo",
  apiBase: () => env("GOOGLE_CALENDAR_API") || "https://www.googleapis.com/calendar/v3",
};
export const isConfigured = () => !!opt.clientId().trim() && !!opt.clientSecret().trim();

// ---------------- Tipos ----------------

export type Purpose = "Connect" | "SignIn";
export type OAuthState = { returnUrl: string; purpose: Purpose; remember: boolean };
export type GoogleSignIn = {
  email: string; emailVerified: boolean; subject: string; name: string | null;
  accessToken: string; refreshToken: string | null; canWrite: boolean; expiresIn: number | null;
};
type Account = {
  Id: number; Email: string; RefreshToken: string; ConnectedAt: Date; LastSyncAt: Date | null; LastSyncError: string | null;
  CanWrite: boolean; DefaultCalendarId: string | null;
};
type Selection = { Id: number; CalendarId: string; Summary: string; ColorHex: string | null; IsPrimary: boolean; Selected: boolean; CanEdit: boolean };
export type Evt = {
  Id: number; Title: string; StartTime: Date; EndTime: Date; IsAllDay: boolean; Notes: string | null; Source: string;
  ExternalId: string | null; ExternalCalendarId: string | null;
};

// ---------------- OAuth ----------------

function isPublicClientHost(host: string) {
  try { return new URL(opt.defaultClientUrl()).host.toLowerCase() === host.toLowerCase(); } catch { return false; }
}
export function safeReturnUrl(returnUrl: string | null | undefined, purpose: Purpose): string {
  try {
    const u = new URL(returnUrl ?? "");
    if ((u.protocol === "http:" || u.protocol === "https:") &&
        (["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) || isPublicClientHost(u.host))) {
      return u.origin + u.pathname;
    }
  } catch { /* no es una URL absoluta */ }
  return opt.defaultClientUrl().replace(/\/+$/, "") + (purpose === "SignIn" ? "/" : "/perfil");
}
export const defaultReturnUrl = (purpose: Purpose = "Connect") => safeReturnUrl(null, purpose);

export async function buildAuthUrl(returnUrl: string | null, purpose: Purpose = "Connect", remember = false) {
  if (!isConfigured()) throw new GoogleError("Google Calendar no está configurado: faltan el ClientId y el ClientSecret.");
  const state = await seal("google-oauth-state", { returnUrl: safeReturnUrl(returnUrl, purpose), purpose, remember } satisfies OAuthState, 10 * 60_000);
  const q = new URLSearchParams({
    client_id: opt.clientId(), redirect_uri: opt.redirectUri(), response_type: "code", scope: SCOPES,
    access_type: "offline", prompt: "select_account consent", state,
  });
  return `${opt.authUrl()}?${q}`;
}

export const takeState = (state: string | null | undefined) => unseal<OAuthState>("google-oauth-state", state);

export async function exchangeCode(code: string): Promise<GoogleSignIn> {
  const tokens = await requestToken({
    code, client_id: opt.clientId(), client_secret: opt.clientSecret(), redirect_uri: opt.redirectUri(), grant_type: "authorization_code",
  });
  const access = tokens.access_token;
  if (typeof access !== "string") throw new GoogleError("Google no devolvió un token de acceso.");
  const granted = String(tokens.scope ?? "").split(" ").filter(Boolean);
  const canWrite = granted.includes(WRITE_SCOPE) || granted.includes("https://www.googleapis.com/auth/calendar");
  const info = await getJson(opt.userInfoUrl(), access);
  return {
    email: typeof info.email === "string" ? info.email : "(cuenta de Google)",
    emailVerified: info.email_verified === true,
    subject: typeof info.sub === "string" ? info.sub : "",
    name: typeof info.name === "string" ? info.name : null,
    accessToken: access,
    refreshToken: typeof tokens.refresh_token === "string" ? tokens.refresh_token : null,
    canWrite,
    expiresIn: typeof tokens.expires_in === "number" ? tokens.expires_in : null,
  };
}

const getAccount = async (uid: number) =>
  (await sql<Account[]>`select "Id", "Email", "RefreshToken", "ConnectedAt", "LastSyncAt", "LastSyncError", "CanWrite", "DefaultCalendarId"
                        from "GoogleAccounts" where "UserId" = ${uid} order by "Id" limit 1`)[0];

async function requireAccount(uid: number) {
  const a = await getAccount(uid);
  if (!a) throw new GoogleError("No hay ninguna cuenta de Google conectada.", true);
  return a;
}

export async function isConnectedToOtherAccount(uid: number, email: string) {
  const a = await getAccount(uid);
  return !!a && a.Email.toLowerCase() !== email.toLowerCase();
}

export async function saveConnection(uid: number, r: GoogleSignIn) {
  cacheAccessToken(uid, r.accessToken, r.expiresIn);
  let account: Account | undefined = await getAccount(uid);
  if (account && account.Email.toLowerCase() !== r.email.toLowerCase()) {
    await removeAllData(uid);
    account = undefined;
  }
  const now = localNow();
  if (!account) {
    if (r.refreshToken === null) throw new GoogleError("Google no devolvió permiso para mantener la conexión. Inténtalo de nuevo.");
    await sql`insert into "GoogleAccounts" ("Email", "RefreshToken", "ConnectedAt", "CanWrite", "UserId")
              values (${r.email}, ${await protect("google-refresh", r.refreshToken)}, ${ts(now)}, ${r.canWrite}, ${uid})`;
  } else {
    await sql`update "GoogleAccounts" set "CanWrite" = ${r.canWrite}, "ConnectedAt" = ${ts(now)}, "LastSyncError" = null
              ${r.refreshToken !== null ? sql`, "RefreshToken" = ${await protect("google-refresh", r.refreshToken)}` : sql``}
              where "Id" = ${account.Id}`;
  }
  await refreshCalendars(uid);
}

export const completeConnection = async (uid: number, code: string) => saveConnection(uid, await exchangeCode(code));

export async function disconnect(uid: number) {
  const account = await getAccount(uid);
  if (!account) return;
  try {
    const refresh = await unprotect("google-refresh", account.RefreshToken);
    if (refresh) await fetch(opt.revokeUrl(), { method: "POST", body: new URLSearchParams({ token: refresh }) });
  } catch (e) {
    console.warn("No se pudo revocar el permiso de Google (se borra igualmente la conexión local).", e);
  }
  await removeAllData(uid);
}

async function removeAllData(uid: number) {
  await sql`delete from "CalendarEvents" where "UserId" = ${uid} and "Source" = 'Import' and "ExternalCalendarId" is not null`;
  await sql`update "CalendarEvents" set "ExternalId" = null, "ExternalCalendarId" = null
            where "UserId" = ${uid} and "Source" <> 'Import' and "ExternalCalendarId" is not null`;
  await sql`delete from "GoogleCalendarSelections" where "UserId" = ${uid}`;
  await sql`delete from "GoogleAccounts" where "UserId" = ${uid}`;
  accessTokens.delete(uid);
}

// ---------------- Estado y calendarios ----------------

const selections = (uid: number) =>
  sql<Selection[]>`select "Id", "CalendarId", "Summary", "ColorHex", "IsPrimary", "Selected", "CanEdit"
                   from "GoogleCalendarSelections" where "UserId" = ${uid}`;

async function resolveTarget(uid: number, account: Account) {
  const editable = await sql<Selection[]>`
    select "Id", "CalendarId", "Summary", "ColorHex", "IsPrimary", "Selected", "CanEdit" from "GoogleCalendarSelections"
    where "UserId" = ${uid} and "Selected" and "CanEdit" order by "IsPrimary" desc, "Summary"`;
  return editable.find((c) => c.CalendarId === account.DefaultCalendarId) ?? editable[0] ?? null;
}

export async function getStatus(uid: number) {
  const account = await getAccount(uid);
  const calendars = account
    ? (await sql<Selection[]>`select "Id", "CalendarId", "Summary", "ColorHex", "IsPrimary", "Selected", "CanEdit"
                              from "GoogleCalendarSelections" where "UserId" = ${uid} order by "IsPrimary" desc, "Summary"`)
      .map((c) => ({ id: c.CalendarId, summary: c.Summary, colorHex: c.ColorHex, isPrimary: c.IsPrimary, selected: c.Selected, canEdit: c.CanEdit }))
    : [];
  const target = account ? await resolveTarget(uid, account) : null;
  return {
    configured: isConfigured(), connected: !!account, email: account?.Email ?? null, lastSyncAt: account?.LastSyncAt ?? null,
    lastSyncError: account?.LastSyncError ?? null, canWrite: account?.CanWrite ?? false, defaultCalendarId: target?.CalendarId ?? null, calendars,
  };
}

export async function refreshCalendars(uid: number) {
  const account = await requireAccount(uid);
  const token = await getAccessToken(uid, account);
  const remote: { id: string; summary: string; color: string | null; primary: boolean; canEdit: boolean }[] = [];
  let pageToken: string | null = null;
  do {
    const q = new URLSearchParams({ minAccessRole: "reader", maxResults: "250" });
    if (pageToken) q.set("pageToken", pageToken);
    const json = await getJson(`${opt.apiBase()}/users/me/calendarList?${q}`, token);
    for (const item of (json.items as Record<string, unknown>[] | undefined) ?? []) {
      const id = item?.id;
      if (typeof id !== "string") continue;
      const summary = (item.summaryOverride as string | undefined) ?? (item.summary as string | undefined) ?? id;
      const role = item.accessRole as string | undefined;
      remote.push({ id, summary, color: (item.backgroundColor as string | undefined) ?? null, primary: item.primary === true, canEdit: role === "owner" || role === "writer" });
    }
    pageToken = typeof json.nextPageToken === "string" ? json.nextPageToken : null;
  } while (pageToken);

  const stored = await selections(uid);
  const firstTime = stored.length === 0;
  for (const r of remote) {
    const row = stored.find((s) => s.CalendarId === r.id);
    if (!row) {
      await sql`insert into "GoogleCalendarSelections" ("CalendarId", "Summary", "ColorHex", "IsPrimary", "Selected", "CanEdit", "UserId")
                values (${r.id}, ${r.summary}, ${r.color}, ${r.primary}, ${firstTime && r.primary}, ${r.canEdit}, ${uid})`;
    } else {
      await sql`update "GoogleCalendarSelections" set "Summary" = ${r.summary}, "ColorHex" = ${r.color}, "IsPrimary" = ${r.primary}, "CanEdit" = ${r.canEdit}
                where "Id" = ${row.Id}`;
    }
  }
  const gone = stored.filter((s) => !remote.some((r) => r.id === s.CalendarId)).map((s) => s.Id);
  if (gone.length) await sql`delete from "GoogleCalendarSelections" where "Id" = any(${gone}::int[])`;
}

export async function saveSelection(uid: number, ids: string[]) {
  await requireAccount(uid);
  await sql`update "GoogleCalendarSelections" set "Selected" = ("CalendarId" = any(${ids}::text[])) where "UserId" = ${uid}`;
  await syncNow(uid);
}

export async function setDefaultCalendar(uid: number, calendarId: string) {
  const account = await requireAccount(uid);
  const [row] = await sql<Selection[]>`select "CanEdit" from "GoogleCalendarSelections" where "UserId" = ${uid} and "CalendarId" = ${calendarId}`;
  if (!row) throw new GoogleError("Ese calendario no pertenece a la cuenta conectada.");
  if (!row.CanEdit) throw new GoogleError("En ese calendario solo tienes permiso de lectura: elige otro.");
  await sql`update "GoogleAccounts" set "DefaultCalendarId" = ${calendarId} where "Id" = ${account.Id}`;
}

// ---------------- Sincronización ----------------

const syncing = new Map<number, Promise<number>>();
/** Importa los eventos de los calendarios incluidos (una sola sincronización a la vez por usuario). */
export function syncNow(uid: number): Promise<number> {
  const running = syncing.get(uid);
  const next = (running ?? Promise.resolve(0)).catch(() => 0).then(() => syncCore(uid));
  syncing.set(uid, next);
  return next.finally(() => { if (syncing.get(uid) === next) syncing.delete(uid); });
}

async function syncCore(uid: number): Promise<number> {
  const account = await requireAccount(uid);
  try {
    const token = await getAccessToken(uid, account);
    const selected = (await selections(uid)).filter((c) => c.Selected);
    const selectedIds = new Set(selected.map((c) => c.CalendarId));
    const today = dateOnly(localNow());
    const from = addDays(today, -SYNC_PAST_DAYS), to = addDays(today, SYNC_DAYS);

    const fetched = new Map<string, Omit<Evt, "Id">>();
    for (const cal of selected) for (const e of await fetchEvents(cal.CalendarId, token, from, to)) fetched.set(`${e.ExternalCalendarId}\u0000${e.ExternalId}`, e);

    const existing = await sql<Evt[]>`select "Id", "Title", "StartTime", "EndTime", "IsAllDay", "Notes", "Source", "ExternalId", "ExternalCalendarId"
                                     from "CalendarEvents" where "UserId" = ${uid} and "ExternalCalendarId" is not null`;
    const seen = new Set<string>();
    for (const e of existing) {
      const key = `${e.ExternalCalendarId}\u0000${e.ExternalId ?? ""}`;
      if (!selectedIds.has(e.ExternalCalendarId!)) {
        if (e.Source === "Import") await sql`delete from "CalendarEvents" where "Id" = ${e.Id}`;
        else await sql`update "CalendarEvents" set "ExternalId" = null, "ExternalCalendarId" = null where "Id" = ${e.Id}`;
      } else if (fetched.has(key)) {
        const f = fetched.get(key)!;
        await sql`update "CalendarEvents" set "Title" = ${f.Title}, "StartTime" = ${ts(f.StartTime)}, "EndTime" = ${ts(f.EndTime)}, "IsAllDay" = ${f.IsAllDay}
                  ${e.Source === "Import" ? sql`, "Notes" = ${f.Notes}` : sql``} where "Id" = ${e.Id}`;
        seen.add(key);
      } else if (e.EndTime > from && e.StartTime < to) {
        await sql`delete from "CalendarEvents" where "Id" = ${e.Id}`;
      }
    }
    const fresh = [...fetched].filter(([k]) => !seen.has(k)).map(([, e]) => ({
      Title: e.Title, StartTime: fmt(e.StartTime), EndTime: fmt(e.EndTime), IsAllDay: e.IsAllDay, Source: "Import",
      Notes: e.Notes, ExternalId: e.ExternalId, ExternalCalendarId: e.ExternalCalendarId, UserId: uid,
    }));
    for (let i = 0; i < fresh.length; i += 200) await sql`insert into "CalendarEvents" ${sql(fresh.slice(i, i + 200))}`;
    await sql`update "GoogleAccounts" set "LastSyncAt" = ${ts(localNow())}, "LastSyncError" = null where "Id" = ${account.Id}`;
    return fetched.size;
  } catch (e) {
    if (e instanceof GoogleError) await sql`update "GoogleAccounts" set "LastSyncError" = ${e.message} where "Id" = ${account.Id}`;
    throw e;
  }
}

/** Sincroniza si hay cuenta y la última sincronización es antigua. Nunca lanza. */
export async function trySyncIfStale(uid: number, maxAgeMinutes: number) {
  try {
    if (!isConfigured()) return;
    const account = await getAccount(uid);
    if (!account) return;
    if (account.LastSyncAt && localNow().getTime() - account.LastSyncAt.getTime() < maxAgeMinutes * 60_000) return;
    await syncNow(uid);
  } catch (e) {
    console.warn("No se pudo sincronizar Google Calendar.", e instanceof Error ? e.message : e);
  }
}

async function fetchEvents(calendarId: string, token: string, from: Date, to: Date) {
  const out: Omit<Evt, "Id">[] = [];
  let pageToken: string | null = null;
  do {
    const q = new URLSearchParams({
      timeMin: offsetIso(from), timeMax: offsetIso(to), singleEvents: "true", orderBy: "startTime", maxResults: "250",
    });
    if (pageToken) q.set("pageToken", pageToken);
    const json = await getJson(`${opt.apiBase()}/calendars/${encodeURIComponent(calendarId)}/events?${q}`, token);
    for (const item of (json.items as Record<string, unknown>[] | undefined) ?? []) {
      const e = item ? toCalendarEvent(item, calendarId) : null;
      if (e) out.push(e);
    }
    pageToken = typeof json.nextPageToken === "string" ? json.nextPageToken : null;
  } while (pageToken);
  return out;
}

function toCalendarEvent(item: Record<string, unknown>, calendarId: string): Omit<Evt, "Id"> | null {
  const id = item.id;
  if (typeof id !== "string") return null;
  if (item.status === "cancelled" || item.eventType === "workingLocation") return null;
  for (const a of (item.attendees as Record<string, unknown>[] | undefined) ?? []) {
    if (a?.self === true && a.responseStatus === "declined") return null;
  }
  const s = item.start as Record<string, string> | undefined, en = item.end as Record<string, string> | undefined;
  let start: Date, end: Date, allDay: boolean;
  if (s?.date) {
    allDay = true;
    start = new Date(s.date.slice(0, 10) + "T00:00:00Z");
    end = en?.date ? new Date(en.date.slice(0, 10) + "T00:00:00Z") : addDays(start, 1);
  } else {
    if (!s?.dateTime || !en?.dateTime) return null;
    allDay = false;
    start = toLocalInstant(s.dateTime);
    end = toLocalInstant(en.dateTime);
  }
  if (end <= start) return null;
  let title = typeof item.summary === "string" ? item.summary : "";
  if (!title.trim()) title = "(Sin título)";
  return {
    Title: title.length > 300 ? title.slice(0, 300) : title, StartTime: start, EndTime: end, IsAllDay: allDay, Source: "Import",
    Notes: typeof item.location === "string" ? item.location : null, ExternalId: id, ExternalCalendarId: calendarId,
  };
}

/** Hora de Google con desfase → hora de Madrid (como DateTimeOffset.LocalDateTime en el servidor .NET). */
function toLocalInstant(text: string): Date {
  const r = parseDateKind(text);
  if (!r) throw new GoogleError("Respuesta de Google no válida.");
  return r.utc ? toLocal(r.d) : r.d;
}

/** Hora de Madrid con su desfase (2027-01-04T10:00:00+01:00), como DateTimeOffset en .NET. */
function offsetIso(local: Date): string {
  const utc = localToUtc(local);
  const off = Math.round((local.getTime() - utc.getTime()) / 60_000);
  const sign = off >= 0 ? "+" : "-", a = Math.abs(off);
  return `${fmt(new Date(Math.trunc(local.getTime() / 1000) * 1000))}${sign}${String(Math.trunc(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

// ---------------- Escritura en Google ----------------

const eventsUrl = (calendarId: string, eventId?: string | null) =>
  `${opt.apiBase()}/calendars/${encodeURIComponent(calendarId)}/events` + (eventId ? "/" + encodeURIComponent(eventId) : "");

function toGoogleBody(e: { Title: string; StartTime: Date; EndTime: Date; IsAllDay: boolean; Notes: string | null }, includeNotes: boolean) {
  const body: Record<string, unknown> = { summary: e.Title };
  if (e.IsAllDay) {
    const start = dateOnly(e.StartTime);
    const end = dateOnly(e.EndTime) > start ? dateOnly(e.EndTime) : addDays(start, 1);
    body.start = { date: fmtDate(start) };
    body.end = { date: fmtDate(end) };
  } else {
    body.start = { dateTime: offsetIso(e.StartTime) };
    body.end = { dateTime: offsetIso(e.EndTime) };
  }
  if (includeNotes) body.description = e.Notes ?? "";
  return body;
}

async function requireWritable(uid: number, calendarId: string) {
  const account = await requireAccount(uid);
  const [calendar] = await sql<Selection[]>`select "Summary", "CanEdit" from "GoogleCalendarSelections"
                                            where "UserId" = ${uid} and "CalendarId" = ${calendarId} and "Selected"`;
  if (!calendar) return { account, calendar: null };
  if (!account.CanWrite) {
    throw new GoogleError("Este evento está en Google Calendar y Compás solo tiene permiso de lectura. Pulsa «Dar permiso de escritura» en el panel de Google Calendar de la Agenda.");
  }
  if (!calendar.CanEdit) throw new GoogleError(`En el calendario «${calendar.Summary}» solo tienes permiso de lectura, así que no se puede modificar este evento.`);
  return { account, calendar };
}

export async function pushNewEvent(uid: number, evt: Evt, calendarId: string | null | undefined): Promise<string | null> {
  if (calendarId === "") return null;
  const account = await getAccount(uid);
  if (!account) return null;
  if (!account.CanWrite) return "El evento solo se ha guardado en Compás: la conexión con Google es de solo lectura. Concede el permiso de escritura en la Agenda.";
  let target: Selection | null;
  if (calendarId != null) {
    [target] = await sql<Selection[]>`select "CalendarId" from "GoogleCalendarSelections"
                                      where "UserId" = ${uid} and "CalendarId" = ${calendarId} and "Selected" and "CanEdit"`;
    target ??= null;
    if (!target) return "El evento solo se ha guardado en Compás: el calendario elegido no está incluido o es de solo lectura.";
    await sql`update "GoogleAccounts" set "DefaultCalendarId" = ${calendarId} where "Id" = ${account.Id}`;
  } else {
    target = await resolveTarget(uid, account);
    if (!target) return "El evento solo se ha guardado en Compás: no hay ningún calendario de Google editable entre los incluidos.";
  }
  const token = await getAccessToken(uid, account);
  const created = await sendJson("POST", eventsUrl(target.CalendarId), toGoogleBody(evt, true), token);
  const extId = typeof created.id === "string" ? created.id : null;
  await sql`update "CalendarEvents" set "ExternalId" = ${extId}, "ExternalCalendarId" = ${extId ? target.CalendarId : null} where "Id" = ${evt.Id}`;
  return null;
}

export async function pushUpdate(uid: number, evt: Evt, c: { title: string; start: Date; end: Date; isAllDay: boolean; notes: string | null }) {
  if (!evt.ExternalId || !evt.ExternalCalendarId) return;
  const { account, calendar } = await requireWritable(uid, evt.ExternalCalendarId);
  if (!calendar) return;
  const token = await getAccessToken(uid, account);
  const body = toGoogleBody({ Title: c.title, StartTime: c.start, EndTime: c.end, IsAllDay: c.isAllDay, Notes: c.notes }, evt.Source === "Manual");
  await sendJson("PATCH", eventsUrl(evt.ExternalCalendarId, evt.ExternalId), body, token);
}

export async function pushMove(uid: number, evt: Evt, destination: string) {
  if (!evt.ExternalId || !evt.ExternalCalendarId || evt.ExternalCalendarId === destination) return;
  const { account, calendar } = await requireWritable(uid, evt.ExternalCalendarId);
  if (!calendar) throw new GoogleError("El calendario actual del evento ya no está incluido en Compás: no se puede moverlo.");
  const [dest] = await sql<Selection[]>`select "Summary", "CanEdit" from "GoogleCalendarSelections"
                                        where "UserId" = ${uid} and "CalendarId" = ${destination} and "Selected"`;
  if (!dest) throw new GoogleError("El calendario elegido no está incluido en Compás.");
  if (!dest.CanEdit) throw new GoogleError(`En el calendario «${dest.Summary}» solo tienes permiso de lectura: elige otro.`);
  const token = await getAccessToken(uid, account);
  await sendJson("POST", `${eventsUrl(evt.ExternalCalendarId, evt.ExternalId)}/move?${new URLSearchParams({ destination })}`, null, token);
  await sql`update "CalendarEvents" set "ExternalCalendarId" = ${destination} where "Id" = ${evt.Id}`;
  evt.ExternalCalendarId = destination;
}

export async function pushDelete(uid: number, evt: Evt) {
  if (!evt.ExternalId || !evt.ExternalCalendarId) return;
  const { account, calendar } = await requireWritable(uid, evt.ExternalCalendarId);
  if (!calendar) return;
  const token = await getAccessToken(uid, account);
  await sendJson("DELETE", eventsUrl(evt.ExternalCalendarId, evt.ExternalId), null, token, true);
}

// ---------------- HTTP con Google ----------------

const accessTokens = new Map<number, { token: string; until: number }>();
function cacheAccessToken(uid: number, token: string, expiresIn: number | null) {
  const seconds = expiresIn === null ? 3000 : Math.max(60, expiresIn - 60);
  accessTokens.set(uid, { token, until: Date.now() + seconds * 1000 });
}

async function getAccessToken(uid: number, account: Account): Promise<string> {
  const cached = accessTokens.get(uid);
  if (cached && cached.until > Date.now()) return cached.token;
  const refresh = await unprotect("google-refresh", account.RefreshToken);
  if (!refresh) throw new GoogleError("No se puede leer la conexión guardada con Google. Vuelve a conectar la cuenta.", true);
  const tokens = await requestToken({ client_id: opt.clientId(), client_secret: opt.clientSecret(), refresh_token: refresh, grant_type: "refresh_token" });
  if (typeof tokens.access_token !== "string") throw new GoogleError("Google no devolvió un token de acceso.");
  cacheAccessToken(uid, tokens.access_token, typeof tokens.expires_in === "number" ? tokens.expires_in : null);
  return tokens.access_token;
}

const unreachable = () => new GoogleError("No se pudo contactar con Google. Comprueba tu conexión e inténtalo de nuevo.");
const tryParse = (t: string): Record<string, unknown> | null => { try { return JSON.parse(t); } catch { return null; } };

async function requestToken(form: Record<string, string>): Promise<Record<string, unknown>> {
  let res: Response, body: string;
  try {
    res = await fetch(opt.tokenUrl(), { method: "POST", body: new URLSearchParams(form), signal: AbortSignal.timeout(20_000) });
    body = await res.text();
  } catch {
    throw unreachable();
  }
  const json = tryParse(body);
  if (!res.ok) {
    const error = typeof json?.error === "string" ? json.error : null;
    if (error === "invalid_grant") throw new GoogleError("La conexión con Google ha caducado o se ha revocado. Vuelve a conectar la cuenta.", true);
    throw new GoogleError(`Google rechazó la conexión (${error ?? res.status}).`);
  }
  if (!json) throw new GoogleError("Respuesta de Google no válida.");
  return json;
}

const getJson = (url: string, token: string) => sendJson("GET", url, null, token);

async function sendJson(method: string, url: string, body: unknown, token: string, allowNotFound = false): Promise<Record<string, unknown>> {
  let res: Response, text: string;
  try {
    res = await fetch(url, {
      method, signal: AbortSignal.timeout(20_000),
      headers: { authorization: `Bearer ${token}`, ...(body !== null ? { "content-type": "application/json; charset=utf-8" } : {}) },
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    text = await res.text();
  } catch {
    throw unreachable();
  }
  if (res.status === 401) {
    for (const [k, v] of accessTokens) if (v.token === token) accessTokens.delete(k);
    throw new GoogleError("Google ha rechazado el acceso. Vuelve a conectar la cuenta.", true);
  }
  if (res.status === 403) {
    throw new GoogleError(method === "GET" ? "Google no permite leer este calendario."
      : "Google no permite modificar este evento: falta el permiso de escritura o el calendario es de solo lectura.", method !== "GET");
  }
  if (allowNotFound && (res.status === 404 || res.status === 410)) return {};
  if (!res.ok) throw new GoogleError(`Google Calendar respondió con un error (${res.status}).`);
  if (!text.trim()) return {};
  const json = tryParse(text);
  if (!json) throw new GoogleError("Respuesta de Google no válida.");
  return json;
}

