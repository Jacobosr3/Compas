import { Hono } from "hono";
import type { Env } from "../lib/auth.ts";
import { type Frag, sql, ts, tsn } from "../lib/db.ts";
import { B, badRequest, idParam, json, noContent, notFound, query, readBody } from "../lib/http.ts";
import { syncProjects } from "../lib/projectStatus.ts";
import { parseEnum, Priorities, WorkItemStatuses } from "../lib/util.ts";

type Item = {
  Id: number; Title: string; Description: string | null; ProjectId: number | null; ProjectName: string | null;
  Priority: string; EstimatedMinutes: number; DueDate: Date | null; Status: string;
  ScheduledStart: Date | null; ScheduledEnd: Date | null;
};
type Sub = { Id: number; ParentId: number; Title: string; Status: string };

const subDto = (s: Sub) => ({ id: s.Id, title: s.Title, isCompleted: s.Status === "Completed" });

/** Tareas de primer nivel con su proyecto y subtareas, como el ToDto de .NET. */
async function load(uid: number, where: Frag, order: Frag) {
  const items = await sql<Item[]>`
    select w."Id", w."Title", w."Description", w."ProjectId", p."Name" as "ProjectName", w."Priority", w."EstimatedMinutes",
           w."DueDate", w."Status", w."ScheduledStart", w."ScheduledEnd"
    from "WorkItems" w left join "Projects" p on p."Id" = w."ProjectId" and p."UserId" = ${uid}
    where w."UserId" = ${uid} and w."ParentId" is null ${where}
    ${order}`;
  const ids = items.map((i) => i.Id);
  const subs = ids.length
    ? await sql<Sub[]>`select "Id", "ParentId", "Title", "Status" from "WorkItems"
                       where "UserId" = ${uid} and "ParentId" = any(${ids}::int[]) order by "SortOrder", "Id"`
    : [];
  return items.map((w) => ({
    id: w.Id, title: w.Title, description: w.Description, projectId: w.ProjectId, projectName: w.ProjectName,
    priority: w.Priority, estimatedHours: Math.trunc(w.EstimatedMinutes / 60), estimatedMinutes: w.EstimatedMinutes % 60,
    dueDate: w.DueDate, status: w.Status, scheduledStart: w.ScheduledStart, scheduledEnd: w.ScheduledEnd,
    subtasks: subs.filter((s) => s.ParentId === w.Id).map(subDto),
  }));
}

function validateEstimate(h: number, m: number) {
  if (h < 0) return "Las horas estimadas no pueden ser negativas.";
  if (m < 0 || m > 59) return "Los minutos estimados deben estar entre 0 y 59.";
  return null;
}

const projectExists = async (uid: number, id: number) =>
  (await sql`select 1 from "Projects" where "Id" = ${id} and "UserId" = ${uid}`).length > 0;

export const workitems = new Hono<Env>()
  .get("/", async (c) => {
    const uid = c.get("uid");
    const status = query(c, "status");
    const projectIdText = query(c, "projectId");
    const conds: Frag[] = [];
    if (projectIdText !== undefined && projectIdText !== "") {
      if (!/^-?\d+$/.test(projectIdText.trim())) return badRequest(`The value '${projectIdText}' is not valid.`);
      conds.push(sql`and w."ProjectId" = ${Number(projectIdText)}`);
    }
    if (status && status.trim()) {
      const parsed = parseEnum(WorkItemStatuses, status);
      if (!parsed) return badRequest(`Estado no válido: ${status}`);
      conds.push(sql`and w."Status" = ${parsed}`);
    }
    const where: Frag = conds.reduce((a: Frag, b: Frag) => sql`${a} ${b}`, sql``);
    return json(await load(uid, where, sql`order by w."CreatedAt" desc, w."Id" desc`));
  })
  .get("/inbox", async (c) =>
    // Como .NET: la prioridad se ordena como texto (descendente) y después por vencimiento.
    json(await load(c.get("uid"), sql`and w."Status" = 'Pending' and w."ScheduledStart" is null`,
      sql`order by w."Priority" desc, w."DueDate" asc nulls last, w."Id"`)))
  .get("/:id", async (c) => {
    const [item] = await load(c.get("uid"), sql`and w."Id" = ${idParam(c)}`, sql``);
    return item ? json(item) : notFound();
  })
  .post("/", async (c) => {
    const uid = c.get("uid");
    const b = await readBody(c);
    const title = B.reqStr(b, "title"), priorityText = B.reqStr(b, "priority");
    const hours = B.int0(b, "estimatedHours"), minutes = B.int0(b, "estimatedMinutes");
    const projectId = B.int(b, "projectId");
    const due = B.date(b, "dueDate");
    const priority = parseEnum(Priorities, priorityText);
    if (!priority) return badRequest(`Prioridad no válida: ${priorityText}`);
    const err = validateEstimate(hours, minutes);
    if (err) return badRequest(err);
    if (projectId !== null && !(await projectExists(uid, projectId))) return badRequest("El proyecto no existe.");
    const total = hours * 60 + minutes;
    const [{ Id }] = await sql<{ Id: number }[]>`
      insert into "WorkItems" ("Title", "Description", "ProjectId", "Priority", "EstimatedMinutes", "DueDate", "Status", "CreatedAt", "SortOrder", "UserId")
      values (${title}, ${B.str(b, "description")}, ${projectId}, ${priority}, ${total <= 0 ? 30 : total}, ${tsn(due)}, 'Pending', ${ts(new Date())}, 0, ${uid})
      returning "Id"`;
    await syncProjects(uid, [projectId]);
    const [item] = await load(uid, sql`and w."Id" = ${Id}`, sql``);
    return json(item, 201, { location: `/api/WorkItems/${Id}` });
  })
  .put("/:id", async (c) => {
    const uid = c.get("uid"), id = idParam(c);
    const b = await readBody(c);
    const title = B.reqStr(b, "title"), priorityText = B.reqStr(b, "priority"), statusText = B.reqStr(b, "status");
    const hours = B.int0(b, "estimatedHours"), minutes = B.int0(b, "estimatedMinutes");
    const projectId = B.int(b, "projectId");
    const due = B.date(b, "dueDate");
    const [item] = await sql<{ ProjectId: number | null; Status: string; CompletedAt: Date | null }[]>`
      select "ProjectId", "Status", "CompletedAt" from "WorkItems" where "Id" = ${id} and "UserId" = ${uid} and "ParentId" is null`;
    if (!item) return notFound();
    const priority = parseEnum(Priorities, priorityText);
    if (!priority) return badRequest(`Prioridad no válida: ${priorityText}`);
    const status = parseEnum(WorkItemStatuses, statusText);
    if (!status) return badRequest(`Estado no válido: ${statusText}`);
    const err = validateEstimate(hours, minutes);
    if (err) return badRequest(err);
    if (projectId !== null && !(await projectExists(uid, projectId))) return badRequest("El proyecto no existe.");
    const completedAt = status === "Completed" && item.Status !== "Completed" ? new Date() : item.CompletedAt;
    // Si vuelve a quedar pendiente, libera su hueco para que el planificador la reasigne.
    const clear = status === "Pending";
    await sql`update "WorkItems" set "Title" = ${title}, "Description" = ${B.str(b, "description")}, "ProjectId" = ${projectId},
                "Priority" = ${priority}, "EstimatedMinutes" = ${hours * 60 + minutes}, "DueDate" = ${tsn(due)}, "Status" = ${status},
                "CompletedAt" = ${tsn(completedAt)}
                ${clear ? sql`, "ScheduledStart" = null, "ScheduledEnd" = null` : sql``}
              where "Id" = ${id} and "UserId" = ${uid}`;
    await syncProjects(uid, [item.ProjectId, projectId]);
    return noContent();
  })
  .delete("/:id", async (c) => {
    const uid = c.get("uid"), id = idParam(c);
    const [item] = await sql<{ ProjectId: number | null }[]>`
      delete from "WorkItems" where "Id" = ${id} and "UserId" = ${uid} and "ParentId" is null returning "ProjectId"`;
    if (!item) return notFound();
    await syncProjects(uid, [item.ProjectId]);
    return noContent();
  })
  // ---------------- Subtareas ----------------
  .post("/:id/subtasks", async (c) => {
    const uid = c.get("uid"), id = idParam(c);
    const b = await readBody(c);
    const title = (B.reqStr(b, "title")).trim();
    if (!title) return badRequest("El título de la subtarea es obligatorio.");
    const [parent] = await sql`select 1 from "WorkItems" where "Id" = ${id} and "UserId" = ${uid} and "ParentId" is null`;
    if (!parent) return notFound();
    const [sub] = await sql<Sub[]>`
      insert into "WorkItems" ("Title", "ParentId", "EstimatedMinutes", "Status", "Priority", "CreatedAt", "SortOrder", "UserId")
      values (${title}, ${id}, 0, 'Pending', 'Medium', ${ts(new Date())},
              (select coalesce(max("SortOrder"), -1) + 1 from "WorkItems" where "ParentId" = ${id} and "UserId" = ${uid}), ${uid})
      returning "Id", "ParentId", "Title", "Status"`;
    return json(subDto(sub), 201, { location: `/api/WorkItems/${id}` });
  })
  .put("/:id/subtasks/order", async (c) => {
    const uid = c.get("uid"), id = idParam(c);
    const b = await readBody(c);
    const subs = await sql<{ Id: number; SortOrder: number }[]>`
      select "Id", "SortOrder" from "WorkItems" where "ParentId" = ${id} and "UserId" = ${uid}`;
    if (subs.length === 0) {
      const [parent] = await sql`select 1 from "WorkItems" where "Id" = ${id} and "UserId" = ${uid} and "ParentId" is null`;
      if (!parent) return notFound();
    }
    const ids = (b.list("subtaskIds") ?? []).map(Number);
    if (new Set(ids).size !== ids.length || ids.some((i) => !subs.some((s) => s.Id === i))) {
      return badRequest("La lista contiene subtareas repetidas o que no pertenecen a esta tarea.");
    }
    const rest = subs.filter((s) => !ids.includes(s.Id)).sort((a, z) => a.SortOrder - z.SortOrder || a.Id - z.Id).map((s) => s.Id);
    const order = [...ids, ...rest];
    if (order.length) {
      await sql`update "WorkItems" w set "SortOrder" = x.pos - 1
                from unnest(${order}::int[]) with ordinality as x(id, pos)
                where w."Id" = x.id and w."UserId" = ${uid}`;
    }
    return noContent();
  })
  .put("/:id/subtasks/:subtaskId", async (c) => {
    const uid = c.get("uid"), id = idParam(c), subId = idParam(c, "subtaskId");
    const b = await readBody(c);
    const title = B.reqStr(b, "title").trim();
    const done = B.bool0(b, "isCompleted");
    if (!title) return badRequest("El título de la subtarea es obligatorio.");
    const [sub] = await sql<{ Status: string; CompletedAt: Date | null }[]>`
      select "Status", "CompletedAt" from "WorkItems" where "Id" = ${subId} and "ParentId" = ${id} and "UserId" = ${uid}`;
    if (!sub) return notFound();
    const completedAt = done ? (sub.Status === "Completed" ? sub.CompletedAt : new Date()) : null;
    await sql`update "WorkItems" set "Title" = ${title}, "Status" = ${done ? "Completed" : "Pending"}, "CompletedAt" = ${tsn(completedAt)}
              where "Id" = ${subId} and "UserId" = ${uid}`;
    return noContent();
  })
  .delete("/:id/subtasks/:subtaskId", async (c) => {
    const uid = c.get("uid"), id = idParam(c), subId = idParam(c, "subtaskId");
    const r = await sql`delete from "WorkItems" where "Id" = ${subId} and "ParentId" = ${id} and "UserId" = ${uid}`;
    return r.count ? noContent() : notFound();
  });
