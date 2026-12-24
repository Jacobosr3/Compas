import { Hono } from "hono";
import type { Env } from "../lib/auth.ts";
import { sql, ts } from "../lib/db.ts";
import { B, badRequest, idParam, json, noContent, notFound, readBody } from "../lib/http.ts";
import { syncProjects } from "../lib/projectStatus.ts";
import { parseEnum, ProjectStatuses, round } from "../lib/util.ts";

type Row = { Id: number; Name: string; Description: string | null; ColorHex: string; Status: string; total: number; done: number };

const list = (uid: number, id?: number) => sql<Row[]>`
  select p."Id", p."Name", p."Description", p."ColorHex", p."Status",
         count(w."Id")::int total, count(w."Id") filter (where w."Status" = 'Completed')::int done
  from "Projects" p left join "WorkItems" w on w."ProjectId" = p."Id" and w."UserId" = ${uid}
  where p."UserId" = ${uid} ${id === undefined ? sql`` : sql`and p."Id" = ${id}`}
  group by p."Id" order by p."Id"`;

const toDto = (p: Row) => ({
  id: p.Id, name: p.Name, description: p.Description, colorHex: p.ColorHex, status: p.Status,
  progressPercent: p.total === 0 ? 0 : round((p.done * 100) / p.total), totalWorkItems: p.total, completedWorkItems: p.done,
});

export const projects = new Hono<Env>()
  .get("/", async (c) => json((await list(c.get("uid"))).map(toDto)))
  .get("/:id", async (c) => {
    const [p] = await list(c.get("uid"), idParam(c));
    return p ? json(toDto(p)) : notFound();
  })
  .post("/", async (c) => {
    const uid = c.get("uid");
    const b = await readBody(c);
    const name = B.reqStr(b, "name");
    const color = B.str(b, "colorHex");
    const [{ Id }] = await sql<{ Id: number }[]>`
      insert into "Projects" ("Name", "Description", "ColorHex", "Status", "CreatedAt", "UserId")
      values (${name}, ${B.str(b, "description")}, ${color && color.trim() ? color : "#7C9EFF"}, 'Active', ${ts(new Date())}, ${uid})
      returning "Id"`;
    await syncProjects(uid, [Id]); // sin tareas: nace archivado
    const [p] = await list(uid, Id);
    return json(toDto(p), 201, { location: `/api/Projects/${Id}` });
  })
  .put("/:id", async (c) => {
    const uid = c.get("uid"), id = idParam(c);
    const b = await readBody(c);
    const name = B.reqStr(b, "name"), color = B.reqStr(b, "colorHex"), statusText = B.reqStr(b, "status");
    const [exists] = await sql`select 1 from "Projects" where "Id" = ${id} and "UserId" = ${uid}`;
    if (!exists) return notFound();
    const status = parseEnum(ProjectStatuses, statusText);
    if (!status) return badRequest(`Estado de proyecto no válido: ${statusText}`);
    await sql`update "Projects" set "Name" = ${name}, "Description" = ${B.str(b, "description")}, "ColorHex" = ${color}, "Status" = ${status}
              where "Id" = ${id} and "UserId" = ${uid}`;
    await syncProjects(uid, [id]); // Completado/Archivado los decide el servidor
    return noContent();
  })
  .delete("/:id", async (c) => {
    const uid = c.get("uid"), id = idParam(c);
    const r = await sql`delete from "Projects" where "Id" = ${id} and "UserId" = ${uid}`;
    return r.count ? noContent() : notFound();
  });
