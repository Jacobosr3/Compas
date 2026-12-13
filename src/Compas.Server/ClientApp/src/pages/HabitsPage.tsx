import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Topbar } from "../components/Topbar";
import { FitnessTabs } from "../components/FitnessTabs";
import { ConnectionBanner } from "../components/ConnectionBanner";
import { ConfirmModal } from "../components/ConfirmModal";
import { useApiData } from "../hooks/useApiData";
import { goalsApi, habitsApi, pushApi } from "../api";
import { Link } from "react-router-dom";
import type { HabitDto, HabitInput, HabitKind, HabitStatsDto, HabitTime } from "../api/types";
import { errorText } from "../utils/errors";

// ---------------- utilidades de fechas (siempre locales, formato yyyy-MM-dd) ----------------

function ymd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}
function parse(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDays(s: string, n: number): string {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
}
/** Lunes = 0 … domingo = 6. */
function dow(s: string): number {
  return (parse(s).getDay() + 6) % 7;
}

const DAY_SHORT = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
const DAY_LETTER = ["L", "M", "X", "J", "V", "S", "D"];
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

function dayTitle(date: string, today: string): string {
  if (date === today) return "Hoy";
  if (date === addDays(today, -1)) return "Ayer";
  if (date === addDays(today, 1)) return "Mañana";
  const d = parse(date);
  return `${DAY_SHORT[dow(date)]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// ---------------- reglas de un hábito ----------------

function scheduled(h: HabitDto, date: string): boolean {
  return date >= h.startDate && (h.daysMask & (1 << dow(date))) !== 0;
}
function countOf(h: HabitDto, date: string): number {
  return h.counts[date] ?? 0;
}
function isDone(h: HabitDto, count: number): boolean {
  return h.kind === "quit" ? count <= h.target : count >= h.target;
}
/** Franja del momento actual: mañana 5–12, tarde 12–20, noche 20–5. */
function currentPeriod(): HabitTime {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 20) return "afternoon";
  return "night";
}
/** Versión clara del color del hábito para el anillo: los colores oscuros apenas se ven sobre negro. */
function bright(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  let [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (lum >= 0.42) return hex;
  // se acerca al blanco hasta una luminosidad legible, conservando el tono
  const max = Math.max(r, g, b, 1);
  const k = 200 / max;
  [r, g, b] = [r, g, b].map((v) => Math.min(255, Math.round(v * k + 40)));
  return `rgb(${r}, ${g}, ${b})`;
}
function fmt(n: number): string {
  return n.toLocaleString("es-ES");
}

// ---------------- unidades ----------------

function normUnit(u: string | null | undefined): string {
  return (u ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\.$/, "");
}

/** Cantidades rápidas para apuntar según la unidad (ml → 100, 250, 330, 500…). */
function unitPresets(unit: string | null, step: number): number[] {
  const u = normUnit(unit);
  const table: [RegExp, number[]][] = [
    [/^(ml|mililitros?)$/, [100, 250, 330, 500]],
    [/^(cl|centilitros?)$/, [10, 25, 33, 50]],
    [/^(l|litros?)$/, [1, 2]],
    [/^(g|gr|gramos?)$/, [10, 25, 50, 100]],
    [/^(kcal|calorias)$/, [100, 250, 500]],
    [/^(min|mins|minutos?)$/, [5, 10, 15, 30]],
    [/^(h|horas?)$/, [1, 2]],
    [/^(pag|pags|paginas?)$/, [5, 10, 20, 50]],
    [/^(km|kilometros?)$/, [1, 2, 5]],
    [/^(pasos?)$/, [1000, 2000, 5000]],
  ];
  const found = table.find(([rx]) => rx.test(u))?.[1];
  const base = found ?? [step, step * 2, step * 5];
  return [...new Set(base.filter((n) => n > 0))];
}

/** Lo que suma cada toque por defecto para una unidad (ml → 250). */
function defaultStep(unit: string): number {
  const u = normUnit(unit);
  if (/^(ml|mililitros?)$/.test(u)) return 250;
  if (/^(cl|centilitros?)$/.test(u)) return 25;
  if (/^(g|gr|gramos?)$/.test(u)) return 25;
  if (/^(kcal|calorias)$/.test(u)) return 100;
  if (/^(min|mins|minutos?)$/.test(u)) return 10;
  if (/^(pag|pags|paginas?)$/.test(u)) return 10;
  if (/^(pasos?)$/.test(u)) return 1000;
  return 1;
}

// ---------------- filtros ----------------

type StatusFilter = "all" | "pending" | "done";
type TimeFilter = "all" | "now" | HabitTime;

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "pending", label: "No cumplido" },
  { value: "done", label: "Cumplido" },
];
const TIME_OPTIONS: { value: TimeFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "now", label: "Ahora" },
  { value: "any", label: "Cualquier momento" },
  { value: "morning", label: "Mañana" },
  { value: "afternoon", label: "Tarde" },
  { value: "night", label: "Noche" },
];

const FILTER_KEY = "compas.habits.filters";
function loadFilters(): { status: StatusFilter; time: TimeFilter } {
  try {
    const raw = localStorage.getItem(FILTER_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* sin almacenamiento: filtros por defecto */
  }
  return { status: "all", time: "all" };
}

// ---------------- página ----------------

export function HabitsPage() {
  const [anchor, setAnchor] = useState<string | null>(null);
  const week = useApiData(() => habitsApi.week(anchor ?? undefined), [anchor]);
  const goalsWeek = useApiData(() => goalsApi.get("week"), [week.data]);
  const today = week.data?.today ?? ymd(new Date());
  const [selected, setSelected] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [filters, setFilters] = useState(loadFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [editing, setEditing] = useState<HabitDto | "new" | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ordering, setOrdering] = useState(false);
  const [order, setOrder] = useState<number[] | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify(filters));
    } catch {
      /* sin almacenamiento */
    }
  }, [filters]);

  const start = week.data?.start;
  // El día elegido: el que se tocó, si es de esta semana; si no, hoy (o el lunes de otra semana).
  const day = useMemo(() => {
    if (!start) return selected ?? today;
    const end = addDays(start, 6);
    if (selected && selected >= start && selected <= end) return selected;
    return today >= start && today <= end ? today : start;
  }, [selected, start, today]);

  const habits = useMemo(() => week.data?.habits ?? [], [week.data]);
  const categories = useMemo(
    () => [...new Set(habits.map((h) => h.category).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, "es")),
    [habits],
  );
  const activeCategory = category && categories.includes(category) ? category : null;

  const visible = habits.filter((h) => {
    if (!scheduled(h, day)) return false;
    if (activeCategory && h.category !== activeCategory) return false;
    const done = isDone(h, countOf(h, day));
    if (filters.status === "done" && !done) return false;
    if (filters.status === "pending" && done) return false;
    if (filters.time === "now" && h.timeOfDay !== "any" && h.timeOfDay !== currentPeriod()) return false;
    if (filters.time !== "all" && filters.time !== "now" && h.timeOfDay !== filters.time) return false;
    return true;
  });

  const filterLabel =
    filters.status === "all" && filters.time === "all"
      ? "Todos"
      : [STATUS_OPTIONS.find((o) => o.value === filters.status && o.value !== "all")?.label, TIME_OPTIONS.find((o) => o.value === filters.time && o.value !== "all")?.label]
          .filter(Boolean)
          .join(" · ");

  function goWeek(delta: number) {
    const base = start ?? today;
    const next = addDays(base, delta * 7);
    setAnchor(next);
    setSelected(null);
  }

  const openHabit = habits.find((h) => h.id === openId) ?? null;
  const editable = day <= today;

  async function setCount(h: HabitDto, count: number) {
    try {
      await habitsApi.log(h.id, day, { count });
      setError(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      week.reload();
    }
  }

  // Orden: mientras se organiza, la lista local manda; se guarda en cada movimiento.
  const ordered = order ? order.map((id) => habits.find((h) => h.id === id)).filter((h): h is HabitDto => !!h) : habits;
  async function move(index: number, delta: number) {
    const ids = ordered.map((h) => h.id);
    const j = index + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    setOrder(ids);
    try {
      await habitsApi.order(ids);
      setError(null);
    } catch (err) {
      setError(errorText(err));
    }
  }
  function finishOrdering() {
    setOrdering(false);
    setOrder(null);
    week.reload();
  }

  return (
    <main className="main habits-page">
      <Topbar title="Fitness" subtitle="Hábitos que construyes y los que dejas" status={week.status} onRefresh={week.reload} />
      <FitnessTabs />
      {week.status === "error" && <ConnectionBanner message={week.error || ""} />}
      {error && <p className="connector-error">{error}</p>}

      <Link to="/objetivos" className="goals-link">
        <span className="goals-link-icon">🎯</span>
        <span className="goals-link-text">
          <b>Objetivos</b>
          <span>
            {goalsWeek.data && goalsWeek.data.goals.length > 0
              ? `Esta semana: ${goalsWeek.data.goals.filter((g) => g.done).length} de ${goalsWeek.data.goals.length} cumplidos`
              : "Semanales, mensuales y anuales"}
          </span>
        </span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 6l6 6-6 6" />
        </svg>
      </Link>

      <div className="habit-head">
        <button className={"habit-filter-btn" + (filterLabel !== "Todos" ? " active" : "")} onClick={() => setShowFilters(true)}>
          <span>{filterLabel}</span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        <div className="habit-week-nav">
          <button className="habit-nav-arrow" aria-label="Semana anterior" onClick={() => goWeek(-1)}>
            ‹
          </button>
          <button className="habit-day-title" onClick={() => { setAnchor(null); setSelected(null); }} title="Volver a hoy">
            {dayTitle(day, today)}
          </button>
          <button className="habit-nav-arrow" aria-label="Semana siguiente" onClick={() => goWeek(1)}>
            ›
          </button>
        </div>
<div className="habit-head-right">
          {habits.length > 1 && (
            <button
              className={"habit-order-btn" + (ordering ? " active" : "")}
              aria-label="Organizar hábitos"
              title="Organizar hábitos"
              aria-pressed={ordering}
              onClick={() => (ordering ? finishOrdering() : setOrdering(true))}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4" />
              </svg>
            </button>
          )}
          <button className="habit-add-btn" aria-label="Nuevo hábito" title="Nuevo hábito" onClick={() => setEditing("new")}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>
      </div>

      {week.data && (
        <div className="habit-week" role="tablist" aria-label="Días de la semana">
          {week.data.days.map((d, i) => {
            const pct = d.total ? d.done / d.total : 0;
            const num = parse(d.date).getDate();
            const isSel = d.date === day;
            return (
              <button
                key={d.date}
                role="tab"
                aria-selected={isSel}
                className={"habit-day" + (isSel ? " selected" : "") + (d.date === today ? " today" : "") + (d.date > today ? " future" : "")}
                onClick={() => setSelected(d.date)}
              >
                <span className="habit-day-name">{DAY_SHORT[i]}</span>
                <span className="habit-day-ring">
                  <Ring pct={pct} size={40} stroke={3.5} color="var(--habit-accent)" />
                  <span className="habit-day-num">{num}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {categories.length > 0 && (
        <div className="habit-cats">
          <button className={"habit-chip" + (!activeCategory ? " active" : "")} onClick={() => setCategory(null)}>
            Todos
          </button>
          {categories.map((c) => (
            <button key={c} className={"habit-chip" + (activeCategory === c ? " active" : "")} onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
        </div>
      )}

      {week.status === "loading" && !week.data && (
        <div className="empty-state">
          <p>Cargando…</p>
        </div>
      )}

      {week.data && habits.length === 0 && (
        <div className="habit-empty">
          <p>Todavía no tienes hábitos.</p>
          <p className="muted">Añade uno para construirlo (beber agua, leer…) o para dejarlo (picar entre horas, fumar…).</p>
          <button className="btn-primary" onClick={() => setEditing("new")}>
            + Nuevo hábito
          </button>
        </div>
      )}

      {week.data && habits.length > 0 && visible.length === 0 && (
        <p className="habit-none">Ningún hábito para este día con estos filtros.</p>
      )}

      {ordering ? (
        <>
          <div className="habit-order-bar">
            <span>Usa las flechas para cambiar el orden. Se guarda solo.</span>
            <button className="btn-primary btn-small" onClick={finishOrdering}>
              Listo
            </button>
          </div>
          <ul className="habit-list ordering">
            {ordered.map((h, i) => (
              <li key={h.id} className="habit-order-row">
                <div className="habit-card static" style={{ "--hc": h.color, "--fill": "0%" } as React.CSSProperties}>
                  <span className="habit-card-emoji">{h.emoji}</span>
                  <span className="habit-card-name">{h.name}</span>
                  {h.category && <span className="habit-card-cat">{h.category}</span>}
                </div>
                <div className="habit-order-arrows">
                  <button aria-label={`Subir ${h.name}`} disabled={i === 0} onClick={() => void move(i, -1)}>
                    ↑
                  </button>
                  <button aria-label={`Bajar ${h.name}`} disabled={i === ordered.length - 1} onClick={() => void move(i, 1)}>
                    ↓
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <ul className="habit-list">
            {visible.map((h) => (
              <li key={h.id}>
                <HabitCard habit={h} date={day} editable={editable} onOpen={() => setOpenId(h.id)} onSetCount={(c) => setCount(h, c)} />
              </li>
            ))}
          </ul>
          {visible.length > 0 && editable && <p className="habit-swipe-hint">Desliza una tarjeta a la derecha para sumar y a la izquierda para quitar.</p>}
        </>
      )}

      {showFilters && <FilterSheet filters={filters} onChange={setFilters} onClose={() => setShowFilters(false)} />}

      {openHabit && (
        <HabitDetail
          habit={openHabit}
          date={day}
          today={today}
          onClose={() => {
            setOpenId(null);
            week.reload();
          }}
          onEdit={() => setEditing(openHabit)}
          onDeleted={() => {
            setOpenId(null);
            week.reload();
          }}
          onError={setError}
          onSaved={week.reload}
        />
      )}

      {editing && (
        <HabitForm
          habit={editing === "new" ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            week.reload();
          }}
        />
      )}
    </main>
  );
}

// ---------------- anillo de progreso ----------------

export function Ring({ pct, size, stroke, color }: { pct: number; size: number; stroke: number; color: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, pct));
  return (
    <svg className="habit-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--habit-track)" strokeWidth={stroke} />
      {p > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * p} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      )}
    </svg>
  );
}

// ---------------- tarjeta ----------------

/** Tope del deslizador: el objetivo (construir) o el doble del máximo (dejar), para poder pasarse. */
function sliderMax(h: HabitDto): number {
  if (h.kind === "quit") return Math.max(h.target * 2, h.target + 3 * h.step, 1);
  return Math.max(h.target, 1);
}
function snap(h: HabitDto, frac: number): number {
  const max = sliderMax(h);
  if (frac >= 0.985) return max;
  const v = Math.round((frac * max) / h.step) * h.step;
  return Math.max(0, Math.min(max, v));
}

function HabitCard({
  habit: h,
  date,
  editable,
  onOpen,
  onSetCount,
}: {
  habit: HabitDto;
  date: string;
  editable: boolean;
  onOpen: () => void;
  onSetCount: (count: number) => Promise<void>;
}) {
  const saved = countOf(h, date);
  // Valor puesto con el dedo mientras llega la respuesta del servidor.
  const [optimistic, setOptimistic] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ frac: number; count: number } | null>(null);
  const gesture = useRef<{ x: number; y: number; startFrac: number; width: number; active: boolean; id: number } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => setOptimistic(null), [saved]);

  const count = drag?.count ?? optimistic ?? saved;
  const done = isDone(h, count);
  const over = h.kind === "quit" && count > h.target;
  // Construir: se rellena según avanza. Dejar: llena mientras no te pases del límite.
  const restFill = h.kind === "quit" ? (over ? 0 : 1) : h.target ? Math.min(1, count / h.target) : 0;
  const fill = drag ? drag.frac : restFill;

  function onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
    if (!editable || (e.pointerType === "mouse" && e.button !== 0)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    gesture.current = {
      x: e.clientX,
      y: e.clientY,
      startFrac: Math.min(1, count / sliderMax(h)),
      width: rect.width,
      active: false,
      id: e.pointerId,
    };
  }

  function onPointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.active) {
      // Empieza con un gesto claramente horizontal: a la derecha suma, a la izquierda quita. Si es vertical, se deja hacer scroll.
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        gesture.current = null;
        return;
      }
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      // Hacia la izquierda con el contador a cero no hay nada que quitar.
      if (dx < 0 && count === 0) {
        gesture.current = null;
        return;
      }
      g.active = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const frac = Math.max(0, Math.min(1, g.startFrac + dx / g.width));
    const c = snap(h, frac);
    setDrag((d) => (d && d.count === c && Math.abs(d.frac - frac) < 0.002 ? d : { frac, count: c }));
  }

  function end(e: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    const g = gesture.current;
    gesture.current = null;
    if (!g || !g.active) return;
    suppressClick.current = true;
    window.setTimeout(() => (suppressClick.current = false), 50);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const final = drag?.count;
    setDrag(null);
    if (cancelled || final === undefined || final === saved) return;
    setOptimistic(final);
    if (navigator.vibrate) navigator.vibrate(10);
    void onSetCount(final);
  }

  return (
    <button
      className={"habit-card" + (done ? " done" : "") + (over ? " over" : "") + (drag ? " dragging" : "")}
      style={{ "--hc": h.color, "--hf": bright(h.color), "--fill": `${fill * 100}%` } as React.CSSProperties}
      onClick={() => {
        if (suppressClick.current) return;
        onOpen();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => end(e, false)}
      onPointerCancel={(e) => end(e, true)}
    >
      <span className="habit-card-fill" aria-hidden="true" />
      <span className="habit-card-emoji">{h.kind === "quit" && !h.emoji ? "🚫" : h.emoji}</span>
      <span className="habit-card-name">{h.name}</span>
      <span className="habit-card-right">
        {h.streak > 0 && !drag && <span className="habit-card-streak">🔥 {h.streak} {h.streak === 1 ? "día" : "días"}</span>}
        <span className="habit-card-count">
          {fmt(count)}/{fmt(h.target)}
          {h.unit ? ` ${h.unit}` : ""}
        </span>
      </span>
    </button>
  );
}

// ---------------- panel de filtros ----------------

function FilterSheet({
  filters,
  onChange,
  onClose,
}: {
  filters: { status: StatusFilter; time: TimeFilter };
  onChange: (f: { status: StatusFilter; time: TimeFilter }) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="habit-filter-overlay" onClick={onClose}>
      <div className="habit-filter-sheet" role="dialog" aria-label="Filtros" onClick={(e) => e.stopPropagation()}>
        <div className="habit-filter-row">
          <span className="habit-filter-label">Estado</span>
          <div className="habit-filter-seg">
            {STATUS_OPTIONS.map((o) => (
              <button
                key={o.value}
                className={"habit-filter-opt" + (filters.status === o.value ? " active" : "")}
                onClick={() => onChange({ ...filters, status: o.value })}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <div className="habit-filter-row">
          <span className="habit-filter-label">Hora</span>
          <div className="habit-filter-wrap">
            {TIME_OPTIONS.map((o) => (
              <button
                key={o.value}
                className={"habit-filter-opt" + (filters.time === o.value ? " active" : "")}
                onClick={() => onChange({ ...filters, time: o.value })}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// ---------------- detalle: contador del día ----------------

function HabitDetail({
  habit: h,
  date,
  today,
  onClose,
  onEdit,
  onDeleted,
  onError,
  onSaved,
}: {
  habit: HabitDto;
  date: string;
  today: string;
  onClose: () => void;
  onEdit: () => void;
  onDeleted: () => void;
  onError: (e: string | null) => void;
  onSaved: () => void;
}) {
  const [count, setCount] = useState(countOf(h, date));
  const [menu, setMenu] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [panel, setPanel] = useState<"memo" | "stats" | "alarms" | null>(null);
  const [alarms, setAlarms] = useState<string[]>(h.reminders);
  const [note, setNote] = useState(h.notes[date] ?? "");
  const [stats, setStats] = useState<HabitStatsDto | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const future = date > today;

  // Si cambia el hábito desde fuera (p. ej. tras editarlo), el contador se resincroniza.
  useEffect(() => {
    if (pending.current === null) setCount(countOf(h, date));
  }, [h, date]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const value = pending.current;
    if (value === null) return;
    pending.current = null;
    setSaving(true);
    try {
      await habitsApi.log(h.id, date, { count: value });
      onError(null);
      onSaved();
    } catch (err) {
      onError(errorText(err));
    } finally {
      setSaving(false);
    }
  }, [h.id, date, onError, onSaved]);

  const [custom, setCustom] = useState("");
  function addCustom(sign: 1 | -1) {
    const n = Math.round(Number(custom.replace(",", ".")));
    if (!Number.isFinite(n) || n <= 0) return;
    set(count + sign * n);
    setCustom("");
  }

  function set(value: number) {
    if (future) return;
    const v = Math.max(0, value);
    setCount(v);
    pending.current = v;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 450);
  }

  async function close() {
    await flush();
    onClose();
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !confirmDelete) void close();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (panel === "stats" && !stats) habitsApi.stats(h.id).then(setStats).catch((e) => onError(errorText(e)));
  }, [panel, stats, h.id, onError]);

  async function saveAlarms() {
    try {
      await habitsApi.update(h.id, { ...toInput(h), reminders: alarms.filter(Boolean) });
      onError(null);
      onSaved();
      setPanel(null);
    } catch (err) {
      onError(errorText(err));
    }
  }

  async function saveNote() {
    try {
      await habitsApi.log(h.id, date, { note });
      onError(null);
      onSaved();
      setPanel(null);
    } catch (err) {
      onError(errorText(err));
    }
  }

  const done = isDone(h, count);
  const over = h.kind === "quit" && count > h.target;
  const pct = h.kind === "quit" ? (h.target ? count / h.target : count > 0 ? 1 : 0) : h.target ? count / h.target : 0;
  const ringColor = over ? "#ff5a6a" : bright(h.color);

  return createPortal(
    <div className="habit-detail" role="dialog" aria-modal="true" aria-label={h.name} style={{ "--hc": h.color } as React.CSSProperties}>
      <div className="habit-detail-top">
        <button className="habit-round-btn" aria-label="Volver" onClick={() => void close()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <div className="habit-detail-title">
          <span>{h.emoji}</span> {h.name}
        </div>
        <div className="habit-menu-wrap">
          <button className="habit-round-btn" aria-label="Más opciones" onClick={() => setMenu((m) => !m)}>
            <svg viewBox="0 0 24 24" fill="currentColor">
              <circle cx="5" cy="12" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="19" cy="12" r="2" />
            </svg>
          </button>
          {menu && (
            <div className="habit-menu" onClick={() => setMenu(false)}>
              <button onClick={onEdit}>Editar hábito</button>
              <button className="danger" onClick={() => setConfirmDelete(true)}>
                Eliminar
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="habit-detail-day">
        {dayTitle(date, today)}
        {h.kind === "quit" ? " · Dejar" : ""}
        {h.reminders.length > 0 ? ` · ⏰ ${h.reminders.join(" · ")}` : ""}
        {saving ? " · guardando…" : ""}
      </div>

      <div className="habit-detail-center">
        <div className="habit-big-ring">
          <Ring pct={pct} size={280} stroke={20} color={ringColor} />
          <div className="habit-big-inner">
            <span className="habit-big-emoji">{h.emoji}</span>
            <div className="habit-big-row">
              <button className="habit-step" aria-label="Restar" disabled={future || count === 0} onClick={() => set(count - h.step)}>
                −
              </button>
              <span className={"habit-big-count" + (over ? " over" : "")}>{fmt(count)}</span>
              <button className="habit-step" aria-label="Sumar" disabled={future} onClick={() => set(count + h.step)}>
                +
              </button>
            </div>
            <span className="habit-big-target">
              /{fmt(h.target)}
              {h.unit ? ` ${h.unit}` : ""}
            </span>
          </div>
        </div>
        <p className={"habit-detail-state" + (done && !over ? " ok" : "") + (over ? " bad" : "")}>
          {future
            ? "Este día todavía no ha llegado"
            : h.kind === "quit"
              ? over
                ? `Te has pasado del límite (${fmt(h.target)})`
                : h.target === 0
                  ? "Día limpio"
                  : `Dentro del límite: te quedan ${fmt(h.target - count)}`
              : done
                ? "¡Cumplido!"
                : `Te faltan ${fmt(h.target - count)}${h.unit ? ` ${h.unit}` : ""}`}
        </p>
      </div>

      {h.unit && !future && (
        <div className="habit-amounts">
          <div className="habit-amount-chips">
            {unitPresets(h.unit, h.step).map((n) => (
              <button key={n} className="habit-amount-chip" onClick={() => set(count + n)}>
                +{fmt(n)} {h.unit}
              </button>
            ))}
          </div>
          <form
            className="habit-amount-custom"
            onSubmit={(e) => {
              e.preventDefault();
              addCustom(1);
            }}
          >
            <input
              type="number"
              inputMode="decimal"
              min={1}
              placeholder="Otra cantidad"
              aria-label={`Cantidad en ${h.unit}`}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
            />
            <span className="habit-amount-unit">{h.unit}</span>
            <button type="button" className="habit-amount-btn minus" aria-label="Quitar esa cantidad" disabled={!custom || count === 0} onClick={() => addCustom(-1)}>
              −
            </button>
            <button type="submit" className="habit-amount-btn" aria-label="Añadir esa cantidad" disabled={!custom}>
              +
            </button>
          </form>
        </div>
      )}

      <div className="habit-detail-actions">
        <button className="habit-action-icon" aria-label="Poner a cero" title="Poner a cero" disabled={future || count === 0} onClick={() => set(0)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 103-6.7L3 8" />
            <path d="M3 3v5h5" />
          </svg>
        </button>
        <button className="habit-action-main" disabled={future} onClick={() => set(count + h.step)}>
          {h.step > 1 ? `Agregar ${fmt(h.step)}${h.unit ? ` ${h.unit}` : ""}` : "Agregar"}
        </button>
        {h.kind === "build" ? (
          <button className="habit-action-icon" aria-label="Marcar como cumplido" title="Marcar como cumplido" disabled={future || done} onClick={() => set(h.target)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </button>
        ) : (
          <span className="habit-action-icon placeholder" aria-hidden="true" />
        )}
      </div>

      <div className="habit-detail-bottom">
        <button className={"habit-bottom-btn" + (panel === "memo" ? " active" : "")} onClick={() => setPanel(panel === "memo" ? null : "memo")}>
          <span className="habit-bottom-icon memo">📝</span>
          Memo
        </button>
        <button
          className={"habit-bottom-btn" + (panel === "alarms" ? " active" : "")}
          onClick={() => {
            setAlarms(h.reminders);
            setPanel(panel === "alarms" ? null : "alarms");
          }}
        >
          <span className="habit-bottom-icon alarms">⏰</span>
          Alarmas
        </button>
        <button className={"habit-bottom-btn" + (panel === "stats" ? " active" : "")} onClick={() => setPanel(panel === "stats" ? null : "stats")}>
          <span className="habit-bottom-icon stats">📊</span>
          Estadística
        </button>
      </div>

      {panel === "memo" && (
        <div className="habit-panel">
          <h3>Memo · {dayTitle(date, today)}</h3>
          <textarea
            value={note}
            maxLength={500}
            rows={4}
            placeholder={future ? "Este día todavía no ha llegado" : "Cómo te ha ido, qué te ha costado…"}
            disabled={future}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="modal-actions">
            <button className="btn-secondary" onClick={() => setPanel(null)}>
              Cancelar
            </button>
            <button className="btn-primary" disabled={future} onClick={() => void saveNote()}>
              Guardar
            </button>
          </div>
        </div>
      )}

      {panel === "alarms" && (
        <div className="habit-panel">
          <h3>Alarmas</h3>
          <AlarmEditor times={alarms} onChange={setAlarms} />
          <div className="modal-actions">
            <button className="btn-secondary" onClick={() => setPanel(null)}>
              Cancelar
            </button>
            <button className="btn-primary" onClick={() => void saveAlarms()}>
              Guardar
            </button>
          </div>
        </div>
      )}

      {panel === "stats" && (
        <div className="habit-panel">
          <h3>Estadística</h3>
          {!stats ? (
            <p className="muted">Cargando…</p>
          ) : (
            <>
              <div className="habit-stats">
                <div>
                  <b>{stats.currentStreak}</b>
                  <span>Racha actual</span>
                </div>
                <div>
                  <b>{stats.bestStreak}</b>
                  <span>Mejor racha</span>
                </div>
                <div>
                  <b>{stats.daysScheduled30 ? Math.round((stats.daysDone30 / stats.daysScheduled30) * 100) : 0}%</b>
                  <span>Últimos 30 días</span>
                </div>
                <div>
                  <b>{stats.daysDone}</b>
                  <span>Días cumplidos</span>
                </div>
              </div>
              <div className="habit-heat" aria-label="Últimos 35 días">
                {stats.last35.map((d) => (
                  <span
                    key={d.date}
                    title={`${dayTitle(d.date, today)}: ${fmt(d.count)}${h.unit ? ` ${h.unit}` : ""}`}
                    className={"habit-heat-cell" + (d.done ? " done" : d.scheduled ? " miss" : " off") + (d.date === today ? " today" : "")}
                  />
                ))}
              </div>
              <p className="habit-heat-legend muted">Últimos 35 días · el cuadro con borde es hoy</p>
            </>
          )}
        </div>
      )}

      {confirmDelete && (
        <ConfirmModal
          title="Eliminar hábito"
          message={`Se borrará «${h.name}» con todo su historial.`}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            try {
              await habitsApi.remove(h.id);
              onError(null);
              onDeleted();
            } catch (err) {
              onError(errorText(err));
              setConfirmDelete(false);
            }
          }}
        />
      )}
    </div>,
    document.body,
  );
}

// ---------------- alarmas ----------------

function toInput(h: HabitDto): HabitInput {
  return {
    name: h.name,
    emoji: h.emoji,
    color: h.color,
    kind: h.kind,
    category: h.category,
    target: h.target,
    unit: h.unit,
    step: h.step,
    timeOfDay: h.timeOfDay,
    daysMask: h.daysMask,
    reminders: h.reminders,
  };
}

const MAX_ALARMS = 5;

/** Lista de horas de aviso, con el estado de las notificaciones de este usuario. */
function AlarmEditor({ times, onChange }: { times: string[]; onChange: (t: string[]) => void }) {
  const [push, setPush] = useState<{ configured: boolean; devices: number } | null>(null);
  useEffect(() => {
    pushApi.status().then(setPush).catch(() => setPush(null));
  }, []);

  function add() {
    const used = new Set(times);
    // La siguiente hora en punto libre a partir de ahora.
    let hour = (new Date().getHours() + 1) % 24;
    let t = `${String(hour).padStart(2, "0")}:00`;
    for (let i = 0; i < 24 && used.has(t); i++) {
      hour = (hour + 1) % 24;
      t = `${String(hour).padStart(2, "0")}:00`;
    }
    onChange([...times, t]);
  }

  return (
    <div className="habit-alarms">
      {times.length === 0 && <p className="muted habit-alarm-empty">Sin alarmas.</p>}
      {times.map((t, i) => (
        <div className="habit-alarm" key={i}>
          <span aria-hidden="true">⏰</span>
          <input
            type="time"
            value={t}
            aria-label={`Alarma ${i + 1}`}
            onChange={(e) => onChange(times.map((x, j) => (j === i ? e.target.value : x)))}
          />
          <button type="button" className="habit-alarm-del" aria-label="Quitar alarma" onClick={() => onChange(times.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      {times.length < MAX_ALARMS && (
        <button type="button" className="btn-ghost btn-small habit-alarm-add" onClick={add}>
          + Añadir alarma
        </button>
      )}
      <p className="muted habit-alarm-hint">
        Te avisa a esa hora si ese día toca y aún no lo has cumplido. Además, a las 22:45 te avisa de los hábitos que te queden.
        {push && (!push.configured || push.devices === 0) && (
          <>
            {" "}
            <b>Para recibirlas, activa las notificaciones en Perfil.</b>
          </>
        )}
      </p>
    </div>
  );
}

// ---------------- formulario: nuevo / editar ----------------

const COLORS = [
  "#e76a70", "#ef8a6e", "#ecaa60", "#f1bf44", "#6cc56b",
  "#5dcaad", "#4fb1f0", "#4387f6", "#4d65bb", "#8058bb",
  "#b17ddf", "#e690cf", "#88919a", "#95a797", "#a89378",
];
const EMOJIS = ["💧", "📖", "🏃", "🧘", "🪥", "☕", "🥤", "🍎", "😴", "💊", "🚫", "🚬", "🍺", "📱", "🍬", "✍️"];

function HabitForm({
  habit,
  categories,
  onClose,
  onSaved,
}: {
  habit: HabitDto | null;
  categories: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(habit?.name ?? "");
  const [emoji, setEmoji] = useState(habit?.emoji ?? "💧");
  const [kind, setKind] = useState<HabitKind>(habit?.kind ?? "build");
  const [target, setTarget] = useState(String(habit?.target ?? 1));
  const [unit, setUnit] = useState(habit?.unit ?? "");
  const [step, setStep] = useState(String(habit?.step ?? 1));
  // Mientras no toques «Suma cada vez», se ajusta a la unidad (ml → 250, min → 10…).
  const [stepTouched, setStepTouched] = useState(!!habit);
  const [category, setCategory] = useState(habit?.category ?? "");
  const [time, setTime] = useState<HabitTime>(habit?.timeOfDay ?? "any");
  const [mask, setMask] = useState(habit?.daysMask ?? 127);
  const [color, setColor] = useState(habit?.color ?? COLORS[0]);
  const [alarms, setAlarms] = useState<string[]>(habit?.reminders ?? []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const dto: HabitInput = {
      name: name.trim(),
      emoji: emoji.trim() || undefined,
      kind,
      target: Number(target),
      unit: unit.trim() || null,
      step: Number(step) || 1,
      category: category.trim() || null,
      timeOfDay: time,
      daysMask: mask,
      reminders: alarms.filter(Boolean),
      color,
    };
    if (!dto.name) return setErr("Ponle un nombre.");
    if (!Number.isInteger(dto.target) || dto.target < (kind === "quit" ? 0 : 1))
      return setErr(kind === "quit" ? "El límite debe ser 0 o más." : "El objetivo debe ser 1 o más.");
    if (!mask) return setErr("Elige al menos un día.");
    setBusy(true);
    setErr(null);
    try {
      if (habit) await habitsApi.update(habit.id, dto);
      else await habitsApi.create(dto);
      onSaved();
    } catch (ex) {
      setErr(errorText(ex));
      setBusy(false);
    }
  }

  return createPortal(
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <form className="modal habit-form" role="dialog" aria-modal="true" aria-label="Hábito" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <h2>{habit ? "Editar hábito" : "Nuevo hábito"}</h2>

        <div className="segmented habit-kind" role="radiogroup" aria-label="Tipo de hábito">
          <button type="button" role="radio" aria-checked={kind === "build"} className={kind === "build" ? "btn-secondary" : "btn-ghost"} onClick={() => setKind("build")}>
            Construir
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={kind === "quit"}
            className={kind === "quit" ? "btn-secondary" : "btn-ghost"}
            onClick={() => {
              setKind("quit");
              if (!habit && target === "1") setTarget("0");
              if (!habit && emoji === "💧") setEmoji("🚫");
            }}
          >
            Dejar
          </button>
        </div>

        <div className="field habit-form-name">
          <input className="habit-emoji-input" value={emoji} maxLength={8} aria-label="Emoji" onChange={(e) => setEmoji(e.target.value)} />
          <input value={name} maxLength={60} placeholder={kind === "quit" ? "Qué quieres dejar" : "Qué quieres construir"} onChange={(e) => setName(e.target.value)} autoFocus={!habit} />
        </div>
        <div className="habit-emoji-row">
          {EMOJIS.map((em) => (
            <button type="button" key={em} className={"habit-emoji-opt" + (emoji === em ? " active" : "")} onClick={() => setEmoji(em)}>
              {em}
            </button>
          ))}
        </div>

        <div className="form-grid">
          <div className="field">
            <label>{kind === "quit" ? "Máximo al día" : "Objetivo al día"}</label>
            <input type="number" inputMode="numeric" min={kind === "quit" ? 0 : 1} value={target} onChange={(e) => setTarget(e.target.value)} />
          </div>
          <div className="field">
            <label>Unidad (opcional)</label>
            <input
              value={unit}
              maxLength={12}
              placeholder="ml, páginas, min…"
              onChange={(e) => {
                setUnit(e.target.value);
                if (!stepTouched) setStep(String(defaultStep(e.target.value)));
              }}
            />
          </div>
          <div className="field">
            <label>Suma cada vez</label>
            <input type="number" inputMode="numeric" min={1} value={step} onChange={(e) => {
                setStep(e.target.value);
                setStepTouched(true);
              }} />
          </div>
          <div className="field">
            <label>Categoría</label>
            <input value={category} maxLength={30} list="habit-cats" placeholder="Healthy, Desarrollo…" onChange={(e) => setCategory(e.target.value)} />
            <datalist id="habit-cats">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
        </div>
        {kind === "quit" && <p className="muted habit-form-hint">Cuenta como cumplido el día que no pases del máximo (0 = nada).</p>}

        <div className="field">
          <label>Momento del día</label>
          <div className="habit-opts">
            {(
              [
                ["any", "Cualquiera"],
                ["morning", "Mañana"],
                ["afternoon", "Tarde"],
                ["night", "Noche"],
              ] as [HabitTime, string][]
            ).map(([v, l]) => (
              <button type="button" key={v} className={"habit-chip" + (time === v ? " active" : "")} onClick={() => setTime(v)}>
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label>Días</label>
          <div className="habit-days-pick">
            {DAY_LETTER.map((l, i) => (
              <button
                type="button"
                key={l}
                aria-pressed={(mask & (1 << i)) !== 0}
                className={"habit-daypick" + ((mask & (1 << i)) !== 0 ? " active" : "")}
                onClick={() => setMask(mask ^ (1 << i))}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label>Alarmas</label>
          <AlarmEditor times={alarms} onChange={setAlarms} />
        </div>

        <div className="field">
          <label>Color</label>
          <div className="habit-colors">
            {COLORS.map((c) => (
              <button type="button" key={c} aria-label={c} className={"habit-color" + (color === c ? " active" : "")} style={{ "--sw": c } as React.CSSProperties} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>

        {err && <p className="connector-error">{err}</p>}
        <div className="modal-actions">
          <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? "Guardando…" : habit ? "Guardar" : "Crear hábito"}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
