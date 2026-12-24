import { Hono } from "hono";
import { sql, ts } from "../lib/db.ts";
import { B, json, noContent, readBody, text } from "../lib/http.ts";
import { currentSession, dummyHash, type Env, hashPassword, rateLimit, signIn, signOut, verifyPassword } from "../lib/auth.ts";
import { isConfigured as googleConfigured } from "../lib/google.ts";

const MIN_PASSWORD = 10, MAX_PASSWORD = 128;

/** Correos que pueden crear cuenta (COMPAS_ALLOWED_EMAILS, separados por comas). Sin lista, no se crean cuentas nuevas. */
const allowed = () => (Deno.env.get("COMPAS_ALLOWED_EMAILS") ?? "").split(",").map((e) => normalizeEmail(e)).filter(Boolean);
export const registrationOpen = () => allowed().length > 0 || Deno.env.get("COMPAS_OPEN_REGISTRATION") === "1";
export const canRegister = (email: string) => Deno.env.get("COMPAS_OPEN_REGISTRATION") === "1" || allowed().includes(email);
export const normalizeEmail = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();
const validEmail = (e: string) => e.length > 0 && e.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

type User = { Id: number; Email: string; DisplayName: string | null; PasswordHash: string | null };

const status = (u: { Email: string; DisplayName: string | null } | null) => ({
  authenticated: !!u, email: u?.Email ?? null, displayName: u ? u.DisplayName ?? u.Email : null,
  registrationOpen: registrationOpen(), googleConfigured: googleConfigured(),
});

export const auth = new Hono<Env>()
  .get("/status", async (c) => {
    const s = await currentSession(c);
    return json(s ? { ...status({ Email: s.e, DisplayName: s.n }) } : status(null));
  })
  .post("/register", rateLimit("auth", 10), async (c) => {
    const b = await readBody(c);
    const email = normalizeEmail(B.reqStr(b, "email"));
    const password = B.reqStr(b, "password");
    const remember = B.bool(b, "remember") ?? true;
    if (!validEmail(email)) return text("Escribe un correo válido.", 400);
    if (password.length < MIN_PASSWORD) return text(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`, 400);
    if (password.length > MAX_PASSWORD) return text(`La contraseña no puede pasar de ${MAX_PASSWORD} caracteres.`, 400);
    if (!canRegister(email)) return text("El registro está cerrado para este correo.", 403);
    const [exists] = await sql`select 1 from "AppUsers" where "Email" = ${email}`;
    if (exists) return text("Ya existe una cuenta con ese correo. Inicia sesión.", 409);
    const name = (B.str(b, "displayName") ?? "").trim().slice(0, 100) || null;
    const now = new Date();
    const [user] = await sql<User[]>`
      insert into "AppUsers" ("Email", "DisplayName", "PasswordHash", "CreatedAt", "LastLoginAt", "EmailVerified")
      values (${email}, ${name}, ${await hashPassword(password)}, ${ts(now)}, ${ts(now)}, false)
      returning "Id", "Email", "DisplayName", "PasswordHash"`;
    await signIn(c, user, remember);
    return json(status(user));
  })
  .post("/login", rateLimit("auth", 10), async (c) => {
    const b = await readBody(c);
    const email = normalizeEmail(B.reqStr(b, "email"));
    const password = B.reqStr(b, "password");
    const remember = B.bool(b, "remember") ?? true;
    const [user] = await sql<User[]>`select "Id", "Email", "DisplayName", "PasswordHash" from "AppUsers" where "Email" = ${email}`;
    // Siempre se calcula un hash, exista o no el usuario.
    const matches = await verifyPassword(password, user?.PasswordHash ?? (await dummyHash()));
    if (!user?.PasswordHash || !matches) {
      return text("Correo o contraseña incorrectos. Si te registraste con Google, usa «Continuar con Google».", 401);
    }
    await sql`update "AppUsers" set "LastLoginAt" = ${ts(new Date())} where "Id" = ${user.Id}`;
    await signIn(c, user, remember);
    return json(status(user));
  })
  .post("/logout", (c) => {
    signOut(c);
    return noContent();
  });
