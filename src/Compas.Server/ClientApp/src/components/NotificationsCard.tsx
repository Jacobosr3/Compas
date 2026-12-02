import { useEffect, useState } from "react";
import { pushApi } from "../api";
import { useApiData } from "../hooks/useApiData";
import { errorText } from "../utils/errors";
import { currentSubscription, deviceLabel, pushSupport, subscribePush } from "../utils/push";

type Local = "checking" | "on" | "off" | "denied";

/** Activar las notificaciones push en este dispositivo: comidas analizadas por Claude y resumen de la semana. */
export function NotificationsCard() {
  const status = useApiData(() => pushApi.status(), []);
  const support = pushSupport();
  const [local, setLocal] = useState<Local>("checking");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (support !== "supported") return;
    if (Notification.permission === "denied") {
      setLocal("denied");
      return;
    }
    currentSubscription()
      .then((sub) => setLocal(sub && Notification.permission === "granted" ? "on" : "off"))
      .catch(() => setLocal("off"));
  }, [support]);

  // Si este dispositivo ya estaba suscrito, se vuelve a enviar la suscripción (por si la API la perdió o cambió de cuenta).
  useEffect(() => {
    if (local !== "on" || !status.data?.configured) return;
    currentSubscription()
      .then((sub) => {
        const json = sub?.toJSON();
        if (json?.endpoint && json.keys) return pushApi.subscribe({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth }, label: deviceLabel() });
      })
      .catch(() => {});
  }, [local, status.data?.configured]);

  async function enable() {
    if (!status.data?.publicKey) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const json = await subscribePush(status.data.publicKey);
      if (!json.endpoint || !json.keys) throw new Error("El navegador no devolvió la suscripción.");
      await pushApi.subscribe({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth }, label: deviceLabel() });
      setLocal("on");
      status.reload();
      await pushApi.test().catch(() => {});
      setInfo("Listo. Te hemos enviado una notificación de prueba.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "denied") setLocal("denied");
      else if (msg === "dismissed") setError("No has dado permiso. Vuelve a pulsar el botón y elige «Permitir».");
      else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await pushApi.unsubscribe(sub.endpoint).catch(() => {});
        await sub.unsubscribe();
      }
      setLocal("off");
      status.reload();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await pushApi.test();
      setInfo("Enviada. Debería llegarte en unos segundos.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const devices = status.data?.devices ?? 0;

  return (
    <section className="card notif-card">
      <h3>
        Notificaciones
        {local === "on" && <span className="notif-on">● Activadas en este dispositivo</span>}
      </h3>
      <p className="connector-help">Compás te avisa cuando terminan las automatizaciones de Claude: comidas registradas y listas para revisar, y la progresión semanal de tus entrenos.</p>

      {status.status === "loading" && <p className="connector-help">Comprobando…</p>}

      {status.data && !status.data.configured && <p className="connector-help">Las notificaciones aún no están configuradas en el servidor.</p>}

      {status.data?.configured && support === "ios-needs-install" && (
        <p className="connector-help">
          En iPhone las notificaciones solo funcionan en la app instalada: en Safari, pulsa <b>Compartir</b> → <b>Añadir a pantalla de inicio</b>, abre Compás desde ese icono y vuelve aquí.
        </p>
      )}

      {status.data?.configured && support === "unsupported" && <p className="connector-help">Este navegador no admite notificaciones push.</p>}

      {status.data?.configured && support === "supported" && (
        <>
          {local === "denied" && (
            <p className="connector-help">
              Has bloqueado las notificaciones de Compás. Para activarlas: en iPhone, <b>Ajustes → Notificaciones → Compás</b>; en el ordenador, desde el candado de la barra de direcciones.
            </p>
          )}
          <div className="actions-inline">
            {local === "off" && (
              <button className="btn-primary" onClick={enable} disabled={busy}>
                {busy ? "Activando…" : "Activar notificaciones"}
              </button>
            )}
            {local === "on" && (
              <>
                <button className="btn-secondary" onClick={test} disabled={busy}>
                  Enviar una de prueba
                </button>
                <button className="btn-ghost" onClick={disable} disabled={busy}>
                  Desactivar en este dispositivo
                </button>
              </>
            )}
          </div>
          {devices > 0 && (
            <p className="connector-help" style={{ marginTop: 10 }}>
              {devices === 1 ? "1 dispositivo recibe avisos." : `${devices} dispositivos reciben avisos.`}
            </p>
          )}
        </>
      )}

      {info && <p className="notif-info">{info}</p>}
      {error && <p className="connector-error">{error}</p>}
    </section>
  );
}
