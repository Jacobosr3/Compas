import { useState } from "react";
import { activitiesApi } from "../api";
import { useApiData } from "../hooks/useApiData";
import { errorText } from "../utils/errors";

/** Meta visual del anillo: no afecta a las kcal (solo suman los pasos que pasan de la base). */
const GOAL = 10000;
const WEEKDAY = ["Do", "Lu", "Ma", "Mi", "Ju", "Vi", "Sá"];

const fmt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

function ago(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "ahora mismo";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

/** Fitness → Entrenamientos: pasos de hoy (NEAT) y de la última semana, enviados desde Salud con un atajo. */
export function StepsCard() {
  const data = useApiData(() => activitiesApi.steps(7), []);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [help, setHelp] = useState(false);

  const o = data.data;
  const today = o?.days[o.days.length - 1];
  const steps = today?.steps ?? 0;
  const r = 34;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, steps / GOAL);
  const max = Math.max(GOAL, ...(o?.days.map((d) => d.steps ?? 0) ?? [0]));
  const weekKcal = o?.days.reduce((s, d) => s + d.calories, 0) ?? 0;
  const withData = o?.days.filter((d) => d.steps != null) ?? [];
  const avg = withData.length ? withData.reduce((s, d) => s + (d.steps ?? 0), 0) / withData.length : 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(value.replace(/[.\s]/g, "").replace(",", "."));
    if (!Number.isFinite(n) || n < 0) {
      setErr("Escribe un número de pasos.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await activitiesApi.setSteps(Math.round(n));
      setEditing(false);
      data.reload();
    } catch (ex) {
      setErr(errorText(ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card steps-card">
      <h3>
        Pasos
        <button
          className="btn-secondary btn-small"
          onClick={() => {
            setValue(today?.steps != null ? String(today.steps) : "");
            setEditing((v) => !v);
            setErr(null);
          }}
        >
          {editing ? "Cancelar" : "Apuntar"}
        </button>
      </h3>

      {data.status === "loading" && <p className="connector-help">Cargando…</p>}
      {data.status === "error" && <p className="connector-error">{data.error}</p>}

      {o && today && (
        <>
          <div className="steps-hero">
            <div className="steps-ring" aria-label={`${fmt(steps)} pasos hoy`}>
              <svg viewBox="0 0 80 80" aria-hidden="true">
                <circle className="track" cx="40" cy="40" r={r} />
                <circle className="arc" cx="40" cy="40" r={r} strokeDasharray={`${pct * c} ${c}`} />
              </svg>
              <span>👣</span>
            </div>
            <div className="steps-main">
              <b>{today.steps == null ? "—" : fmt(steps)}</b>
              <span>pasos hoy</span>
              <p className={today.calories > 0 ? "steps-kcal on" : "steps-kcal"}>
                {today.calories > 0
                  ? `+${fmt(today.calories)} kcal a tu objetivo de comidas`
                  : today.steps == null
                    ? "Aún no ha llegado el dato de hoy"
                    : `Desde ${fmt(o.baseline)} pasos empiezan a sumar kcal`}
              </p>
            </div>
          </div>

          <div className="steps-week" role="img" aria-label="Pasos de los últimos 7 días">
            <i className="steps-base" style={{ bottom: `calc(18px + (100% - 18px) * ${o.baseline / max})` }} />
            {o.days.map((d, i) => {
              const last = i === o.days.length - 1;
              const h = d.steps == null ? 0 : Math.max(4, ((d.steps ?? 0) / max) * 100);
              return (
                <div key={d.date} className={"steps-col" + (last ? " today" : "")}>
                  <div className="steps-bar-wrap">
                    <div className={"steps-bar" + (d.calories > 0 ? " over" : "")} style={{ height: `${h}%` }} title={d.steps == null ? "Sin dato" : `${fmt(d.steps)} pasos`} />
                  </div>
                  <span>{WEEKDAY[new Date(d.date + "T00:00:00").getDay()]}</span>
                </div>
              );
            })}
          </div>
          <p className="activities-week">
            Media 7 días: <b>{withData.length ? fmt(avg) : "—"}</b> pasos · <b>+{fmt(weekKcal)}</b> kcal
            {o.lastSyncAt && <> · actualizado {ago(o.lastSyncAt)}</>}
          </p>
        </>
      )}

      {editing && (
        <form className="steps-edit" onSubmit={save}>
          <input
            type="text"
            inputMode="numeric"
            placeholder="Pasos de hoy"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoFocus
            aria-label="Pasos de hoy"
          />
          <button type="submit" className="btn-primary btn-small" disabled={busy}>
            Guardar
          </button>
        </form>
      )}
      {err && <p className="connector-error">{err}</p>}

      <button type="button" className="steps-help-toggle" onClick={() => setHelp((v) => !v)} aria-expanded={help}>
        {help ? "Ocultar" : "¿Cómo llegan los pasos?"}
      </button>
      {help && (
        <p className="connector-help">
          Un atajo del iPhone lee los pasos de hoy en Salud y los envía a Compás (POST a /api/quick/steps con tu token del atajo de movimientos).
          Solo los que pasan de {o ? fmt(o.baseline) : "5.000"} suman kcal, porque el resto ya va en tu nivel de actividad.
        </p>
      )}
    </section>
  );
}
