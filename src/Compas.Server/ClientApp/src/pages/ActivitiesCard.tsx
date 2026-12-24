import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { activitiesApi } from "../api";
import { useApiData } from "../hooks/useApiData";
import { ConfirmModal } from "../components/ConfirmModal";
import type { ActivityCategory, ActivityFocus, ActivityIntensity, TrainingActivityDto } from "../api/types";
import { toDateInputValue } from "../utils/format";
import { errorText } from "../utils/errors";

const CATEGORY_LABEL: Record<ActivityCategory, string> = {
  cardio: "Cardio",
  team: "Deporte de equipo",
  racket: "Raqueta",
  bodyweight: "Fuerza sin pesas",
  combat: "Combate",
  outdoor: "Montaña y aire libre",
  mobility: "Movilidad",
  other: "Otro",
};
const CATEGORY_EMOJI: Record<ActivityCategory, string> = {
  cardio: "🏃",
  team: "⚽",
  racket: "🎾",
  bodyweight: "🤸",
  combat: "🥊",
  outdoor: "🥾",
  mobility: "🧘",
  other: "💪",
};
const INTENSITY_LABEL: Record<ActivityIntensity, string> = { light: "Suave", moderate: "Moderada", vigorous: "Intensa" };
const FOCUS_LABEL: Record<ActivityFocus, string> = { legs: "Piernas", upper: "Tren superior", full: "Cuerpo entero", core: "Core" };

/** Deportes habituales con su categoría y la zona que más cargan (se pueden escribir otros). */
const KNOWN: { name: string; category: ActivityCategory; focus: ActivityFocus }[] = [
  { name: "Correr", category: "cardio", focus: "legs" },
  { name: "Caminar rápido", category: "cardio", focus: "legs" },
  { name: "Bici", category: "cardio", focus: "legs" },
  { name: "Spinning", category: "cardio", focus: "legs" },
  { name: "Natación", category: "cardio", focus: "full" },
  { name: "Remo", category: "cardio", focus: "full" },
  { name: "Elíptica", category: "cardio", focus: "full" },
  { name: "Comba", category: "cardio", focus: "full" },
  { name: "HIIT", category: "cardio", focus: "full" },
  { name: "Fútbol", category: "team", focus: "legs" },
  { name: "Baloncesto", category: "team", focus: "full" },
  { name: "Balonmano", category: "team", focus: "full" },
  { name: "Voleibol", category: "team", focus: "full" },
  { name: "Pádel", category: "racket", focus: "full" },
  { name: "Tenis", category: "racket", focus: "full" },
  { name: "Bádminton", category: "racket", focus: "full" },
  { name: "Calistenia", category: "bodyweight", focus: "full" },
  { name: "Escalada", category: "bodyweight", focus: "upper" },
  { name: "CrossFit", category: "bodyweight", focus: "full" },
  { name: "Boxeo", category: "combat", focus: "upper" },
  { name: "Artes marciales", category: "combat", focus: "full" },
  { name: "Senderismo", category: "outdoor", focus: "legs" },
  { name: "Esquí", category: "outdoor", focus: "legs" },
  { name: "Surf", category: "outdoor", focus: "upper" },
  { name: "Yoga", category: "mobility", focus: "full" },
  { name: "Pilates", category: "mobility", focus: "core" },
  { name: "Estiramientos", category: "mobility", focus: "full" },
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

/** Lunes de la semana actual, yyyy-MM-dd. */
function weekMonday(): string {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toDateInputValue(d);
}

function fmtDay(date: string): string {
  return new Date(date + "T00:00:00").toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" });
}

/**
 * Otros entrenamientos (cardio, deportes, fuerza sin pesas…). Los de pesas llegan de Hevy. Sus kcal se suman al objetivo de
 * comidas de ese día y la automatización semanal los tiene en cuenta para las cargas de la semana siguiente.
 */
export function ActivitiesCard() {
  const today = toDateInputValue(new Date());
  const from = weekMonday();
  const list = useApiData(() => activitiesApi.list(from, today), []);
  const [editing, setEditing] = useState<TrainingActivityDto | "new" | null>(null);
  const [deleting, setDeleting] = useState<TrainingActivityDto | null>(null);

  const items = list.data ?? [];
  const week = items;
  const weekMin = week.reduce((s, a) => s + a.durationMinutes, 0);
  const weekKcal = week.reduce((s, a) => s + a.calories, 0);

  return (
    <section className="card activities-card">
      <h3>
        Otros entrenamientos
        <button className="btn-secondary btn-small" onClick={() => setEditing("new")}>
          + Añadir
        </button>
      </h3>
      <p className="connector-help">
        Cardio, deportes, fuerza sin pesas… (las pesas ya llegan de Hevy). Sus kcal se suman a tu objetivo de comidas de ese día al momento, y la
        revisión semanal los tiene en cuenta para los pesos de la semana siguiente. Solo se guardan los de esta semana: de las anteriores
        quedan las kcal que sumaron a cada día.
      </p>
      {week.length > 0 && (
        <p className="activities-week">
          Esta semana: <b>{week.length}</b> {week.length === 1 ? "sesión" : "sesiones"} · <b>{weekMin}</b> min · <b>{Math.round(weekKcal)}</b> kcal
        </p>
      )}
      {list.status === "error" && <p className="connector-error">{list.error}</p>}
      {list.status === "ok" && items.length === 0 && <p className="connector-help">Todavía no has apuntado ninguno esta semana.</p>}
      {items.length > 0 && (
        <ul className="activities-list">
          {items.map((a) => (
            <li key={a.id}>
              <button className="activities-row" onClick={() => setEditing(a)}>
                <span className="activities-emoji" aria-hidden="true">
                  {CATEGORY_EMOJI[a.category]}
                </span>
                <span className="activities-main">
                  <b>{a.name}</b>
                  <small>
                    {fmtDay(a.date)} · {a.durationMinutes} min · {INTENSITY_LABEL[a.intensity]}
                    {a.distanceKm != null && ` · ${a.distanceKm.toString().replace(".", ",")} km`}
                  </small>
                </span>
                <span className="activities-kcal">
                  {Math.round(a.calories)} kcal
                  {!a.caloriesManual && <small>estimadas</small>}
                </span>
              </button>
              <button className="btn-ghost" aria-label={`Borrar ${a.name} del ${fmtDay(a.date)}`} onClick={() => setDeleting(a)}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <ActivityModal
          activity={editing === "new" ? null : editing}
          today={today}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            list.reload();
          }}
        />
      )}
      {deleting && (
        <ConfirmModal
          title="Borrar entrenamiento"
          message={`Se borrará ${deleting.name} del ${fmtDay(deleting.date)} y sus kcal dejarán de sumarse al objetivo de ese día.`}
          onConfirm={async () => {
            await activitiesApi.remove(deleting.id);
            setDeleting(null);
            list.reload();
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </section>
  );
}

function ActivityModal({
  activity,
  today,
  onClose,
  onSaved,
}: {
  activity: TrainingActivityDto | null;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const names = useApiData(() => activitiesApi.names(), []);
  const [date, setDate] = useState(activity?.date ?? today);
  const [name, setName] = useState(activity?.name ?? "");
  const [category, setCategory] = useState<ActivityCategory>(activity?.category ?? "cardio");
  const [duration, setDuration] = useState(activity ? String(activity.durationMinutes) : "45");
  const [intensity, setIntensity] = useState<ActivityIntensity>(activity?.intensity ?? "moderate");
  const [focus, setFocus] = useState<ActivityFocus | "">(activity?.bodyFocus ?? "");
  const [distance, setDistance] = useState(activity?.distanceKm != null ? String(activity.distanceKm).replace(".", ",") : "");
  const [kcal, setKcal] = useState(activity?.caloriesManual ? String(Math.round(activity.calories)) : "");
  const [notes, setNotes] = useState(activity?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Sugerencias: lo que ya has usado primero y luego los deportes habituales.
  const used = names.data ?? [];
  const suggestions = [...used.map((u) => u.name), ...KNOWN.map((k) => k.name).filter((k) => !used.some((u) => fold(u.name) === fold(k)))];

  /** Al escribir un deporte conocido se rellenan su categoría y su zona. */
  function pickName(value: string) {
    setName(value);
    const usedHit = used.find((u) => fold(u.name) === fold(value));
    const known = KNOWN.find((k) => fold(k.name) === fold(value));
    if (usedHit) setCategory(usedHit.category);
    else if (known) setCategory(known.category);
    if (known && !focus) setFocus(known.focus);
  }

  const num = (t: string) => (t.trim() === "" ? null : Number(t.replace(",", ".")));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const minutes = num(duration);
    const km = num(distance);
    const cal = num(kcal);
    if (!name.trim()) return setError("Pon el nombre del deporte o actividad.");
    if (minutes == null || !Number.isFinite(minutes) || minutes < 5 || minutes > 600) return setError("La duración tiene que estar entre 5 y 600 minutos.");
    if (km != null && (!Number.isFinite(km) || km < 0)) return setError("La distancia no es válida.");
    if (cal != null && (!Number.isFinite(cal) || cal < 0 || cal > 5000)) return setError("Las kcal tienen que estar entre 0 y 5000.");
    const dto = {
      date,
      name: name.trim(),
      category,
      durationMinutes: Math.round(minutes),
      intensity,
      bodyFocus: focus || null,
      distanceKm: km,
      calories: cal,
      notes: notes.trim() || null,
    };
    setBusy(true);
    setError(null);
    try {
      if (activity) await activitiesApi.update(activity.id, dto);
      else await activitiesApi.create(dto);
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const showDistance = category === "cardio" || category === "outdoor" || distance !== "";

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={activity ? "Editar entrenamiento" : "Nuevo entrenamiento"}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{activity ? "Editar entrenamiento" : "Nuevo entrenamiento"}</h2>
        <form onSubmit={save}>
          <div className="form-grid">
            <div className="field field-wide">
              <label htmlFor="ac-name">Deporte o actividad</label>
              <input
                id="ac-name"
                list="ac-names"
                maxLength={80}
                placeholder="Correr, Pádel, Calistenia…"
                value={name}
                onChange={(e) => pickName(e.target.value)}
                autoFocus={!activity}
              />
              <datalist id="ac-names">
                {suggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="ac-cat">Categoría</label>
              <select id="ac-cat" value={category} onChange={(e) => setCategory(e.target.value as ActivityCategory)}>
                {(Object.keys(CATEGORY_LABEL) as ActivityCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_EMOJI[c]} {CATEGORY_LABEL[c]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ac-date">Día</label>
              <input id="ac-date" type="date" min={weekMonday()} max={today} value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="ac-min">Duración (min)</label>
              <input id="ac-min" inputMode="numeric" value={duration} onChange={(e) => setDuration(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="ac-int">Intensidad</label>
              <select id="ac-int" value={intensity} onChange={(e) => setIntensity(e.target.value as ActivityIntensity)}>
                {(Object.keys(INTENSITY_LABEL) as ActivityIntensity[]).map((i) => (
                  <option key={i} value={i}>
                    {INTENSITY_LABEL[i]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ac-focus">Zona que más trabaja</label>
              <select id="ac-focus" value={focus} onChange={(e) => setFocus(e.target.value as ActivityFocus | "")}>
                <option value="">Sin indicar</option>
                {(Object.keys(FOCUS_LABEL) as ActivityFocus[]).map((f) => (
                  <option key={f} value={f}>
                    {FOCUS_LABEL[f]}
                  </option>
                ))}
              </select>
            </div>
            {showDistance && (
              <div className="field">
                <label htmlFor="ac-km">Distancia (km, opcional)</label>
                <input id="ac-km" inputMode="decimal" value={distance} onChange={(e) => setDistance(e.target.value)} />
              </div>
            )}
            <div className="field">
              <label htmlFor="ac-kcal">kcal (opcional)</label>
              <input id="ac-kcal" inputMode="numeric" placeholder="Se estiman solas" value={kcal} onChange={(e) => setKcal(e.target.value)} />
            </div>
            <div className="field field-wide">
              <label htmlFor="ac-notes">Notas (opcional)</label>
              <input id="ac-notes" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
          </div>
          <p className="connector-help">
            Si dejas las kcal vacías se estiman con tu último peso, la duración y la intensidad (solo lo que gastas por encima del reposo). Si las
            tienes del reloj, ponlas tú.
          </p>
          {error && <p className="connector-error">{error}</p>}
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
