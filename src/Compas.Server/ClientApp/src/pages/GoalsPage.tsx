import { useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Topbar } from "../components/Topbar";
import { FitnessTabs } from "../components/FitnessTabs";
import { ConnectionBanner } from "../components/ConnectionBanner";
import { ConfirmModal } from "../components/ConfirmModal";
import { useApiData } from "../hooks/useApiData";
import { goalsApi, habitsApi } from "../api";
import type { GoalDto, GoalInput, GoalPeriod, HabitDto } from "../api/types";
import { errorText } from "../utils/errors";
import { Ring } from "./HabitsPage";

const PERIODS: { value: GoalPeriod; label: string; every: string }[] = [
  { value: "week", label: "Semana", every: "Repetir cada semana" },
  { value: "month", label: "Mes", every: "Repetir cada mes" },
  { value: "year", label: "Año", every: "Repetir cada año" },
];
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MON_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const EMOJIS = ["🎯", "🏆", "💪", "📚", "💧", "🏃", "🧘", "💰", "🥗", "😴", "✈️", "🧠"];

const parse = (s: string) => new Date(s + "T12:00:00");
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const num = (n: number) => n.toLocaleString("es-ES");

function shift(period: GoalPeriod, start: string, dir: number) {
  const d = parse(start);
  if (period === "week") d.setDate(d.getDate() + 7 * dir);
  else if (period === "month") d.setMonth(d.getMonth() + dir);
  else d.setFullYear(d.getFullYear() + dir);
  return ymd(d);
}

function periodTitle(period: GoalPeriod, start: string, end: string) {
  const s = parse(start);
  const e = parse(end);
  if (period === "year") return String(s.getFullYear());
  if (period === "month") return `${MONTHS[s.getMonth()][0].toUpperCase()}${MONTHS[s.getMonth()].slice(1)} ${s.getFullYear()}`;
  return s.getMonth() === e.getMonth()
    ? `${s.getDate()}–${e.getDate()} ${MON_SHORT[e.getMonth()]}`
    : `${s.getDate()} ${MON_SHORT[s.getMonth()]} – ${e.getDate()} ${MON_SHORT[e.getMonth()]}`;
}

function periodHint(period: GoalPeriod, start: string, end: string, today: string) {
  if (today < start) return "Todavía no ha empezado";
  if (today > end) return "Periodo terminado";
  const left = Math.round((parse(end).getTime() - parse(today).getTime()) / 86400000) + 1;
  const unit = period === "week" ? "semana" : period === "month" ? "mes" : "año";
  return left === 1 ? `Último día ${unit === "semana" ? "de la" : "del"} ${unit}` : `Quedan ${left} días`;
}

export function GoalsPage() {
  const [period, setPeriod] = useState<GoalPeriod>(() => {
    try {
      return (localStorage.getItem("goals.period") as GoalPeriod) || "week";
    } catch {
      return "week";
    }
  });
  const [anchor, setAnchor] = useState<string | null>(null);
  const data = useApiData(() => goalsApi.get(period, anchor ?? undefined), [period, anchor]);
  const habits = useApiData(() => habitsApi.week(), []);
  const [editing, setEditing] = useState<GoalDto | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function pickPeriod(p: GoalPeriod) {
    setPeriod(p);
    setAnchor(null);
    try {
      localStorage.setItem("goals.period", p);
    } catch {
      /* sin almacenamiento */
    }
  }

  const goals = data.data?.goals ?? [];
  const done = goals.filter((g) => g.done).length;
  const isCurrent = data.data ? data.data.today >= data.data.start && data.data.today <= data.data.end : true;

  async function setValue(g: GoalDto, value: number) {
    if (!data.data) return;
    setError(null);
    try {
      await goalsApi.setValue(g.id, data.data.start, Math.max(0, value));
      data.reload();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <main className="main habits-page goals-page">
      <Topbar title="Fitness" subtitle="Objetivos de la semana, el mes y el año" status={data.status} onRefresh={data.reload} />
      <FitnessTabs />
      {data.status === "error" && <ConnectionBanner message={data.error || ""} />}
      {error && <p className="connector-error">{error}</p>}

      <div className="goals-head">
        <Link to="/habitos" className="goals-back" aria-label="Volver a hábitos">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          Hábitos
        </Link>
        <h2>🎯 Objetivos</h2>
        <button className="habit-add-btn" aria-label="Nuevo objetivo" title="Nuevo objetivo" onClick={() => setEditing("new")}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>

      <div className="goals-periods" role="tablist" aria-label="Periodo">
        {PERIODS.map((p) => (
          <button key={p.value} role="tab" aria-selected={period === p.value} className={period === p.value ? "active" : ""} onClick={() => pickPeriod(p.value)}>
            {p.label}
          </button>
        ))}
      </div>

      {data.data && (
        <section className="goals-summary">
          <div className="habit-week-nav">
            <button className="habit-nav-arrow" aria-label="Anterior" onClick={() => setAnchor(shift(period, data.data!.start, -1))}>
              ‹
            </button>
            <button className="habit-day-title" title="Volver al actual" onClick={() => setAnchor(null)}>
              {periodTitle(period, data.data.start, data.data.end)}
            </button>
            <button className="habit-nav-arrow" aria-label="Siguiente" onClick={() => setAnchor(shift(period, data.data!.start, 1))}>
              ›
            </button>
          </div>
          <div className="goals-summary-body">
            <span className="goals-summary-ring">
              <Ring pct={goals.length ? done / goals.length : 0} size={64} stroke={6} color="var(--habit-accent)" />
              <b>
                {done}/{goals.length}
              </b>
            </span>
            <div>
              <p className="goals-summary-title">{goals.length === 0 ? "Sin objetivos" : done === goals.length ? "¡Todos cumplidos!" : `${done} de ${goals.length} cumplidos`}</p>
              <p className="muted">{periodHint(period, data.data.start, data.data.end, data.data.today)}</p>
            </div>
          </div>
        </section>
      )}

      {data.status === "loading" && !data.data && (
        <div className="empty-state">
          <p>Cargando…</p>
        </div>
      )}

      {data.data && goals.length === 0 && (
        <div className="empty-state goals-empty">
          <p>No hay objetivos para {period === "week" ? "esta semana" : period === "month" ? "este mes" : "este año"}.</p>
          <p className="muted">Asócialo a un hábito para que se complete solo, o ponle una meta y apúntala tú.</p>
          <button className="btn-primary" onClick={() => setEditing("new")}>
            Nuevo objetivo
          </button>
        </div>
      )}

      <div className="goals-list">
        {goals.map((g) => (
          <GoalCard key={g.id} goal={g} editable={isCurrent || data.data!.today > data.data!.end} onEdit={() => setEditing(g)} onSet={(v) => setValue(g, v)} />
        ))}
      </div>

      {editing && (
        <GoalForm
          goal={editing === "new" ? null : editing}
          period={period}
          start={data.data?.start}
          habits={habits.data?.habits ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            data.reload();
          }}
        />
      )}
    </main>
  );
}

function GoalCard({ goal: g, editable, onEdit, onSet }: { goal: GoalDto; editable: boolean; onEdit: () => void; onSet: (v: number) => void }) {
  const linked = g.habitId != null;
  const pct = linked ? (g.planned ? g.value / g.planned : 0) : g.target ? g.value / g.target : 0;
  const goalPct = linked ? g.thresholdPct / 100 : 1;
  const color = g.done ? "#4caf7d" : g.failed ? "#e5534b" : (g.habitColor ?? "var(--habit-accent)");
  const step = !linked && g.target >= 20 ? Math.max(1, Math.round(g.target / 10)) : 1;
  const status = g.done ? "Cumplido" : g.failed ? "No cumplido" : "En curso";

  return (
    <article className={"goal-card" + (g.done ? " done" : g.failed ? " failed" : "")}>
      <button className="goal-main" onClick={onEdit} aria-label={`Editar ${g.title}`}>
        <span className="goal-emoji">{g.emoji}</span>
        <span className="goal-text">
          <span className="goal-title">{g.title}</span>
          <span className="goal-sub">
            {linked ? (
              <>
                {g.habitEmoji} {g.habitName} · {g.thresholdPct}% de los días
              </>
            ) : g.target === 1 && !g.unit ? (
              "Por su cuenta"
            ) : (
              <>Meta: {num(g.target)}{g.unit ? ` ${g.unit}` : ""}</>
            )}
            {g.recurring && " · 🔁"}
          </span>
        </span>
        <span className={"goal-status" + (g.done ? " done" : g.failed ? " failed" : "")}>{status}</span>
      </button>

      <div className="goal-bar" aria-hidden="true">
        <span className="goal-bar-fill" style={{ width: `${Math.min(100, pct * 100)}%`, background: color }} />
        {linked && goalPct < 1 && <span className="goal-bar-mark" style={{ left: `${goalPct * 100}%` }} />}
      </div>

      <div className="goal-foot">
        {linked ? (
          <span className="goal-count">
            {g.planned === 0 ? (
              "El hábito no toca ningún día de este periodo"
            ) : (
              <>
                <b>{g.value}</b>/{g.planned} días · {Math.round(pct * 100)}% · necesitas {g.target}
              </>
            )}
          </span>
        ) : g.target === 1 && !g.unit ? (
          <label className="goal-check">
            <input type="checkbox" checked={g.value >= 1} disabled={!editable} onChange={(e) => onSet(e.target.checked ? 1 : 0)} />
            {g.value >= 1 ? "Hecho" : "Márcalo cuando lo consigas"}
          </label>
        ) : (
          <>
            <span className="goal-count">
              <b>{num(g.value)}</b>/{num(g.target)}
              {g.unit ? ` ${g.unit}` : ""}
            </span>
            {editable && (
              <span className="goal-steppers">
                <button aria-label="Restar" onClick={() => onSet(g.value - step)} disabled={g.value <= 0}>
                  −
                </button>
                <button aria-label="Sumar" onClick={() => onSet(g.value + step)}>
                  +{step > 1 ? step : ""}
                </button>
              </span>
            )}
          </>
        )}
      </div>
    </article>
  );
}

function GoalForm({
  goal,
  period: initialPeriod,
  start,
  habits,
  onClose,
  onSaved,
}: {
  goal: GoalDto | null;
  period: GoalPeriod;
  start?: string;
  habits: HabitDto[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(goal?.title ?? "");
  const [emoji, setEmoji] = useState(goal?.emoji ?? "🎯");
  const [period, setPeriod] = useState<GoalPeriod>(goal?.period ?? initialPeriod);
  const [mode, setMode] = useState<"habit" | "own">(goal ? (goal.habitId != null ? "habit" : "own") : habits.length ? "habit" : "own");
  const [habitId, setHabitId] = useState<number | "">(goal?.habitId ?? habits[0]?.id ?? "");
  const [pct, setPct] = useState(goal?.thresholdPct ?? 80);
  const [target, setTarget] = useState(String(goal && goal.habitId == null ? goal.target : 1));
  const [unit, setUnit] = useState(goal?.unit && goal.habitId == null ? goal.unit : "");
  const [recurring, setRecurring] = useState(goal?.recurring ?? true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const habit = habits.find((h) => h.id === habitId);
  const daysPerWeek = habit ? [0, 1, 2, 3, 4, 5, 6].filter((i) => (habit.daysMask & (1 << i)) !== 0).length : 7;
  const approxDays = period === "week" ? daysPerWeek : period === "month" ? Math.round((daysPerWeek * 30) / 7) : Math.round((daysPerWeek * 365) / 7);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (mode === "habit" && habitId === "") {
      setErr("Elige un hábito.");
      return;
    }
    const dto: GoalInput = {
      title: title.trim() || (mode === "habit" && habit ? habit.name : ""),
      emoji,
      period,
      recurring,
      startDate: goal ? goal.startPeriod : start,
      habitId: mode === "habit" ? Number(habitId) : null,
      thresholdPct: pct,
      target: mode === "own" ? Number(target) || 1 : undefined,
      unit: mode === "own" ? unit.trim() || null : null,
    };
    setBusy(true);
    try {
      if (goal) await goalsApi.update(goal.id, dto);
      else await goalsApi.create(dto);
      onSaved();
    } catch (ex) {
      setErr(errorText(ex));
      setBusy(false);
    }
  }

  async function remove() {
    if (!goal) return;
    setBusy(true);
    try {
      await goalsApi.remove(goal.id);
      onSaved();
    } catch (ex) {
      setErr(errorText(ex));
      setBusy(false);
    }
  }

  return createPortal(
    <>
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <form className="modal habit-form goal-form" role="dialog" aria-modal="true" aria-label="Objetivo" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2>{goal ? "Editar objetivo" : "Nuevo objetivo"}</h2>

        <div className="field habit-form-name">
          <input className="habit-emoji-input" value={emoji} maxLength={8} aria-label="Emoji" onChange={(e) => setEmoji(e.target.value)} />
          <input value={title} maxLength={80} placeholder="Qué quieres conseguir" onChange={(e) => setTitle(e.target.value)} autoFocus={!goal} />
        </div>
        <div className="habit-emoji-row">
          {EMOJIS.map((em) => (
            <button type="button" key={em} className={"habit-emoji-opt" + (emoji === em ? " active" : "")} onClick={() => setEmoji(em)}>
              {em}
            </button>
          ))}
        </div>

        <div className="field">
          <label>Periodo</label>
          <div className="segmented" role="radiogroup" aria-label="Periodo">
            {PERIODS.map((p) => (
              <button type="button" key={p.value} role="radio" aria-checked={period === p.value} className={period === p.value ? "btn-secondary" : "btn-ghost"} onClick={() => setPeriod(p.value)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label>Cómo se completa</label>
          <div className="segmented" role="radiogroup" aria-label="Cómo se completa">
            <button type="button" role="radio" aria-checked={mode === "habit"} className={mode === "habit" ? "btn-secondary" : "btn-ghost"} onClick={() => setMode("habit")} disabled={!habits.length}>
              Con un hábito
            </button>
            <button type="button" role="radio" aria-checked={mode === "own"} className={mode === "own" ? "btn-secondary" : "btn-ghost"} onClick={() => setMode("own")}>
              Por su cuenta
            </button>
          </div>
        </div>

        {mode === "habit" ? (
          <>
            <div className="field">
              <label htmlFor="goal-habit">Hábito</label>
              <select id="goal-habit" value={habitId} onChange={(e) => setHabitId(e.target.value ? Number(e.target.value) : "")}>
                {habits.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.emoji} {h.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="goal-pct">
                Cumplirlo el <b>{pct}%</b> de los días
              </label>
              <input id="goal-pct" type="range" min={10} max={100} step={5} value={pct} onChange={(e) => setPct(Number(e.target.value))} />
              <p className="muted habit-form-hint">
                Unos {Math.ceil((approxDays * pct) / 100)} de {approxDays} días {period === "week" ? "a la semana" : period === "month" ? "al mes" : "al año"}. Se completa solo con lo que apuntes en el hábito.
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="form-grid">
              <div className="field">
                <label>Meta</label>
                <input type="number" inputMode="numeric" min={1} value={target} onChange={(e) => setTarget(e.target.value)} />
              </div>
              <div className="field">
                <label>Unidad (opcional)</label>
                <input value={unit} maxLength={12} placeholder="libros, km, €…" onChange={(e) => setUnit(e.target.value)} />
              </div>
            </div>
            <p className="muted habit-form-hint">Con meta 1 y sin unidad es un simple «hecho / no hecho». Si no, vas sumando tú el progreso.</p>
          </>
        )}

        <label className="goal-check goal-repeat">
          <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} />
          {PERIODS.find((p) => p.value === period)!.every}
        </label>

        {err && <p className="connector-error">{err}</p>}
        <div className="modal-actions">
          {goal && (
            <button type="button" className="btn-ghost goal-delete" disabled={busy} onClick={() => setConfirmDelete(true)}>
              Eliminar
            </button>
          )}
          <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "Guardando…" : goal ? "Guardar" : "Crear objetivo"}
          </button>
        </div>
      </form>
    </div>
      {confirmDelete && (
        <ConfirmModal
          title="Eliminar objetivo"
          message={`Se borra «${goal?.title}» de todos los periodos.`}
          confirmLabel="Eliminar"
          onConfirm={remove}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>,
    document.body,
  );
}
