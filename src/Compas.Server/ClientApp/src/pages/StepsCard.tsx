import { useState } from "react";
import { activitiesApi } from "../api";
import { useApiData } from "../hooks/useApiData";
import { errorText } from "../utils/errors";
import { toDateInputValue } from "../utils/format";

/** Meta visual del anillo: no afecta a las kcal (solo suman los pasos que pasan de la base). */
const GOAL = 10000;
/** Días que se cargan para poder retroceder sin esperas. */
const HISTORY = 180;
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

function dayLabel(iso: string, back: number): string {
  if (back === 0) return "Hoy";
  if (back === 1) return "Ayer";
  const s = new Date(iso + "T00:00:00").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "short" });
  return s[0].toUpperCase() + s.slice(1);
}

/** Fitness → Entrenamientos: pasos (NEAT) de cada día y de su semana, enviados desde Salud con un atajo. */
export function StepsCard() {
  const data = useApiData(() => activitiesApi.steps(HISTORY), []);
  // Día elegido, contado hacia atrás desde hoy.
  const [back, setBack] = useState(0);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [help, setHelp] = useState(false);

  const o = data.data;
  const n = o?.days.length ?? 0;
  const first = o?.days.findIndex((d) => d.steps != null) ?? -1;
  const maxBack = first < 0 ? 0 : n - 1 - first;
  const day = o?.days[n - 1 - back];
  // Bloques de 7 días que acaban hoy, hace 7 días, etc.
  const weekEnd = n - Math.floor(back / 7) * 7;
  const week = o?.days.slice(Math.max(0, weekEnd - 7), weekEnd) ?? [];
  const steps = day?.steps ?? 0;
  const r = 34;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, steps / GOAL);
  const max = Math.max(GOAL, ...week.map((d) => d.steps ?? 0));
  const weekKcal = week.reduce((s, d) => s + d.calories, 0);
  const withData = week.filter((d) => d.steps != null);
  const avg = withData.length ? withData.reduce((s, d) => s + (d.steps ?? 0), 0) / withData.length : 0;

  function go(to: number) {
    setBack(Math.min(maxBack, Math.max(0, to)));
    setEditing(false);
    setErr(null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const count = Number(value.replace(/[.\s]/g, "").replace(",", "."));
    if (!Number.isFinite(count) || count < 0) {
      setErr("Escribe un número de pasos.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await activitiesApi.setSteps(Math.round(count), day?.date === toDateInputValue(new Date()) ? undefined : day?.date);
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
            setValue(day?.steps != null ? String(day.steps) : "");
            setEditing((v) => !v);
            setErr(null);
          }}
        >
          {editing ? "Cancelar" : day?.steps != null ? "Corregir" : "Apuntar"}
        </button>
      </h3>

      {data.status === "loading" && <p className="connector-help">Cargando…</p>}
      {data.status === "error" && <p className="connector-error">{data.error}</p>}

      {o && day && (
        <>
          <div className="steps-nav">
            <button className="icon-btn" aria-label="Día anterior" onClick={() => go(back + 1)} disabled={back >= maxBack}>
              ‹
            </button>
            <button type="button" className="steps-nav-label" onClick={() => go(0)} disabled={back === 0} aria-live="polite">
              {dayLabel(day.date, back)}
              {back > 0 && <small>Volver a hoy</small>}
            </button>
            <button className="icon-btn" aria-label="Día siguiente" onClick={() => go(back - 1)} disabled={back === 0}>
              ›
            </button>
          </div>
          <div className="steps-hero">
            <div className="steps-ring" aria-label={`${fmt(steps)} pasos`}>
              <svg viewBox="0 0 80 80" aria-hidden="true">
                <circle className="track" cx="40" cy="40" r={r} />
                <circle className="arc" cx="40" cy="40" r={r} strokeDasharray={`${pct * c} ${c}`} />
              </svg>
              <span>👣</span>
            </div>
            <div className="steps-main">
              <b>{day.steps == null ? "—" : fmt(steps)}</b>
              <span>{back === 0 ? "pasos hoy" : "pasos ese día"}</span>
              <p className={day.calories > 0 ? "steps-kcal on" : "steps-kcal"}>
                {day.calories > 0
                  ? `+${fmt(day.calories)} kcal a tu objetivo de comidas`
                  : day.steps == null
                    ? back === 0
                      ? "Aún no ha llegado el dato de hoy"
                      : "Ese día no llegó ningún dato"
                    : `Desde ${fmt(o.baseline)} pasos empiezan a sumar kcal`}
              </p>
            </div>
          </div>

          <div className="steps-week">
            <i className="steps-base" style={{ bottom: `calc(18px + (100% - 18px) * ${o.baseline / max})` }} />
            {week.map((d, i) => {
              const dBack = Math.floor(back / 7) * 7 + week.length - 1 - i;
              const h = d.steps == null ? 0 : Math.max(4, ((d.steps ?? 0) / max) * 100);
              return (
                <button
                  type="button"
                  key={d.date}
                  className={"steps-col" + (dBack === back ? " today" : "")}
                  onClick={() => go(dBack)}
                  disabled={dBack > maxBack}
                  aria-pressed={dBack === back}
                  aria-label={`${dayLabel(d.date, dBack)}: ${d.steps == null ? "sin dato" : `${fmt(d.steps)} pasos`}`}
                >
                  <div className="steps-bar-wrap">
                    <div className={"steps-bar" + (d.calories > 0 ? " over" : "")} style={{ height: `${h}%` }} title={d.steps == null ? "Sin dato" : `${fmt(d.steps)} pasos`} />
                  </div>
                  <span>{WEEKDAY[new Date(d.date + "T00:00:00").getDay()]}</span>
                </button>
              );
            })}
          </div>
          <p className="activities-week">
            {back < 7 ? "Media 7 días" : "Media de esos 7 días"}: <b>{withData.length ? fmt(avg) : "—"}</b> pasos · <b>+{fmt(weekKcal)}</b> kcal
            {back < 7 && o.lastSyncAt && <> · actualizado {ago(o.lastSyncAt)}</>}
          </p>
        </>
      )}

      {editing && (
        <form className="steps-edit" onSubmit={save}>
          <input
            type="text"
            inputMode="numeric"
            placeholder={back === 0 ? "Pasos de hoy" : "Pasos de ese día"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoFocus
            aria-label="Pasos del día"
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
