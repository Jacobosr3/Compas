/** Notificaciones push en el navegador: registro del service worker y suscripción del dispositivo. */
import { pushApi } from "../api";

export type PushSupport = "supported" | "ios-needs-install" | "unsupported";

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export function pushSupport(): PushSupport {
  const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  // En iPhone/iPad solo hay push en la app instalada en la pantalla de inicio (iOS 16.4+).
  if (isIOS() && !isStandalone()) return "ios-needs-install";
  return ok ? "supported" : "unsupported";
}

/** Registra sw.js al arrancar la app (no hace nada si el navegador no tiene service workers). */
export function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* sin service worker la app funciona igual, solo sin notificaciones */
    });
  });
}

function keyToBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (!existing) await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "supported") return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

/** Pide permiso (debe llamarse desde un toque del usuario) y suscribe este dispositivo. */
export async function subscribePush(publicKey: string): Promise<PushSubscriptionJSON> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(permission === "denied" ? "denied" : "dismissed");
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(publicKey) }));
  return sub.toJSON();
}

/** Nombre legible del dispositivo para la lista ("iPhone", "Mac · Chrome"…). */
export function deviceLabel(): string {
  const ua = navigator.userAgent;
  const device = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "iPad"
    : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Navegador";
  const browser = /Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return isStandalone() ? `${device} · app` : browser ? `${device} · ${browser}` : device;
}

let lastSync = 0;

/**
 * Si este dispositivo ya tiene permiso de notificaciones, vuelve a mandar su suscripción al servidor (y la crea de
 * nuevo si el navegador la ha perdido). No pide permiso ni muestra nada; como mucho una vez cada 10 minutos.
 */
export async function syncPushSubscription() {
  try {
    if (pushSupport() !== "supported" || Notification.permission !== "granted") return;
    if (Date.now() - lastSync < 10 * 60 * 1000) return;
    lastSync = Date.now();
    const reg = await registration();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const status = await pushApi.status();
      if (!status.configured || !status.publicKey) return;
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(status.publicKey) });
    }
    const json = sub.toJSON();
    if (json.endpoint && json.keys) {
      await pushApi.subscribe({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth }, label: deviceLabel() });
    }
  } catch {
    /* sin conexión o sin permiso: se intenta la próxima vez */
  }
}
