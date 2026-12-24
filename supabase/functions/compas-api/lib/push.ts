// Notificaciones push (Web Push): cifrado aes128gcm (RFC 8291) y firma VAPID (RFC 8292), solo con WebCrypto.
// Claves en las variables PUSH_PUBLIC_KEY (punto P-256 sin comprimir, base64url), PUSH_PRIVATE_KEY (d, base64url) y PUSH_SUBJECT.
import { sql } from "./db.ts";
import { env } from "./config.ts";

export type PushNotification = { title: string; body: string; url?: string | null; tag?: string | null };

type Bytes = Uint8Array<ArrayBuffer>;
const enc = { encode: (t: string) => new TextEncoder().encode(t) as Bytes };
export const pushConfigured = () => !!env("PUSH_PUBLIC_KEY") && !!env("PUSH_PRIVATE_KEY") && !!env("PUSH_SUBJECT");
export const pushPublicKey = () => env("PUSH_PUBLIC_KEY");

export function b64uDecode(s: string): Bytes {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
export function b64uEncode(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const concat = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};

let vapidKey: CryptoKey | null = null;
async function signingKey(): Promise<CryptoKey> {
  if (vapidKey) return vapidKey;
  const pub = b64uDecode(env("PUSH_PUBLIC_KEY"));
  vapidKey = await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", d: env("PUSH_PRIVATE_KEY"), x: b64uEncode(pub.slice(1, 33)), y: b64uEncode(pub.slice(33, 65)), ext: true,
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return vapidKey;
}

async function vapidHeader(endpoint: string): Promise<string> {
  const head = b64uEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64uEncode(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env("PUSH_SUBJECT"),
  })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await signingKey(), enc.encode(`${head}.${body}`)));
  return `vapid t=${head}.${body}.${b64uEncode(sig)}, k=${env("PUSH_PUBLIC_KEY")}`;
}

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, bytes: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** Cifra el mensaje para una suscripción (un solo registro, aes128gcm). */
export async function encrypt(payload: Bytes, p256dh: string, auth: string): Promise<Bytes> {
  const uaPublic = b64uDecode(p256dh), authSecret = b64uDecode(auth);
  const local = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", local.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(payload, new Uint8Array([2]))));
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  return concat(header, asPublic, cipher);
}

export async function countDevices(uid: number) {
  return Number((await sql`select count(*)::int as n from "PushDevices" where "UserId" = ${uid}`)[0].n);
}

export class PushArgError extends Error {}
export async function subscribe(uid: number, endpoint: string, p256dh: string, auth: string, label: string | null) {
  let ok = false;
  try { ok = new URL(endpoint).protocol === "https:"; } catch { /* no es una URL */ }
  if (!ok || endpoint.length > 1000) throw new PushArgError("Suscripción no válida.");
  if (!p256dh.trim() || !auth.trim() || p256dh.length > 200 || auth.length > 100) throw new PushArgError("Faltan las claves de la suscripción.");
  const l = label?.trim() ? label.trim().slice(0, 100) : null;
  const now = sql.typed(new Date(), 1114);
  await sql`insert into "PushDevices" ("UserId", "Endpoint", "P256dh", "Auth", "Label", "CreatedAt")
    values (${uid}, ${endpoint}, ${p256dh}, ${auth}, ${l}, ${now})
    on conflict ("Endpoint") do update set "UserId" = excluded."UserId", "P256dh" = excluded."P256dh", "Auth" = excluded."Auth", "Label" = excluded."Label"`;
}
export async function unsubscribe(uid: number, endpoint: string) {
  await sql`delete from "PushDevices" where "UserId" = ${uid} and "Endpoint" = ${endpoint}`;
}

/** Manda el aviso a todos los dispositivos del usuario; devuelve a cuántos llegó. Nunca lanza por fallos de envío. */
export async function send(uid: number, m: PushNotification): Promise<number> {
  if (!pushConfigured()) return 0;
  const devices = await sql<{ Id: number; Endpoint: string; P256dh: string; Auth: string }[]>`
    select "Id", "Endpoint", "P256dh", "Auth" from "PushDevices" where "UserId" = ${uid}`;
  const payload = enc.encode(JSON.stringify({ title: m.title, body: m.body, url: m.url ?? "/", tag: m.tag ?? null }));
  let sent = 0;
  await Promise.all(devices.map(async (d) => {
    try {
      const headers: Record<string, string> = {
        authorization: await vapidHeader(d.Endpoint), "content-encoding": "aes128gcm", "content-type": "application/octet-stream",
        ttl: String(24 * 3600), urgency: "high",
      };
      if (m.tag) headers.topic = m.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
      const r = await fetch(d.Endpoint, { method: "POST", headers, body: await encrypt(payload, d.P256dh, d.Auth), signal: AbortSignal.timeout(10_000) });
      await r.body?.cancel();
      if (r.ok) {
        sent++;
        await sql`update "PushDevices" set "LastSentAt" = ${sql.typed(new Date(), 1114)} where "Id" = ${d.Id}`;
      } else if (r.status === 404 || r.status === 410) {
        await sql`delete from "PushDevices" where "Id" = ${d.Id}`; // desinstalada o permiso revocado
      } else console.warn(`Push al dispositivo ${d.Id}: HTTP ${r.status}`);
    } catch (e) {
      console.warn(`No se pudo enviar la notificación push al dispositivo ${d.Id}:`, e);
    }
  }));
  return sent;
}
