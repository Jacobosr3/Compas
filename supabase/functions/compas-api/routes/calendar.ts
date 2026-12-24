import { Hono } from "hono";
import type { Env } from "../lib/auth.ts";
import { sql, ts } from "../lib/db.ts";
import { B, badRequest, conflict, idParam, json, noContent, notFound, queryDate, readBody } from "../lib/http.ts";
import { addDays } from "../lib/time.ts";
import { GoogleError, pushDelete, pushMove, pushNewEvent, pushUpdate } from "../lib/google.ts";

export type EventRow = {
  Id: number; Title: string; StartTime: Date; EndTime: Date; IsAllDay: boolean; Notes: string | null;
  Source: string; ExternalId: string | null; ExternalCalendarId: string | null;
};
const cols = sql`"Id", "Title", "StartTime", "EndTime", "IsAllDay", "Notes", "Source", "ExternalId", "ExternalCalendarId"`;

async function colors(uid: number) {
  const rows = await sql<{ CalendarId: string; ColorHex: string | null }[]>`
    select "CalendarId", "ColorHex" from "GoogleCalendarSelections" where "UserId" = ${uid}`;
  return new Map(rows.map((r) => [r.CalendarId, r.ColorHex]));
}

export const eventDto = (e: EventRow, cmap: Map<string, string | null>, warning: string | null = null) => ({
  id: e.Id, title: e.Title, startTime: e.StartTime, endTime: e.EndTime, isAllDay: e.IsAllDay, notes: e.Notes,
  source: e.Source, googleLinked: e.ExternalId !== null, syncWarning: warning,
  colorHex: e.ExternalCalendarId !== null ? cmap.get(e.ExternalCalendarId) ?? null : null,
  calendarId: e.ExternalCalendarId,
});

const getEvent = async (uid: number, id: number) =>
  (await sql<EventRow[]>`select ${cols} from "CalendarEvents" where "Id" = ${id} and "UserId" = ${uid}`)[0];

export const calendar = new Hono<Env>()
  .get("/", async (c) => {
    const uid = c.get("uid");
    const date = queryDate(c, "date"), from = queryDate(c, "from"), to = queryDate(c, "to");
    let range = sql``;
    if (date) range = sql`and "StartTime" < ${ts(addDays(date, 1))} and "EndTime" > ${ts(date)}`;
    else if (from && to) {
      if (to < from) return badRequest("La fecha final no puede ser anterior a la inicial.");
      range = sql`and "StartTime" < ${ts(addDays(to, 1))} and "EndTime" > ${ts(from)}`;
    }
    const rows = await sql<EventRow[]>`select ${cols} from "CalendarEvents" where "UserId" = ${uid} ${range} order by "StartTime", "Id"`;
    const cmap = await colors(uid);
    return json(rows.map((e) => eventDto(e, cmap)));
  })
  .get("/:id", async (c) => {
    const uid = c.get("uid");
    const e = await getEvent(uid, idParam(c));
    return e ? json(eventDto(e, await colors(uid))) : notFound();
  })
  .post("/", async (c) => {
    const uid = c.get("uid");
    const b = await readBody(c);
    const title = B.reqStr(b, "title");
    const start = B.dateLocal(b, "startTime") ?? new Date(Date.UTC(1, 0, 1));
    const end = B.dateLocal(b, "endTime") ?? new Date(Date.UTC(1, 0, 1));
    if (end <= start) return badRequest("La hora de fin debe ser posterior a la hora de inicio.");
    const [evt] = await sql<EventRow[]>`
      insert into "CalendarEvents" ("Title", "StartTime", "EndTime", "IsAllDay", "Source", "Notes", "UserId")
      values (${title}, ${ts(start)}, ${ts(end)}, ${B.bool0(b, "isAllDay")}, 'Manual', ${B.str(b, "notes")}, ${uid})
      returning ${cols}`;
    let warning: string | null = null;
    try {
      warning = await pushNewEvent(uid, evt, B.str(b, "calendarId"));
    } catch (e) {
      if (!(e instanceof GoogleError)) throw e;
      warning = "El evento se ha guardado en Compás, pero no se pudo crear en Google Calendar: " + e.message;
    }
    const fresh = (await getEvent(uid, evt.Id)) ?? evt;
    return json(eventDto(fresh, await colors(uid), warning), 201, { location: `/api/CalendarEvents/${evt.Id}` });
  })
  .put("/:id", async (c) => {
    const uid = c.get("uid"), id = idParam(c);
    const b = await readBody(c);
    const titleRaw = B.reqStr(b, "title");
    const startRaw = B.dateLocal(b, "startTime"), endRaw = B.dateLocal(b, "endTime");
    const isAllDay = B.bool0(b, "isAllDay"), notes = B.str(b, "notes"), calendarId = B.str(b, "calendarId");
    const evt = await getEvent(uid, id);
    if (!evt) return notFound();
    if (!titleRaw.trim()) return badRequest("El título del evento es obligatorio.");
    const start = startRaw ?? new Date(Date.UTC(1, 0, 1)), end = endRaw ?? new Date(Date.UTC(1, 0, 1));
    if (end <= start) return badRequest("La hora de fin debe ser posterior a la hora de inicio.");
    const title = titleRaw.trim();
    const wasLinked = evt.ExternalId !== null;
    try {
      if (wasLinked && calendarId && calendarId !== evt.ExternalCalendarId) await pushMove(uid, evt, calendarId);
      await pushUpdate(uid, evt, { title, start, end, isAllDay, notes });
    } catch (e) {
      if (e instanceof GoogleError) return conflict(e.message);
      throw e;
    }
    // En los eventos importados la nota es la ubicación de Google, que Compás no escribe de vuelta.
    await sql`update "CalendarEvents" set "Title" = ${title}, "StartTime" = ${ts(start)}, "EndTime" = ${ts(end)}, "IsAllDay" = ${isAllDay}
              ${evt.Source === "Manual" ? sql`, "Notes" = ${notes}` : sql``}
              where "Id" = ${id} and "UserId" = ${uid}`;
    let warning: string | null = null;
    if (!wasLinked && calendarId) {
      try {
        warning = await pushNewEvent(uid, (await getEvent(uid, id))!, calendarId);
      } catch (e) {
        if (!(e instanceof GoogleError)) throw e;
        warning = "Los cambios se han guardado en Compás, pero no se pudo crear el evento en Google Calendar: " + e.message;
      }
    }
    return json(eventDto((await getEvent(uid, id))!, await colors(uid), warning));
  })
  .delete("/:id", async (c) => {
    const uid = c.get("uid"), id = idParam(c);
    const evt = await getEvent(uid, id);
    if (!evt) return notFound();
    try {
      await pushDelete(uid, evt);
    } catch (e) {
      if (e instanceof GoogleError) return conflict(e.message);
      throw e;
    }
    await sql`delete from "CalendarEvents" where "Id" = ${id} and "UserId" = ${uid}`;
    return noContent();
  });
