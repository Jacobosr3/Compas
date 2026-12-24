import { Hono } from "hono";
import { type Env, requireUser } from "./lib/auth.ts";
import { errorResponse, json, problem } from "./lib/http.ts";
import { auth } from "./routes/auth.ts";
import { projects } from "./routes/projects.ts";
import { workitems } from "./routes/workitems.ts";
import { calendar } from "./routes/calendar.ts";
import { planner } from "./routes/planner.ts";
import { google, googlePublic } from "./routes/google.ts";
import { finance } from "./routes/finance.ts";
import { quick } from "./routes/quick.ts";
import { goals, habits } from "./routes/habits.ts";
import { activities, meals, profile, workouts } from "./routes/fitness.ts";
import { cron, pushRoutes, reminders } from "./routes/notify.ts";
import { mcp } from "./routes/mcp.ts";

export const app = new Hono<Env>();

// Las cookies de sesión apuntadas durante la petición se añaden a la respuesta, sea cual sea.
app.use("*", async (c, next) => {
  await next();
  const list = c.get("setCookies");
  if (list?.length) {
    const res = new Response(c.res.body, c.res);
    for (const v of list) res.headers.append("set-cookie", v);
    c.res = res;
  }
});

app.get("/healthz", (c) => c.text("ok"));

// Rutas sin sesión
app.route("/api/auth", auth);
app.route("/api", googlePublic);
app.route("/api/quick", quick);
app.route("/api/cron", cron);
app.route("/mcp", mcp);

// Todo lo demás exige sesión
app.use("/api/*", requireUser);
app.route("/api/projects", projects);
app.route("/api/workitems", workitems);
app.route("/api/calendarevents", calendar);
app.route("/api/planner", planner);
app.route("/api/google", google);
app.route("/api/finance", finance);
app.route("/api/habits", habits);
app.route("/api/goals", goals);
app.route("/api/profile", profile);
app.route("/api/meals", meals);
app.route("/api/activities", activities);
app.route("/api/push", pushRoutes);
app.route("/api/reminders", reminders);
app.route("/api", workouts);

app.notFound(() => problem(404));
app.onError((e) => {
  const r = errorResponse(e);
  if (r) return r;
  console.error(e);
  return json({ title: "Error interno", status: 500 }, 500);
});
