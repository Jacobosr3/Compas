import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Topbar } from "../components/Topbar";
import { ConnectionBanner } from "../components/ConnectionBanner";
import { ConfirmModal } from "../components/ConfirmModal";
import { useApiData } from "../hooks/useApiData";
import { plannerApi, projectsApi, remindersApi, workItemsApi } from "../api";
import { ReminderRow } from "../components/Reminders";
import { overdueReminders, remindersOn } from "../utils/reminders";
import type { AppleReminderDto, PlanEntryDto, ProjectDto, WorkItemDto } from "../api/types";
import { SubtasksModal, TaskModal } from "../components/TaskParts";
import { fmtDateLong, fmtDuration, totalMinutes, fmtTime, mondayOf, toDateInputValue } from "../utils/format";

const TIME_KEY = "compas.planTime";
const PROJECTS_KEY = "compas.planProjects";

type TimeInput = { hours: string; minutes: string };

function readSavedTime(): TimeInput {
  try {
    const saved = JSON.parse(localStorage.getItem(TIME_KEY) ?? "null");
    if (typeof saved?.hours === "string" && typeof saved?.minutes === "string") return saved;
  } catch {
    /* sin almacenamiento o dato corrupto: se empieza sin límite */
  }
  return { hours: "", minutes: "" };
}

/** Proyectos elegidos la última vez que se planificó desde ahora (0 = sin proyecto); vacío = todos. */
function readSavedProjects(): number[] {
  try {
    const saved = JSON.parse(localStorage.getItem(PROJECTS_KEY) ?? "[]");
    if (Array.isArray(saved) && saved.every((n) => Number.isInteger(n))) return saved;
  } catch {
    /* sin almacenamiento o dato corrupto: todos los proyectos */
  }
  return [];
}

/** Minutos a dedicar a tareas según lo escrito; undefined = sin límite. */
function budgetFrom(t: TimeInput): number | undefined {
  const min = Math.max(0, Math.round(Number(t.hours))) * 60 + Math.max(0, Math.round(Number(t.minutes)));
  return min > 0 ? min : undefined;
}

const PLANNER_INFO = (
  <>
    <section className="info-section">
      <h3>Cómo se organiza el día</h3>
      <p>
        El planificador reparte tus tareas pendientes y programadas entre los huecos libres del día, desde
        las 08:00 y sin hora de fin (hasta medianoche). Los eventos de la agenda son fijos y nunca se mueven. Tras 90 min seguidos de tareas añade un
        descanso de 15 min.
      </p>
    </section>

    <section className="info-section">
      <h3>En qué orden elige las tareas</h3>
      <p>En cada hueco coloca la primera tarea de esta lista que quepa, aplicando los criterios por orden:</p>
      <ol>
        <li>
          <b>Fecha de vencimiento.</b> Antes la que vence antes: primero las vencidas, luego hoy, mañana y
          así. Se compara el día, no la hora. Las tareas sin fecha van al final.
        </li>
        <li>
          <b>Prioridad.</b> Con el mismo día de vencimiento: urgente, alta, media y baja, en ese orden.
        </li>
        <li>
          <b>Duración.</b> Con el mismo día y la misma prioridad, la tarea más corta primero.
        </li>
      </ol>
      <p>
        Por ejemplo, una tarea de prioridad baja que vence hoy se coloca antes que una urgente que vence
        mañana. Si la tarea que toca no cabe en el hueco (antes de un evento o dentro del tiempo que has
        indicado), se coloca la siguiente de la lista que sí quepa. El motivo de cada elección aparece en el
        plan. Si cambias el orden a mano, tu orden manda sobre estas reglas.
      </p>
    </section>

    <section className="info-section">
      <h3>Tiempo para tareas</h3>
      <p>
        Indica en horas y minutos cuánto quieres dedicar a tareas. El planificador no pasa de ese total
        (los descansos no cuentan) y deja el resto como hueco libre. Si cabe una tarea, se coloca, por
        pequeña que sea. Con el campo vacío no hay límite y se rellena todo el día. Las tareas que se
        quedan fuera vuelven a Pendiente.
      </p>
    </section>

    <section className="info-section">
      <h3>Los botones</h3>
      <dl>
        <dt>Plan del día</dt>
        <dd>
          Crea el plan de hoy desde cero, empezando a las 08:00 y sin límite de tiempo para tareas: reparte
          todas las que caben hasta medianoche.
        </dd>
        <dt>Plan semanal</dt>
        <dd>
          Reparte las tareas pendientes desde ahora hasta el domingo, día a día y sin límite de tiempo, con el
          orden de vencimiento, prioridad y duración. Una tarea con fecha de vencimiento se coloca dos días
          antes si hay hueco; si vence en menos de dos días, lo antes posible. Las tareas sin fecha rellenan
          los huecos. Cada día empieza a las 08:00 y respeta los eventos de la agenda. Lo que no entre esta
          semana (o venza más adelante) se queda pendiente. El resultado se ve día a día en «Tu semana».
        </dd>
        <dt>Planificar desde ahora</dt>
        <dd>
          Pregunta cuánto tiempo quieres dedicar a tareas y reparte las pendientes desde la hora actual, sin
          pasar de ese tiempo. Lo que no quepa hoy pasa al día siguiente, desde las 00:00. Úsalo cuando cambie algo a mitad de día: una tarea urgente,
          una reunión nueva o un retraso.
        </dd>
      </dl>
      <p>
        Cada vez que usas «Plan del día», «Plan semanal» o «Planificar desde ahora» se crea un plan nuevo, y lo que cambia de hueco respecto al
        anterior se marca como «Reordenado».
      </p>
    </section>

    <section className="info-section">
      <h3>Cambiar el orden a mano</h3>
      <p>
        En «Tu día» puedes arrastrar una tarea o usar las flechas ↑ ↓. El plan se recoloca desde su primer
        bloque con tu orden, respetando los eventos fijos y el tiempo indicado. Los eventos y los descansos
        no se pueden mover. Si una tarea ya no cabe en su sitio, se coloca la siguiente de tu lista que sí.
      </p>
    </section>

    <section className="info-section">
      <h3>Qué no se planifica</h3>
      <p>
        Las tareas completadas, canceladas o en curso, y las que tienen una estimación de 0 min.
      </p>
    </section>
  </>
);

function greeting(d: Date): string {
  const h = d.getHours();
  return h < 6 ? "Buenas noches" : h < 13 ? "Buenos días" : h < 21 ? "Buenas tardes" : "Buenas noches";
}

export function TodayPage() {
  const plan = useApiData(() => plannerApi.today(), []);
  const projects = useApiData(() => projectsApi.list(), []);
  const inbox = useApiData(() => workItemsApi.inbox(), []);
  const allTasks = useApiData(() => workItemsApi.list(), []);
  const reminders = useApiData(() => remindersApi.list(), []);
  const [quickTitle, setQuickTitle] = useState("");
  const [time, setTime] = useState(readSavedTime);
  const [savedProjectIds, setSavedProjectIds] = useState(readSavedProjects);
  const navigate = useNavigate();
  // Mes que muestra el mini calendario (0 = el actual).
  const [monthOffset, setMonthOffset] = useState(0);
  const [replanning, setReplanning] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [editingTask, setEditingTask] = useState<WorkItemDto | null>(null);
  const [stepsTaskId, setStepsTaskId] = useState<number | null>(null);
  // Tiempo máximo a dedicar a tareas del plan actual, en minutos; undefined = sin límite.
  // Solo lo fija "Planificar desde ahora"; "Plan del día" lo borra.
  const budget = budgetFrom(time);
  // Proyectos del plan actual. Se descartan los que ya no existen para no acabar con un plan vacío.
  // Los proyectos completados (y archivados) no se ofrecen para planificar.
  const plannableProjects = (projects.data ?? []).filter((p) => p.status !== "Completed" && p.status !== "Archived");
  const planProjectIds = projects.data
    ? savedProjectIds.filter((id) => id === 0 || plannableProjects.some((p) => p.id === id))
    : savedProjectIds;
  // La tarjeta lateral de proyectos tampoco muestra los completados.
  const openProjects = (projects.data ?? []).filter((p) => p.status !== "Completed");

  function changeProjects(next: number[]) {
    setSavedProjectIds(next);
    try {
      localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
    } catch {
      /* sin almacenamiento: solo se pierde la preferencia */
    }
  }

  function changeTime(next: TimeInput) {
    setTime(next);
    try {
      localStorage.setItem(TIME_KEY, JSON.stringify(next));
    } catch {
      /* sin almacenamiento: solo se pierde la preferencia */
    }
  }

  /** Plan completo desde las 08:00, sin límite de tiempo para tareas y con todos los proyectos. */
  function generatePlan() {
    changeTime({ hours: "", minutes: "" });
    changeProjects([]);
    runAction(() => plannerApi.generate(), reloadAll);
  }

  /** Programa lo que queda de la semana (hasta el domingo), sin límite de tiempo y con todos los proyectos. */
  function planWeek() {
    changeTime({ hours: "", minutes: "" });
    changeProjects([]);
    runAction(() => plannerApi.week(), reloadAll);
  }

  /** Marca como completada una tarea del plan. */
  function completeTask(task: WorkItemDto) {
    runAction(
      () =>
        workItemsApi.update(task.id, {
          title: task.title,
          description: task.description,
          projectId: task.projectId,
          priority: task.priority,
          estimatedHours: task.estimatedHours,
          estimatedMinutes: task.estimatedMinutes,
          dueDate: task.dueDate,
          status: "Completed",
        }),
      reloadAll,
    );
  }

  function confirmReplan(next: TimeInput, projectIds: number[]) {
    changeTime(next);
    changeProjects(projectIds);
    setReplanning(false);
    runAction(() => plannerApi.replan(budgetFrom(next), projectIds), reloadAll);
  }

  const status = plan.status === "error" || projects.status === "error" || inbox.status === "error"
    ? "error"
    : plan.status === "loading" || projects.status === "loading" || inbox.status === "loading"
      ? "loading"
      : "ok";

  function reloadAll() {
    plan.reload();
    projects.reload();
    inbox.reload();
    allTasks.reload();
    reminders.reload();
  }

  async function quickAdd() {
    const title = quickTitle.trim();
    if (!title) return;
    await runAction(() => workItemsApi.create({ title, priority: "Medium", estimatedHours: 0, estimatedMinutes: 30 }), () => {
      setQuickTitle("");
      inbox.reload();
    });
  }

  const now = new Date();
  const entries = plan.data?.entries ?? [];
  // Recordatorios de Apple: arriba los vencidos y los de hoy sin hora (y todos los de hoy si no hay plan);
  // los de hoy con hora se intercalan en la línea de tiempo.
  const todayKey = toDateInputValue(new Date());
  const todayAll = remindersOn(reminders.data?.items, todayKey);
  const todayReminders = [
    ...overdueReminders(reminders.data?.items, todayKey),
    ...todayAll.filter((r) => !r.dueTime || entries.length === 0),
  ];
  const reminderDays = new Set((reminders.data?.items ?? []).filter((r) => !r.isCompleted && r.dueDate).map((r) => r.dueDate!));

  const year = now.getFullYear();
  const month = now.getMonth();
  const shown = new Date(year, month + monthOffset, 1);
  const shownYear = shown.getFullYear();
  const shownMonth = shown.getMonth();
  const daysInMonth = new Date(shownYear, shownMonth + 1, 0).getDate();
  const firstDayOfWeek = (shown.getDay() + 6) % 7;
  const monthName = shown.toLocaleString("es-ES", { month: "long" });
  // Semanas del mes: el lunes de cada fila (una fila = una semana, que se abre en la Agenda).
  const weekRows = Array.from({ length: Math.ceil((firstDayOfWeek + daysInMonth) / 7) }, (_, w) => {
    const monday = new Date(shownYear, shownMonth, w * 7 - firstDayOfWeek + 1);
    const cells = Array.from({ length: 7 }, (_, d) => {
      const day = w * 7 + d - firstDayOfWeek + 1;
      return day >= 1 && day <= daysInMonth ? day : null;
    });
    return { monday, cells };
  });
  const thisMonday = mondayOf(now).getTime();

  /** Abre la semana elegida en la Agenda a pantalla completa. */
  function openWeek(monday: Date) {
    // Se pide aquí, dentro del clic, porque el navegador solo concede la pantalla completa a un gesto del usuario.
    document.documentElement.requestFullscreen?.().catch(() => {
      /* si no la concede, la Agenda se abre igualmente ampliada dentro de la ventana */
    });
    // Al salir de la pantalla completa, la Agenda devuelve a esta pantalla.
    navigate(`/agenda?vista=semana&semana=${toDateInputValue(monday)}&completa=1`, { state: { returnTo: "/" } });
  }

  return (
    <main className="main main-wide">
      <Topbar title={greeting(now)} subtitle={fmtDateLong(now)} status={status} onRefresh={reloadAll} info={PLANNER_INFO} />

      {status === "error" && <ConnectionBanner message={plan.error || projects.error || inbox.error || ""} />}

      <div className="today-grid">
        <div className="today-main">
          <NowCard
            entries={entries}
            loading={plan.status === "loading"}
            pendingCount={inbox.data?.length ?? 0}
            pendingMinutes={(inbox.data ?? []).reduce((sum, t) => sum + totalMinutes(t), 0)}
            onGenerate={generatePlan}
            onReplan={() => setReplanning(true)}
            onWeek={planWeek}
            onClear={() => setClearing(true)}
          />

          <div className="section-head">
            <h2>{planSpansDays(entries) >= 3 ? "Tu semana" : "Tu día"}</h2>
          </div>
          {todayReminders.length > 0 && (
            <div className="today-reminders">
              <div className="today-reminders-head">
                🔔 Recordatorios de hoy <span className="muted">· no ocupan tiempo en el plan</span>
              </div>
              {todayReminders.map((r) => (
                <ReminderRow key={r.id} r={r} showDay={r.dueDate !== todayKey} />
              ))}
            </div>
          )}
          <Timeline
            entries={entries}
            reminders={reminders.data?.items}
            tasksById={new Map((allTasks.data ?? []).map((t) => [t.id, t]))}
            onEdit={setEditingTask}
            onSteps={(t) => setStepsTaskId(t.id)}
            onComplete={completeTask}
            loading={plan.status === "loading"}
            onReorder={(ids) => runAction(() => plannerApi.reorder(ids, budget, planProjectIds), reloadAll)}
          />
        </div>

        <aside className="today-side">
          <div className="card glass">
            <h3>
              Proyectos <span>{projects.data ? `${openProjects.length} activos` : "—"}</span>
            </h3>
            {openProjects.length === 0 ? (
              <div className="empty-mini">No tienes proyectos abiertos.</div>
            ) : (
              openProjects.slice(0, 5).map((p) => {
                const pct = Math.round(p.progressPercent);
                return (
                  <Link key={p.id} to={`/proyectos/${p.id}`} className="proj-row" style={{ ["--c" as string]: p.colorHex }}>
                    <div className="proj-ring" style={{ ["--deg" as string]: `${pct * 3.6}deg` }}>
                      <span>{pct}%</span>
                    </div>
                    <div className="proj-info">
                      <div className="proj-name">{p.name}</div>
                      <div className="proj-sub">
                        {p.completedWorkItems}/{p.totalWorkItems} tareas
                      </div>
                    </div>
                  </Link>
                );
              })
            )}
          </div>

          <div className="card glass">
            <h3>
              Bandeja <span>{inbox.data ? `${inbox.data.length} pendientes` : "—"}</span>
            </h3>
            {!inbox.data || inbox.data.length === 0 ? (
              <div className="empty-mini">La bandeja está vacía.</div>
            ) : (
              inbox.data.slice(0, 5).map((t) => (
                <div
                  key={t.id}
                  className="inbox-row clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => setEditingTask(t)}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      setEditingTask(t);
                    }
                  }}
                >
                  <span className="inbox-dot" />
                  <span className="inbox-title">{t.title}</span>
                  {t.subtasks.length > 0 && (
                    <button
                      className="tag tag-button"
                      aria-haspopup="dialog"
                      aria-label={`Ver pasos de "${t.title}"`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setStepsTaskId(t.id);
                      }}
                    >
                      ☑ {t.subtasks.filter((s) => s.isCompleted).length}/{t.subtasks.length}
                    </button>
                  )}
                  <span className="mono inbox-est">{fmtDuration(totalMinutes(t))}</span>
                </div>
              ))
            )}
            <div className="quick-add">
              <input
                placeholder="Nueva tarea…"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && quickAdd()}
              />
              <button onClick={quickAdd}>Añadir</button>
            </div>
          </div>

          <div className="card glass">
            <div className="mini-cal-nav">
              <button className="btn-ghost mini-cal-arrow" aria-label="Mes anterior" onClick={() => setMonthOffset((o) => o - 1)}>
                ‹
              </button>
              <h3 style={{ textTransform: "capitalize" }}>
                {monthName} {shownYear}
              </h3>
              <button className="btn-ghost mini-cal-arrow" aria-label="Mes siguiente" onClick={() => setMonthOffset((o) => o + 1)}>
                ›
              </button>
            </div>
            {monthOffset !== 0 && (
              <button className="link-btn mini-cal-today" onClick={() => setMonthOffset(0)}>
                Volver al mes actual
              </button>
            )}
            <div className="mini-cal">
              <div className="mini-cal-head">
                {["L", "M", "X", "J", "V", "S", "D"].map((d) => (
                  <span key={d} className="d" style={{ fontWeight: 600 }}>{d}</span>
                ))}
              </div>
              {weekRows.map(({ monday, cells }) => (
                <button
                  key={monday.getTime()}
                  className={"mini-week" + (monday.getTime() === thisMonday ? " current" : "")}
                  title="Abrir esta semana a pantalla completa"
                  aria-label={`Abrir la semana del ${monday.toLocaleDateString("es-ES", { day: "numeric", month: "long" })} a pantalla completa`}
                  onClick={() => openWeek(monday)}
                >
                  {cells.map((day, i) => (
                    <span
                      key={i}
                      className={
                        "d" +
                        (day === null ? " pad" : "") +
                        (day !== null && shownYear === year && shownMonth === month && day === now.getDate() ? " today" : "") +
                        (day !== null && reminderDays.has(toDateInputValue(new Date(shownYear, shownMonth, day))) ? " has-reminder" : "")
                      }
                    >
                      {day ?? ""}
                    </span>
                  ))}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {editingTask && (
        <TaskModal
          task={editingTask}
          projects={projects.data ?? []}
          onClose={() => setEditingTask(null)}
          onSaved={reloadAll}
        />
      )}

      {stepsTaskId !== null && allTasks.data?.find((t) => t.id === stepsTaskId) && (
        <SubtasksModal
          task={allTasks.data.find((t) => t.id === stepsTaskId)!}
          onClose={() => setStepsTaskId(null)}
          onChanged={reloadAll}
        />
      )}

      {clearing && (
        <ConfirmModal
          title="Vaciar programadas"
          message="¿Vaciar el plan de hoy? Las tareas programadas volverán a la bandeja."
          confirmLabel="Vaciar"
          onConfirm={async () => {
            await plannerApi.clear();
            reloadAll();
          }}
          onCancel={() => setClearing(false)}
        />
      )}

      {replanning && (
        <ReplanModal
          initial={time}
          initialProjectIds={planProjectIds}
          projects={plannableProjects}
          onConfirm={confirmReplan}
          onCancel={() => setReplanning(false)}
        />
      )}
    </main>
  );
}

async function runAction(action: () => Promise<unknown>, after: () => void) {
  try {
    await action();
    after();
  } catch (err) {
    alert("No se pudo completar la acción: " + (err instanceof Error ? err.message : String(err)));
  }
}

/** Resumen del plan de hoy: qué está planificado y qué queda pendiente, con las acciones del plan. */
function NowCard({
  entries,
  loading,
  pendingCount,
  pendingMinutes,
  onGenerate,
  onReplan,
  onWeek,
  onClear,
}: {
  entries: PlanEntryDto[];
  loading: boolean;
  /** Tareas pendientes de planificar (la bandeja) y su duración total estimada. */
  pendingCount: number;
  pendingMinutes: number;
  onGenerate: () => void;
  onReplan: () => void;
  onWeek: () => void;
  onClear: () => void;
}) {
  if (loading) {
    return (
      <section className="now-card">
        <div className="empty-state">
          <p>Cargando el plan de hoy…</p>
        </div>
      </section>
    );
  }

  const tasks = entries.filter((e) => e.kind === "Task");
  const plannedCount = tasks.length;
  const plannedMinutes = tasks.reduce(
    (sum, e) => sum + Math.round((new Date(e.end).getTime() - new Date(e.start).getTime()) / 60000),
    0,
  );
  const first = tasks.length > 0 ? new Date(Math.min(...tasks.map((e) => new Date(e.start).getTime()))) : null;
  const last = tasks.length > 0 ? new Date(Math.max(...tasks.map((e) => new Date(e.end).getTime()))) : null;
  const spills = first !== null && last !== null && first.toDateString() !== last.toDateString();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const extraDays = first && last ? Math.round((startOfDay(last) - startOfDay(first)) / 86400000) : 0;
  const range = first && last ? `${fmtTime(first.toISOString())} — ${fmtTime(last.toISOString())}${spills ? ` (+${extraDays} ${extraDays === 1 ? "día" : "días"})` : ""}` : null;

  const total = pendingCount + plannedCount;
  const pct = total > 0 ? plannedCount / total : 0;
  const circumference = 2 * Math.PI * 42;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  const planned = plannedCount > 0;
  const title = planned ? "Planificado" : pendingCount > 0 ? "Listo para planificar" : "Todo al día";
  const sub = planned
    ? `${plural(plannedCount, "tarea", "tareas")} (${fmtDuration(plannedMinutes)}) entre las ${fmtTime(first!.toISOString())} y las ${fmtTime(last!.toISOString())}${spills ? (extraDays === 1 ? ", continúa al día siguiente" : `, continúa durante ${extraDays} días más`) : ""}.`
    : pendingCount > 0
      ? `Tienes ${plural(pendingCount, "tarea pendiente", "tareas pendientes")} (${fmtDuration(pendingMinutes)}).`
      : "No hay tareas pendientes. Añade alguna desde la bandeja o usa «Plan del día».";

  return (
    <section className="now-card">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 24, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0, flex: "1 1 380px" }}>
          <div className="now-eyebrow">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M3 10h18M8 3v4M16 3v4" />
            </svg>
            Plan de hoy
          </div>
          <h2 className="now-title">{title}</h2>
          <div className="now-sub">{sub}</div>
          <div className="chips">
            {planned && (
              <>
                <span className="chip">
                  <b>{plural(plannedCount, "tarea", "tareas")}</b> planificadas
                </span>
                <span className="chip">
                  <b>{fmtDuration(plannedMinutes)}</b> de trabajo
                </span>
              </>
            )}
            <span className="chip">
              <b>{plural(pendingCount, "tarea", "tareas")}</b> pendientes
            </span>
            {!planned && pendingMinutes > 0 && (
              <span className="chip">
                <b>{fmtDuration(pendingMinutes)}</b> por planificar
              </span>
            )}
          </div>
          <PlanActions divider primaryGenerate={!planned} onGenerate={onGenerate} onReplan={onReplan} onWeek={onWeek} onClear={onClear} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
          <div style={{ position: "relative", width: 96, height: 96 }}>
            <svg width="96" height="96" viewBox="0 0 96 96" style={{ transform: "rotate(-90deg)" }}>
              <circle cx="48" cy="48" r="42" fill="none" strokeWidth="6" style={{ stroke: "var(--line)" }} />
              <circle
                cx="48"
                cy="48"
                r="42"
                fill="none"
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - pct)}
                style={{ stroke: "var(--color-accent)", transition: "stroke-dashoffset .4s linear" }}
              />
            </svg>
            <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
              <span className="mono" style={{ fontSize: 18, fontWeight: 600 }}>
                {planned ? plannedCount : pendingCount}
              </span>
              <span style={{ fontSize: 12, color: "var(--muted)" }}>{planned ? "planificadas" : "pendientes"}</span>
            </div>
          </div>
          {range && (
            <div className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>
              {range}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** Acciones sobre el plan del día: viven en la tarjeta superior para que no haya botones repetidos. */
function PlanActions({
  primaryGenerate = false,
  divider = false,
  onGenerate,
  onReplan,
  onWeek,
  onClear,
}: {
  primaryGenerate?: boolean;
  divider?: boolean;
  onGenerate: () => void;
  onReplan: () => void;
  onWeek: () => void;
  onClear: () => void;
}) {
  return (
    <div className={"plan-actions" + (divider ? " with-divider" : "")}>
      <button className={primaryGenerate ? "btn-primary" : "btn-secondary"} onClick={onGenerate}>
        Plan del día
      </button>
      <button className="btn-secondary" onClick={onWeek} title="Reparte las tareas pendientes hasta el domingo">
        Plan semanal
      </button>
      <button className="btn-secondary" onClick={onReplan}>
        Planificar desde ahora
      </button>
      <button className="btn-ghost" onClick={onClear}>
        Vaciar programadas
      </button>
    </div>
  );
}

/** Pregunta cuánto tiempo dedicar a tareas y planifica desde la hora actual. */
function ReplanModal({
  initial,
  initialProjectIds,
  projects,
  onConfirm,
  onCancel,
}: {
  initial: TimeInput;
  initialProjectIds: number[];
  projects: ProjectDto[];
  onConfirm: (time: TimeInput, projectIds: number[]) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [projectIds, setProjectIds] = useState(initialProjectIds);
  const budget = budgetFrom(draft);

  function toggleProject(id: number) {
    setProjectIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  const projectHint =
    projectIds.length === 0
      ? "Todos los proyectos"
      : projectIds.map((id) => (id === 0 ? "Sin proyecto" : projects.find((p) => p.id === id)?.name ?? "")).filter(Boolean).join(", ");

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCancel();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="replan-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // Enter sobre un botón (chips, +/−) debe activar ese botón, no planificar.
          if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) onConfirm(draft, projectIds);
        }}
      >
        <h2 id="replan-title">Planificar desde ahora</h2>
        <p className="confirm-message">
          Son las <b>{fmtTime(new Date().toISOString())}</b>. Se reparten tus tareas pendientes desde esta hora,
          respetando los eventos de la agenda. Lo que no quepa hoy pasa al día siguiente, desde las 00:00.
        </p>
        <div className="budget-box">
          <div className="budget-text">
            <span className="budget-label">Proyectos</span>
            <span className="budget-hint">{projectHint}</span>
          </div>
          <div className="budget-presets" role="group" aria-label="Proyectos a planificar">
            <button
              type="button"
              className={"tag tag-button" + (projectIds.length === 0 ? " active" : "")}
              aria-pressed={projectIds.length === 0}
              onClick={() => setProjectIds([])}
            >
              Todos los proyectos
            </button>
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                className={"tag tag-button" + (projectIds.includes(p.id) ? " active" : "")}
                aria-pressed={projectIds.includes(p.id)}
                onClick={() => toggleProject(p.id)}
              >
                {p.name}
              </button>
            ))}
            <button
              type="button"
              className={"tag tag-button" + (projectIds.includes(0) ? " active" : "")}
              aria-pressed={projectIds.includes(0)}
              onClick={() => toggleProject(0)}
            >
              Sin proyecto
            </button>
          </div>
        </div>
        <TimeBudgetField time={draft} budget={budget} onChange={setDraft} />
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onCancel}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={() => onConfirm(draft, projectIds)}>
            Planificar
          </button>
        </div>
      </div>
    </div>
  );
}

/** Tiempo que el usuario quiere dedicar a tareas: horas + minutos, sin límites. Vacío = sin límite. */
function TimeBudgetField({
  time,
  budget,
  onChange,
}: {
  time: TimeInput;
  budget?: number;
  onChange: (next: TimeInput) => void;
}) {
  const total = budget ?? 0;

  /** Fija el total en minutos repartiéndolo en horas y minutos; 0 = sin límite (campos vacíos). */
  function setTotal(minutes: number) {
    const m = Math.max(0, Math.min(minutes, 99 * 60 + 59));
    onChange(m === 0 ? { hours: "", minutes: "" } : { hours: String(Math.floor(m / 60)), minutes: String(m % 60) });
  }

  return (
    <div className="budget-box">
      <div className="budget-text">
        <span className="budget-label">Tiempo para tareas</span>
        <span className="budget-hint">
          {budget ? `Máximo ${fmtDuration(budget)}` : "Sin límite"}
        </span>
      </div>
      <div className="budget-inputs">
        <div className="budget-unit">
          <button type="button" className="step-btn" aria-label="Quitar una hora" disabled={total < 60} onClick={() => setTotal(total - 60)}>
            −
          </button>
          <input
            type="number"
            min={0}
            placeholder="0"
            aria-label="Horas para tareas"
            value={time.hours}
            onChange={(e) => onChange({ ...time, hours: e.target.value })}
          />
          <span>h</span>
          <button type="button" className="step-btn" aria-label="Añadir una hora" onClick={() => setTotal(total + 60)}>
            +
          </button>
        </div>
        <div className="budget-unit">
          <button type="button" className="step-btn" aria-label="Quitar 5 minutos" disabled={total === 0} onClick={() => setTotal(total - 5)}>
            −
          </button>
          <input
            type="number"
            min={0}
            placeholder="0"
            aria-label="Minutos para tareas"
            value={time.minutes}
            onChange={(e) => onChange({ ...time, minutes: e.target.value })}
          />
          <span>min</span>
          <button type="button" className="step-btn" aria-label="Añadir 5 minutos" onClick={() => setTotal(total + 5)}>
            +
          </button>
        </div>
      </div>
      <div className="budget-presets" role="group" aria-label="Tiempos habituales">
        {[30, 60, 120, 240].map((m) => (
          <button
            key={m}
            type="button"
            className={"tag tag-button" + (total === m ? " active" : "")}
            aria-pressed={total === m}
            onClick={() => setTotal(m)}
          >
            {fmtDuration(m)}
          </button>
        ))}
        <button
          type="button"
          className={"tag tag-button" + (total === 0 ? " active" : "")}
          aria-pressed={total === 0}
          onClick={() => setTotal(0)}
        >
          Sin límite
        </button>
      </div>
    </div>
  );
}

/** Días naturales que abarca el plan (del primer al último bloque, ambos incluidos). */
function planSpansDays(entries: PlanEntryDto[]): number {
  if (entries.length === 0) return 0;
  const day = (iso: string) => {
    const d = new Date(iso);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  };
  return Math.round((day(entries[entries.length - 1].start) - day(entries[0].start)) / 86400000) + 1;
}

/** Etiqueta de un día del plan: "Mañana" o "Sábado 24 de octubre" (y "Hoy · …" cuando el plan abarca varios días). */
function planDayLabel(date: Date, today: Date, multiDay = false): string {
  const days = Math.round(
    (new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() -
      new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) /
      86400000,
  );
  if (days === 0 && multiDay) return `Hoy · ${fmtDateLong(date)}`;
  if (days === 1) return "Mañana";
  return fmtDateLong(date);
}

/** Hora de inicio de un bloque; al pasar el ratón por encima muestra la hora de finalización. */
function TimelineTime({ entry }: { entry: PlanEntryDto }) {
  return (
    <div className="tl-time" title={`Termina a las ${fmtTime(entry.end)}`}>
      <span className="tl-time-start">{fmtTime(entry.start)}</span>
      <span className="tl-time-end" aria-label={`Termina a las ${fmtTime(entry.end)}`}>
        {fmtTime(entry.end)}
      </span>
    </div>
  );
}

function Timeline({
  entries,
  loading,
  tasksById,
  onEdit,
  onSteps,
  onComplete,
  onReorder,
  reminders,
}: {
  entries: PlanEntryDto[];
  /** Recordatorios de Apple con hora: se intercalan como avisos, no son bloques del plan. */
  reminders?: AppleReminderDto[];
  loading: boolean;
  /** Tareas completas (con subtareas) para abrirlas desde su bloque. */
  tasksById: Map<number, WorkItemDto>;
  onEdit: (task: WorkItemDto) => void;
  onSteps: (task: WorkItemDto) => void;
  onComplete: (task: WorkItemDto) => void;
  onReorder: (workItemIds: number[]) => void;
}) {
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);

  if (loading) {
    return (
      <div className="timeline">
        <div className="empty-state">
          <p>Cargando línea de tiempo…</p>
        </div>
      </div>
    );
  }

  if (entries.length === 0) {
    return (
      <div className="timeline">
        <div className="empty-state">
          <p>Todavía no hay nada planificado para hoy.</p>
        </div>
      </div>
    );
  }

  const now = new Date();
  let dividerShown = false;

  // Un plan de varios días (p. ej. "Plan semanal") se ve día a día, cada uno con su cabecera y su resumen,
  // igual que se ve hoy; los días intermedios sin nada también aparecen.
  const dayKey = (d: Date) => d.toDateString();
  const multiDay = new Set(entries.map((e) => dayKey(new Date(e.start)))).size > 1;
  const daySummary = new Map<string, { count: number; minutes: number }>();
  for (const e of entries) {
    if (e.kind !== "Task") continue;
    const key = dayKey(new Date(e.start));
    const cur = daySummary.get(key) ?? { count: 0, minutes: 0 };
    cur.count += 1;
    cur.minutes += Math.round((new Date(e.end).getTime() - new Date(e.start).getTime()) / 60000);
    daySummary.set(key, cur);
  }
  const dayHeader = (date: Date) => {
    const sum = daySummary.get(dayKey(date));
    return (
      <div className="tl-day" key={"day-" + dayKey(date)}>
        {planDayLabel(date, now, multiDay)}
        {multiDay && (
          <span className="tl-day-sum">
            {sum ? `${sum.count} ${sum.count === 1 ? "tarea" : "tareas"} · ${fmtDuration(sum.minutes)}` : "Sin tareas"}
          </span>
        )}
      </div>
    );
  };

  // Solo las tareas se pueden mover; los eventos fijos de la agenda no.
  const taskIds = entries.filter((e) => e.kind === "Task" && e.workItemId != null).map((e) => e.workItemId!);
  const canReorder = taskIds.length > 1;

  // Recordatorios con hora dentro de los días del plan, en orden: se pintan justo antes del bloque que empieza después.
  const firstDay = new Date(entries[0].start);
  firstDay.setHours(0, 0, 0, 0);
  const lastDay = new Date(entries[entries.length - 1].start);
  lastDay.setHours(23, 59, 59, 999);
  const timedReminders = (reminders ?? [])
    .filter((r) => r.dueDate && r.dueTime)
    .map((r) => ({ r, at: new Date(`${r.dueDate}T${r.dueTime}:00`) }))
    .filter((x) => x.at >= firstDay && x.at <= lastDay)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  let reminderIdx = 0;
  const takeRemindersUntil = (limit: Date | null) => {
    const out: typeof timedReminders = [];
    while (reminderIdx < timedReminders.length && (limit === null || timedReminders[reminderIdx].at <= limit)) out.push(timedReminders[reminderIdx++]);
    return out;
  };
  const reminderItem = ({ r, at }: (typeof timedReminders)[number]) => (
    <div className={"tl-item tl-reminder" + (r.isCompleted ? " done" : "")} key={"rem-" + r.id}>
      <div className="tl-time">
        <span className="tl-time-start">{at.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}</span>
      </div>
      <div className="tl-dot" />
      <div className="tl-block reminder">
        <span aria-hidden="true">{r.isCompleted ? "✓" : "🔔"}</span>
        <span className="tl-reminder-title">{r.title}</span>
        <span className="tag">Recordatorio</span>
      </div>
    </div>
  );

  function moveTo(id: number, toIndex: number) {
    const next = taskIds.filter((x) => x !== id);
    next.splice(toIndex, 0, id);
    if (next.some((x, i) => x !== taskIds[i])) onReorder(next);
  }

  return (
    <div className="timeline">
      {entries.map((entry, index) => {
        const start = new Date(entry.start);
        const end = new Date(entry.end);
        const isCurrent = start <= now && now < end;
        // El plan puede seguir en días posteriores: se separa con el nombre del día.
        const previousDay = (index === 0 ? now : new Date(entries[index - 1].start)).toDateString();
        const showDay = multiDay ? index === 0 || start.toDateString() !== previousDay : start.toDateString() !== previousDay;
        // Días intermedios sin ninguna entrada (solo con plan de varios días).
        const emptyDays: Date[] = [];
        if (multiDay && index > 0) {
          const prev = new Date(entries[index - 1].start);
          for (let d = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1); d < new Date(start.getFullYear(), start.getMonth(), start.getDate()); d.setDate(d.getDate() + 1)) {
            emptyDays.push(new Date(d));
          }
        }
        const showDivider = !dividerShown && start > now;
        if (showDivider) dividerShown = true;

        const movableId = canReorder && entry.kind === "Task" ? entry.workItemId : null;
        const task = entry.kind === "Task" && entry.workItemId != null ? tasksById.get(entry.workItemId) : undefined;
        const taskIndex = movableId != null ? taskIds.indexOf(movableId) : -1;

        const tag =
          entry.kind === "Task"
            ? entry.projectName || "Sin proyecto"
            : entry.kind === "CalendarEvent"
              ? "🔒 Fijo en agenda"
              : entry.kind === "Break"
                ? "Pausa"
                : null;

        return (
          <div key={entry.id}>
            {showDivider && (
              <div className="tl-now-divider">
                <span className="line" />
                <span className="lbl">AHORA · {now.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}</span>
                <span className="line" />
              </div>
            )}

            {emptyDays.map(dayHeader)}
            {showDay && dayHeader(start)}
            {takeRemindersUntil(start).map(reminderItem)}

            {entry.kind === "Break" ? (
              <div className="tl-item tl-break">
                <TimelineTime entry={entry} />
                <div className="tl-dot" />
                <div className="tl-block break">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M4 8h12v6a4 4 0 01-4 4H8a4 4 0 01-4-4V8zM16 10h2a2 2 0 010 4h-2M7 3v2M11 3v2" />
                  </svg>
                  <span>Descanso</span>
                  <span className="tl-dur mono">{fmtDuration(Math.round((end.getTime() - start.getTime()) / 60000))}</span>
                </div>
              </div>
            ) : entry.kind === "Free" ? (
              <div className="tl-item">
                <TimelineTime entry={entry} />
                <div className="tl-block free">{entry.reason || "Hueco libre"}</div>
              </div>
            ) : (
              <div className="tl-item">
                <TimelineTime entry={entry} />
                <div className="tl-dot" style={isCurrent ? { background: "var(--signal)" } : undefined} />
                <div
                  className={
                    "tl-block" +
                    (isCurrent ? " current" : "") +
                    (entry.priority === "Urgent" ? " flagged" : "") +
                    (movableId != null ? " movable" : "") +
                    (movableId != null && movableId === dragId ? " dragging" : "") +
                    (movableId != null && movableId === overId && dragId !== overId ? " drag-over" : "")
                  }
                  role={task ? "button" : undefined}
                  tabIndex={task ? 0 : undefined}
                  onClick={task ? () => onEdit(task) : undefined}
                  onKeyDown={
                    task
                      ? (e) => {
                          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                            e.preventDefault();
                            onEdit(task);
                          }
                        }
                      : undefined
                  }
                  draggable={movableId != null}
                  onDragStart={() => movableId != null && setDragId(movableId)}
                  onDragOver={(e) => {
                    if (dragId == null || movableId == null) return;
                    e.preventDefault();
                    setOverId(movableId);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragId != null && movableId != null) moveTo(dragId, taskIndex);
                    setDragId(null);
                    setOverId(null);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setOverId(null);
                  }}
                >
                  <div className="tl-main">
                    <div className={"tl-name" + (task?.status === "Completed" ? " done" : "")}>{entry.title}</div>
                    <div className="tl-meta">
                      {tag && <span className="tag">{tag}</span>}
                      {task?.status === "Completed" && <span className="tag">✓ Completada</span>}
                      {entry.wasRescheduled && <span className="tag moved">↻ Reordenado</span>}
                      {task && task.subtasks.length > 0 && (
                        <button
                          className="tag tag-button"
                          aria-haspopup="dialog"
                          aria-label={`Ver pasos de "${task.title}"`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSteps(task);
                          }}
                        >
                          ☑ {task.subtasks.filter((st) => st.isCompleted).length}/{task.subtasks.length}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="tl-side">
                    <div className="tl-dur mono">{fmtDuration(Math.round((end.getTime() - start.getTime()) / 60000))}</div>
                    {task && task.status !== "Completed" && task.status !== "Cancelled" && (
                      <button
                        className="btn-secondary tl-complete"
                        onClick={(e) => {
                          e.stopPropagation();
                          onComplete(task);
                        }}
                      >
                        Completar
                      </button>
                    )}
                    {movableId != null && (
                      <div className="tl-move" onClick={(e) => e.stopPropagation()}>
                        <button
                          className="btn-ghost"
                          aria-label={`Subir "${entry.title}"`}
                          disabled={taskIndex === 0}
                          onClick={() => moveTo(movableId, taskIndex - 1)}
                        >
                          ↑
                        </button>
                        <button
                          className="btn-ghost"
                          aria-label={`Bajar "${entry.title}"`}
                          disabled={taskIndex === taskIds.length - 1}
                          onClick={() => moveTo(movableId, taskIndex + 1)}
                        >
                          ↓
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {takeRemindersUntil(null).map(reminderItem)}
    </div>
  );
}
