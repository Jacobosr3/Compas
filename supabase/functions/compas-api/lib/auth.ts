import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { sql } from "./db.ts";
import { text } from "./http.ts";

// ---------------- Contraseñas: PBKDF2-SHA256, el mismo formato que la API .NET (v1.iteraciones.sal.hash) ----------------

const ITERATIONS = 600_000;
const enc = new TextEncoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number, bytes: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, bytes * 8));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `v1.${ITERATIONS}.${b64(salt)}.${b64(await pbkdf2(password, salt, ITERATIONS, 32))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(".");
  if (parts.length !== 4 || parts[0] !== "v1" || !/^\d+$/.test(parts[1])) return false;
  try {
    const salt = unb64(parts[2]), expected = unb64(parts[3]);
    const actual = await pbkdf2(password, salt, Number(parts[1]), expected.length);
    let diff = actual.length ^ expected.length;
    for (let i = 0; i < expected.length; i++) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

let dummy: string | null = null;
/** Hash de relleno: se comprueba contra él cuando el correo no existe, para tardar lo mismo. */
export async function dummyHash() { return (dummy ??= await hashPassword("relleno-sin-uso")); }

// ---------------- Tokens de los atajos y del conector (se guarda el SHA-256 en hexadecimal, como .NET) ----------------

export async function sha256Hex(value: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(value)));
  return Array.from(h, (x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export const McpPrefix = "cmp_", QuickPrefix = "cmq_", ExpensePrefix = "cmf_", WidgetPrefix = "cmw_";

/** Usuario dueño de un token con ese prefijo, o null. Actualiza "último uso" como mucho cada 5 minutos. */
export async function resolveToken(token: string | null | undefined, prefix: string): Promise<number | null> {
  if (!token || !token.startsWith(prefix)) return null;
  const hash = await sha256Hex(token);
  const [row] = await sql<{ Id: number; UserId: number; LastUsedAt: Date | null }[]>`
    select "Id", "UserId", "LastUsedAt" from "ApiTokens" where "TokenHash" = ${hash}`;
  if (!row) return null;
  if (!row.LastUsedAt || Date.now() - row.LastUsedAt.getTime() > 5 * 60_000) {
    await sql`update "ApiTokens" set "LastUsedAt" = ${sql.typed(new Date(), 1114)} where "Id" = ${row.Id}`;
  }
  return row.UserId;
}

/** Token de la cabecera Authorization: Bearer … */
export function bearer(c: Context): string | null {
  const h = c.req.header("authorization") ?? "";
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : null;
}

// ---------------- Sesión: cookie firmada (HMAC-SHA256), HttpOnly, SameSite=Lax ----------------

export const COOKIE = "compas.sid";
const REMEMBER_DAYS = 90, SESSION_HOURS = 12;

let keyPromise: Promise<CryptoKey> | null = null;
function hmacKey() {
  // La clave sale de un secreto que ya tiene la función (no hay que configurar nada): la clave de servicio de Supabase.
  const secret = Deno.env.get("COMPAS_SESSION_SECRET") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_DB_URL");
  if (!secret) throw new Error("Falta el secreto de sesión.");
  return (keyPromise ??= crypto.subtle
    .importKey("raw", enc.encode("compas-session-v1:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]));
}
const b64url = (u: Uint8Array) => b64(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s: string) => unb64(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));

type Session = { u: number; e: string; n: string; p: boolean; x: number; i: number };

async function sign(s: Session): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(s)));
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode(body)));
  return `${body}.${b64url(mac)}`;
}

async function unsign(value: string | undefined): Promise<Session | null> {
  if (!value) return null;
  const [body, mac] = value.split(".");
  if (!body || !mac) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(), unb64url(mac) as BufferSource, enc.encode(body));
    if (!ok) return null;
    const s = JSON.parse(new TextDecoder().decode(unb64url(body))) as Session;
    return s.x > Date.now() ? s : null;
  } catch {
    return null;
  }
}

const secure = () => Deno.env.get("COMPAS_INSECURE_COOKIES") !== "1";

/** Las cookies se apuntan en el contexto y se añaden a la respuesta final (ver app.ts). */
function pushCookie(c: Context, value: string) {
  const list = (c.get("setCookies") as string[] | undefined) ?? [];
  list.push(value);
  c.set("setCookies", list);
}
const attrs = () => `; path=/; samesite=lax; httponly${secure() ? "; secure" : ""}`;

async function writeCookie(c: Context, s: Session) {
  pushCookie(c, `${COOKIE}=${await sign(s)}${s.p ? `; expires=${new Date(s.x).toUTCString()}` : ""}${attrs()}`);
}

export async function signIn(c: Context, user: { Id: number; Email: string; DisplayName: string | null }, remember: boolean) {
  const life = remember ? REMEMBER_DAYS * 86_400_000 : SESSION_HOURS * 3_600_000;
  await writeCookie(c, { u: user.Id, e: user.Email, n: user.DisplayName ?? user.Email, p: remember, i: Date.now(), x: Date.now() + life });
}

export function signOut(c: Context) {
  pushCookie(c, `${COOKIE}=; expires=Thu, 01 Jan 1970 00:00:00 GMT${attrs()}`);
}

/** Sesión válida de la petición (firma correcta, sin caducar y el usuario sigue existiendo con ese correo). */
export async function currentSession(c: Context): Promise<Session | null> {
  const s = await unsign(getCookie(c, COOKIE));
  if (!s) return null;
  const [row] = await sql`select 1 from "AppUsers" where "Id" = ${s.u} and "Email" = ${s.e}`;
  if (!row) {
    signOut(c);
    return null;
  }
  // Renovación deslizante, como la cookie de .NET: pasada la mitad de su vida, se emite de nuevo.
  const life = s.x - s.i;
  if (Date.now() - s.i > life / 2) await writeCookie(c, { ...s, i: Date.now(), x: Date.now() + life });
  return s;
}

export type Env = { Variables: { uid: number; session: Session | null; setCookies: string[] } };

/** Exige sesión: 401 si no la hay (la app vuelve a la pantalla de acceso). */
export const requireUser: MiddlewareHandler<Env> = async (c, next) => {
  const s = await currentSession(c);
  if (!s) return new Response(null, { status: 401 });
  c.set("uid", s.u);
  c.set("session", s);
  await next();
};

// ---------------- Freno de intentos (por instancia y dirección) ----------------

const windows = new Map<string, { start: number; count: number }>();
export function rateLimit(policy: string, limit: number): MiddlewareHandler {
  return async (c, next) => {
    const ip = c.req.header("x-compas-client-ip") || c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "desconocida";
    const key = `${policy}:${ip}`, now = Date.now();
    const w = windows.get(key);
    if (!w || now - w.start > 60_000) windows.set(key, { start: now, count: 1 });
    else if (++w.count > limit) return text("Demasiados intentos. Espera un minuto e inténtalo de nuevo.", 429);
    await next();
  };
}
