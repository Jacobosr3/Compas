import { sql } from "./db.ts";

/**
 * Mantiene el estado de los proyectos según sus tareas (como ProjectStatusService de .NET):
 * sin tareas → Archived; todas completadas → Completed; si vuelve a haber alguna pendiente, un proyecto
 * Completed o Archived pasa a Active. Las tareas canceladas y las subtareas no cuentan.
 */
export async function syncProjects(uid: number, ids: (number | null | undefined)[]) {
  const list = [...new Set(ids.filter((i): i is number => typeof i === "number"))];
  if (list.length === 0) return;
  await sql`
    update "Projects" p set "Status" = case
        when coalesce(s.total, 0) = 0 then 'Archived'
        when s.done = s.total then 'Completed'
        when p."Status" in ('Completed', 'Archived') then 'Active'
        else p."Status" end
    from (select x.id, t.total, t.done from unnest(${list}::int[]) as x(id)
          left join (select "ProjectId", count(*)::int total, count(*) filter (where "Status" = 'Completed')::int done
                     from "WorkItems" where "UserId" = ${uid} and "ParentId" is null and "Status" <> 'Cancelled'
                     group by "ProjectId") t on t."ProjectId" = x.id) s
    where p."Id" = s.id and p."UserId" = ${uid}`;
}
