import { Hono } from "hono";
import type { Env } from "../lib/auth.ts";
import { badRequest, json, queryDate, queryInt, queryInts, readBody } from "../lib/http.ts";
import { trySyncIfStale } from "../lib/google.ts";
import { clearScheduled, generateDay, getToday, planWeek, reorderToday, replanFromNow } from "../lib/planner.ts";

const badMinutes = (m: number | null) => m !== null && m <= 0;

export const planner = new Hono<Env>()
  .get("/today", async (c) => {
    await trySyncIfStale(c.get("uid"), 10);
    return json(await getToday(c.get("uid")));
  })
  .post("/generate", async (c) => {
    const date = queryDate(c, "date"), minutes = queryInt(c, "minutes");
    if (badMinutes(minutes)) return badRequest("El tiempo a dedicar debe ser mayor que 0.");
    await trySyncIfStale(c.get("uid"), 2);
    return json(await generateDay(c.get("uid"), date, minutes));
  })
  .post("/replan", async (c) => {
    const minutes = queryInt(c, "minutes"), projectIds = queryInts(c, "projectIds");
    if (badMinutes(minutes)) return badRequest("El tiempo a dedicar debe ser mayor que 0.");
    await trySyncIfStale(c.get("uid"), 2);
    return json(await replanFromNow(c.get("uid"), minutes, projectIds));
  })
  .post("/week", async (c) => {
    const projectIds = queryInts(c, "projectIds");
    await trySyncIfStale(c.get("uid"), 2);
    return json(await planWeek(c.get("uid"), projectIds));
  })
  .post("/clear", async (c) => json(await clearScheduled(c.get("uid"))))
  .post("/reorder", async (c) => {
    const b = await readBody(c);
    const minutes = queryInt(c, "minutes"), projectIds = queryInts(c, "projectIds");
    if (badMinutes(minutes)) return badRequest("El tiempo a dedicar debe ser mayor que 0.");
    const ids = (b.list("workItemIds") ?? []).map(Number);
    return json(await reorderToday(c.get("uid"), ids, minutes, projectIds));
  });
