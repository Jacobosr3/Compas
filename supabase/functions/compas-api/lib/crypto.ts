// Cifrado y firmas con una clave derivada del secreto de la función (sin configurar nada aparte).
const enc = new TextEncoder(), dec = new TextDecoder();

function secret() {
  const s = Deno.env.get("COMPAS_SESSION_SECRET") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_DB_URL");
  if (!s) throw new Error("Falta el secreto de la función.");
  return s;
}

const keys = new Map<string, Promise<CryptoKey>>();
async function derive(purpose: string, usage: "aes" | "hmac"): Promise<CryptoKey> {
  const id = `${purpose}:${usage}`;
  if (!keys.has(id)) {
    keys.set(id, (async () => {
      const raw = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`compas:${purpose}:${secret()}`)));
      return usage === "aes"
        ? crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])
        : crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
    })());
  }
  return keys.get(id)!;
}

export const b64url = (u: Uint8Array) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

/** Cifra un texto (AES-GCM). El resultado empieza por "v2." para distinguirlo de lo cifrado por la API .NET. */
export async function protect(purpose: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await derive(purpose, "aes"), enc.encode(text)));
  return `v2.${b64url(iv)}.${b64url(ct)}`;
}

/** Descifra; null si no es de este formato o no se puede leer. */
export async function unprotect(purpose: string, value: string): Promise<string | null> {
  const [v, iv, ct] = value.split(".");
  if (v !== "v2" || !iv || !ct) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64url(iv) as BufferSource }, await derive(purpose, "aes"), unb64url(ct) as BufferSource);
    return dec.decode(pt);
  } catch {
    return null;
  }
}

/** Datos firmados y con caducidad (para el "state" de OAuth y similares). */
export async function seal(purpose: string, data: unknown, lifetimeMs: number): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify({ d: data, x: Date.now() + lifetimeMs })));
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", await derive(purpose, "hmac"), enc.encode(body)));
  return `${body}.${b64url(mac)}`;
}

export async function unseal<T>(purpose: string, value: string | null | undefined): Promise<T | null> {
  if (!value) return null;
  const [body, mac] = value.split(".");
  if (!body || !mac) return null;
  try {
    if (!(await crypto.subtle.verify("HMAC", await derive(purpose, "hmac"), unb64url(mac) as BufferSource, enc.encode(body)))) return null;
    const o = JSON.parse(dec.decode(unb64url(body))) as { d: T; x: number };
    return o.x > Date.now() ? o.d : null;
  } catch {
    return null;
  }
}
