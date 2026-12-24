// Servidor que imita las partes de Google que usa Compás (OAuth y Calendar), para las pruebas de comparación.
// Uso: deno run -A google-mock.ts <puerto>
const port = Number(Deno.args[0] ?? 9101);
type Ev = Record<string, unknown> & { id: string };
const calendars = [
  { id: "a@b.com", summary: "Jacobo", backgroundColor: "#4285f4", primary: true, accessRole: "owner" },
  { id: "trabajo", summary: "Trabajo", backgroundColor: "#0b8043", accessRole: "writer" },
  { id: "festivos", summary: "Festivos", summaryOverride: "Festivos en España", backgroundColor: "#d50000", accessRole: "reader" },
];
const events = new Map<string, Ev[]>([
  ["a@b.com", [
    { id: "g1", summary: "Dentista", start: { dateTime: "2027-01-05T09:30:00+01:00" }, end: { dateTime: "2027-01-05T10:15:00+01:00" }, location: "Calle Mayor 1" },
    { id: "g2", summary: "Viaje", start: { date: "2027-01-08" }, end: { date: "2027-01-10" } },
    { id: "g3", summary: "Cancelado", status: "cancelled", start: { dateTime: "2027-01-05T12:00:00Z" }, end: { dateTime: "2027-01-05T13:00:00Z" } },
    { id: "g4", summary: "Rechazado", attendees: [{ self: true, responseStatus: "declined" }], start: { dateTime: "2027-01-06T12:00:00Z" }, end: { dateTime: "2027-01-06T13:00:00Z" } },
    { id: "g5", start: { dateTime: "2027-01-06T16:00:00Z" }, end: { dateTime: "2027-01-06T17:00:00Z" } },
    { id: "g6", summary: "Oficina", eventType: "workingLocation", start: { date: "2027-01-07" }, end: { date: "2027-01-08" } },
  ]],
  ["trabajo", [{ id: "t1", summary: "Turno", start: { dateTime: "2027-01-07T07:00:00Z" }, end: { dateTime: "2027-01-07T15:00:00Z" } }]],
  ["festivos", [{ id: "f1", summary: "Reyes", start: { date: "2027-01-06" }, end: { date: "2027-01-07" } }]],
]);
let next = 1;
const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

Deno.serve({ port, onListen: () => {} }, async (req) => {
  const u = new URL(req.url), p = u.pathname;
  if (p === "/token") {
    const f = new URLSearchParams(await req.text());
    if (f.get("grant_type") === "authorization_code") {
      if (f.get("code") === "malo") return j({ error: "invalid_grant" }, 400);
      const scope = f.get("code") === "lectura" ? "openid email https://www.googleapis.com/auth/calendar.events.readonly" : "openid email https://www.googleapis.com/auth/calendar.events";
      return j({ access_token: "at", refresh_token: "rt", expires_in: 3600, scope });
    }
    return j({ access_token: "at2", expires_in: 3600 });
  }
  if (p === "/userinfo") return j({ sub: "sub-1", email: "a@b.com", email_verified: true, name: "Jacobo G" });
  if (p === "/revoke") return new Response("");
  if (p === "/_dump") return j(Object.fromEntries(events));
  if (p === "/cal/users/me/calendarList") return j({ items: calendars });
  const m = /^\/cal\/calendars\/([^/]+)\/events(?:\/([^/]+))?(\/move)?$/.exec(p);
  if (m) {
    const cal = decodeURIComponent(m[1]), id = m[2] && decodeURIComponent(m[2]);
    const list = events.get(cal) ?? [];
    if (req.method === "GET") return j({ items: list });
    if (req.method === "POST" && !id) {
      const body = await req.json();
      const e = { ...body, id: `n${next++}` };
      list.push(e); events.set(cal, list);
      return j(e);
    }
    const i = list.findIndex((e) => e.id === id);
    if (i < 0) return j({ error: "notFound" }, 404);
    if (req.method === "PATCH") { Object.assign(list[i], await req.json()); return j(list[i]); }
    if (req.method === "DELETE") { list.splice(i, 1); return new Response(null, { status: 204 }); }
    if (m[3]) {
      const dest = u.searchParams.get("destination")!;
      const [e] = list.splice(i, 1);
      events.set(dest, [...(events.get(dest) ?? []), e]);
      return j(e);
    }
  }
  return j({ error: "no" }, 404);
});
