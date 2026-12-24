import { type Context, Hono } from "hono";
import { sql, ts } from "../lib/db.ts";
import { B, type Body, conflict, json, readBody } from "../lib/http.ts";
import { currentSession, type Env, rateLimit, signIn } from "../lib/auth.ts";
import * as g from "../lib/google.ts";
import { canRegister, normalizeEmail } from "./auth.ts";

/** Añade parámetros a una dirección, codificados como QueryHelpers.AddQueryString de .NET (%20 para los espacios). */
const withQuery = (url: string, params: Record<string, string>) => {
  const hash = url.indexOf("#");
  const [base, frag] = hash < 0 ? [url, ""] : [url.slice(0, hash), url.slice(hash)];
  const q = Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  return base + (base.includes("?") ? "&" : "?") + q + frag;
};
const redirect = (url: string) => new Response(null, { status: 302, headers: { location: url } });

class AuthError extends Error {}

/** Inicia sesión (o crea la cuenta, si se permite) con la identidad verificada por Google. */
async function signInWithGoogle(r: g.GoogleSignIn) {
  if (!r.emailVerified || !r.subject) throw new AuthError("Google no ha verificado el correo de esta cuenta.");
  const email = normalizeEmail(r.email);
  type U = { Id: number; Email: string; DisplayName: string | null; GoogleSubject: string | null; EmailVerified: boolean; PasswordHash: string | null };
  const [bySubject] = await sql<U[]>`select "Id", "Email", "DisplayName", "GoogleSubject", "EmailVerified", "PasswordHash" from "AppUsers" where "GoogleSubject" = ${r.subject}`;
  const user = bySubject ?? (await sql<U[]>`select "Id", "Email", "DisplayName", "GoogleSubject", "EmailVerified", "PasswordHash" from "AppUsers" where "Email" = ${email}`)[0];
  const now = ts(new Date());
  if (!user) {
    if (!canRegister(email)) throw new AuthError("Esta cuenta de Google no puede crear una cuenta en Compás.");
    const [u] = await sql<U[]>`insert into "AppUsers" ("Email", "DisplayName", "GoogleSubject", "EmailVerified", "CreatedAt", "LastLoginAt")
                               values (${email}, ${r.name}, ${r.subject}, true, ${now}, ${now}) returning "Id", "Email", "DisplayName"`;
    return u;
  }
  if (user.GoogleSubject !== null && user.GoogleSubject !== r.subject) throw new AuthError("Este correo ya está vinculado a otra cuenta de Google.");
  const dropPassword = !user.EmailVerified && user.PasswordHash !== null;
  const [u] = await sql<U[]>`update "AppUsers" set "GoogleSubject" = ${r.subject}, "EmailVerified" = true, "LastLoginAt" = ${now},
                             "DisplayName" = coalesce("DisplayName", ${r.name}) ${dropPassword ? sql`, "PasswordHash" = null` : sql``}
                             where "Id" = ${user.Id} returning "Id", "Email", "DisplayName"`;
  return u;
}

/** Rutas que no exigen sesión: empezar el inicio de sesión con Google y la vuelta desde Google. */
export const googlePublic = new Hono<Env>()
  .post("/auth/google", rateLimit("oauth", 30), async (c) => {
    const b = await readBody(c);
    try {
      return json({ url: await g.buildAuthUrl(B.str(b, "returnUrl"), "SignIn", B.bool(b, "remember") ?? true) });
    } catch (e) {
      if (e instanceof g.GoogleError) return conflict(e.message);
      throw e;
    }
  })
  .get("/google/callback", async (c) => {
    const state = await g.takeState(c.req.query("state"));
    if (!state) return redirect(withQuery(g.defaultReturnUrl(), { google: "error", message: "La solicitud de conexión no es válida o ha caducado." }));
    const back = state.returnUrl, signInFlow = state.purpose === "SignIn";
    const fail = (message: string) => redirect(withQuery(back, { [signInFlow ? "auth" : "google"]: "error", message }));
    const code = c.req.query("code"), error = c.req.query("error");
    if (error || !code) return fail(error === "access_denied" ? "No has dado permiso a Compás." : "Google no completó la conexión.");

    const session = await currentSession(c);
    if (!signInFlow && !session) return fail("Inicia sesión en Compás antes de conectar Google Calendar.");
    try {
      if (!signInFlow) {
        await g.completeConnection(session!.u, code);
        return redirect(withQuery(back, { google: "connected" }));
      }
      const google = await g.exchangeCode(code);
      const user = await signInWithGoogle(google);
      await signIn(c, user, state.remember);
      try {
        if (!(await g.isConnectedToOtherAccount(user.Id, google.email))) await g.saveConnection(user.Id, google);
      } catch (e) {
        if (!(e instanceof g.GoogleError)) throw e;
        console.warn("Sesión iniciada, pero no se pudo conectar el calendario de Google.", e.message);
      }
      return redirect(withQuery(back, { auth: "ok" }));
    } catch (e) {
      if (e instanceof AuthError || e instanceof g.GoogleError) return fail(e.message);
      console.error("Error al completar la conexión con Google.", e);
      return fail(signInFlow ? "No se pudo iniciar sesión con Google." : "No se pudo completar la conexión con Google.");
    }
  });

/** Devuelve el estado tras la acción; si Google falla, 409 con el mensaje. */
const guarded = (fn: (uid: number, b: Body | null) => Promise<unknown>, withBody = false) => async (c: Context<Env>) => {
  const uid = c.get("uid");
  const b = withBody ? await readBody(c) : null;
  try {
    await fn(uid, b);
    return json(await g.getStatus(uid));
  } catch (e) {
    if (e instanceof g.GoogleError) return conflict(e.message);
    throw e;
  }
};

export const google = new Hono<Env>()
  .get("/status", async (c) => json(await g.getStatus(c.get("uid"))))
  .post("/connect", async (c) => {
    const b = await readBody(c);
    try {
      return json({ url: await g.buildAuthUrl(B.str(b, "returnUrl")) });
    } catch (e) {
      if (e instanceof g.GoogleError) return conflict(e.message);
      throw e;
    }
  })
  .post("/calendars/refresh", guarded((uid) => g.refreshCalendars(uid)))
  .put("/calendars", guarded((uid, b) => {
    return g.saveSelection(uid, (b!.list("calendarIds") ?? []).filter((x): x is string => typeof x === "string"));
  }, true))
  .put("/target", guarded((uid, b) => g.setDefaultCalendar(uid, B.str(b!, "calendarId") ?? ""), true))
  .post("/refresh", async (c) => {
    await g.trySyncIfStale(c.get("uid"), 0.5);
    return json(await g.getStatus(c.get("uid")));
  })
  .post("/sync", guarded((uid) => g.syncNow(uid)))
  .delete("/", async (c) => {
    await g.disconnect(c.get("uid"));
    return json(await g.getStatus(c.get("uid")));
  });

