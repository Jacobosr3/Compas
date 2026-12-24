import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Topbar } from "../components/Topbar";
import { ConfirmModal } from "../components/ConfirmModal";
import { ConnectionBanner } from "../components/ConnectionBanner";
import { useApiData } from "../hooks/useApiData";
import { projectsApi, workItemsApi } from "../api";
import { ProjectBoard } from "../components/ProjectBoard";
import { TaskModal, TaskRow } from "../components/TaskParts";
import type { ProjectDto, ProjectStatus, WorkItemDto, WorkItemStatus } from "../api/types";
import { projectStatusLabel } from "../utils/format";

// Completado y Archivado los decide el servidor según las tareas del proyecto.
const STATUS_OPTIONS: ProjectStatus[] = ["Active", "OnHold"];

interface FormState {
  name: string;
  description: string;
  colorHex: string;
  status: ProjectStatus;
}

const emptyForm: FormState = {
  name: "",
  description: "",
  colorHex: "#0A0A0A",
  status: "Active",
};

type Scope = "all" | "none" | number;
type View = "list" | "status" | "week";

const VIEWS: { value: View; label: string }[] = [
  { value: "list", label: "Lista" },
  { value: "status", label: "Estados" },
  { value: "week", label: "Semana" },
];

/** Los contadores del foco hacen de filtro: se pulsa uno para ver solo esas tareas y otra vez para quitarlo. */
const COUNT_FILTERS: { value: WorkItemStatus; label: string }[] = [
  { value: "Pending", label: "pendientes" },
  { value: "Scheduled", label: "programadas" },
  { value: "Completed", label: "hechas" },
];

function parseScope(value: string | null): Scope {
  if (value === "sin") return "none";
  const id = Number(value);
  return value && Number.isInteger(id) && id > 0 ? id : "all";
}

const scopeParam = (scope: Scope) => (scope === "all" ? "todas" : scope === "none" ? "sin" : String(scope));

/** Anillo de progreso: el centro muestra lo que queda abierto y el arco lo completado. */
function OrbitRing({
  label,
  color,
  percent,
  open,
  selected,
  variant,
  paused,
  done,
  onClick,
}: {
  label: string;
  color: string;
  percent: number;
  open: number | string;
  selected: boolean;
  variant?: "all" | "none" | "new";
  paused?: boolean;
  done?: boolean;
  onClick: () => void;
}) {
  const r = 30;
  const c = 2 * Math.PI * r;
  return (
    <button
      className={"orbit" + (selected ? " selected" : "") + (variant ? " " + variant : "") + (paused ? " paused" : "") + (done ? " done" : "")}
      style={{ "--c": color } as CSSProperties}
      onClick={onClick}
      aria-pressed={selected}
    >
      <span className="orbit-ring">
        <svg viewBox="0 0 72 72" aria-hidden="true">
          {variant === "all" && (
            <defs>
              <linearGradient id="orbit-all" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#22d3ee" />
                <stop offset="0.5" stopColor="#6366f1" />
                <stop offset="1" stopColor="#a855f7" />
              </linearGradient>
            </defs>
          )}
          <circle className="track" cx="36" cy="36" r={r} />
          {variant !== "new" && variant !== "none" && (
            <circle
              className="arc"
              cx="36"
              cy="36"
              r={r}
              stroke={variant === "all" ? "url(#orbit-all)" : color}
              strokeDasharray={`${(Math.max(0, Math.min(100, percent)) / 100) * c} ${c}`}
            />
          )}
        </svg>
        {done ? (
          <svg className="orbit-check" viewBox="0 0 24 24" role="img" aria-label="Completado">
            <path d="M6 12.5l4 4 8-9" />
          </svg>
        ) : (
          <b>{open}</b>
        )}
        {done && (
          <span className="orbit-sparks" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        )}
        {paused && (
          <span className="orbit-pause" title="En pausa" aria-label="En pausa">
            <i />
            <i />
          </span>
        )}
      </span>
      <span className="orbit-label">{label}</span>
    </button>
  );
}

/**
 * Fila deslizable de anillos. Si no caben todos, difumina el borde por el que quedan más, muestra una flecha
 a la derecha (que avanza la fila al tocarla) y una barrita con la posición.
 */
function OrbitStrip({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState({ left: false, right: false, visible: 1, progress: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      setState({
        left: el.scrollLeft > 8,
        right: el.scrollLeft < max - 2,
        visible: max > 2 ? el.clientWidth / el.scrollWidth : 1, // parte de la fila que se ve
        progress: max > 2 ? Math.min(1, Math.max(0, el.scrollLeft / max)) : 0, // 0 = principio, 1 = final
      });
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [children]);

  const scrollMore = () => ref.current?.scrollBy({ left: ref.current.clientWidth * 0.8, behavior: "smooth" });

  return (
    <div className={"orbit-strip-wrap" + (state.left ? " more-left" : "") + (state.right ? " more-right" : "")}>
      <div className="orbit-strip" ref={ref} role="toolbar" aria-label="Elige qué tareas ver">
        {children}
      </div>
      {state.right && (
        <button className="orbit-more right" aria-label="Ver más proyectos" onClick={scrollMore}>
          ›
        </button>
      )}
      {state.visible < 1 && (
        <div className="orbit-scrollbar" aria-hidden="true">
          <i style={{ width: `${state.visible * 100}%`, left: `${state.progress * (1 - state.visible) * 100}%` }} />
        </div>
      )}
    </div>
  );
}

export function ProjectsPage() {
  const projects = useApiData(() => projectsApi.list(), []);
  const tasks = useApiData(() => workItemsApi.list(), []);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const scope = parseScope(params.get("ver"));
  const [view, setView] = useState<View>("list");
  const [filter, setFilter] = useState<WorkItemStatus | "all">("all");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [modalProject, setModalProject] = useState<ProjectDto | "new" | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<ProjectDto | null>(null);
  const [modalTask, setModalTask] = useState<WorkItemDto | "new" | null>(null);

  const reload = () => {
    projects.reload();
    tasks.reload();
  };
  const status = projects.status === "error" || tasks.status === "error" ? "error" : projects.status === "loading" || tasks.status === "loading" ? "loading" : "ok";
  const allTasks = tasks.data ?? [];
  const projectList = projects.data ?? [];
  const isOpen = (t: WorkItemDto) => t.status !== "Completed";
  const orphan = allTasks.filter((t) => t.projectId == null);
  const selectedProject = typeof scope === "number" ? projectList.find((p) => p.id === scope) ?? null : null;

  // En «Todas» no salen las tareas de los proyectos en pausa (siguen dentro de su proyecto).
  const paused = new Set(projectList.filter((p) => p.status === "OnHold").map((p) => p.id));
  const activeTasks = allTasks.filter((t) => t.projectId == null || !paused.has(t.projectId));
  const scoped = allTasks.filter((t) =>
    scope === "all" ? t.projectId == null || !paused.has(t.projectId) : scope === "none" ? t.projectId == null : t.projectId === scope,
  );
  const visible = filter !== "all" ? scoped.filter((t) => t.status === filter) : scoped;
  const count = (st: WorkItemStatus) => scoped.filter((t) => t.status === st).length;

  function select(next: Scope) {
    setParams(next === "all" ? {} : { ver: scopeParam(next) }, { replace: true });
  }

  function toggleExpanded(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // En «Todas» cada tarea lleva el color de su proyecto; dentro de un proyecto van sin color.
  const projectColor = new Map(projectList.map((p) => [p.id, p.colorHex]));
  const colorOf = (t: WorkItemDto) => (scope === "all" && t.projectId != null ? projectColor.get(t.projectId) : undefined);

  const focusColor = selectedProject?.colorHex ?? (scope === "none" ? "#94a3b8" : "#6366f1");

  return (
    <main className="main">
      <Topbar title="Proyectos" subtitle="Tus proyectos y todas sus tareas en un solo sitio" status={status} onRefresh={reload} />
      {status === "error" && <ConnectionBanner message={projects.error || tasks.error || ""} />}

      <OrbitStrip>
        <OrbitRing
          label="Todas"
          color="#6366f1"
          variant="all"
          percent={activeTasks.length ? (activeTasks.filter((t) => !isOpen(t)).length / activeTasks.length) * 100 : 0}
          open={activeTasks.filter(isOpen).length}
          selected={scope === "all"}
          onClick={() => select("all")}
        />
        {projectList.map((p) => (
          <OrbitRing
            key={p.id}
            label={p.name}
            color={p.colorHex}
            percent={p.progressPercent}
            paused={p.status === "OnHold"}
            done={p.status === "Completed"}
            open={allTasks.filter((t) => t.projectId === p.id && isOpen(t)).length}
            selected={scope === p.id}
            onClick={() => (scope === p.id ? navigate(`/proyectos/${p.id}`) : select(p.id))}
          />
        ))}
        {orphan.length > 0 && (
          <OrbitRing
            label="Sin proyecto"
            color="#94a3b8"
            variant="none"
            percent={0}
            open={orphan.filter(isOpen).length}
            selected={scope === "none"}
            onClick={() => select("none")}
          />
        )}
        <OrbitRing label="Nuevo" color="#64748b" variant="new" percent={0} open="+" selected={false} onClick={() => setModalProject("new")} />
      </OrbitStrip>

      <section className="orbit-focus" style={{ "--c": focusColor } as CSSProperties}>
        <div className="orbit-focus-head">
          <div>
            <h2>{selectedProject ? selectedProject.name : scope === "none" ? "Sin proyecto" : "Todas las tareas"}</h2>
            <p>
              {selectedProject
                ? `${projectStatusLabel[selectedProject.status] ?? selectedProject.status} · ${selectedProject.completedWorkItems}/${selectedProject.totalWorkItems} completadas`
                : scope === "none"
                  ? "Tareas sueltas, sin proyecto asignado"
                  : "Tu bandeja: todo lo pendiente, programado o hecho"}
            </p>
          </div>
          {selectedProject && (
            <div className="actions-inline">
              <button className="btn-secondary" onClick={() => navigate(`/proyectos/${selectedProject.id}`)}>
                Abrir
              </button>
              <button className="btn-ghost" onClick={() => setModalProject(selectedProject)}>
                Editar
              </button>
              <button className="btn-ghost danger-text" onClick={() => setProjectToDelete(selectedProject)}>
                Eliminar
              </button>
            </div>
          )}
        </div>
        <div className="orbit-counts" role="group" aria-label="Filtrar por estado">
          {COUNT_FILTERS.map((f) => (
            <button
              key={f.value}
              className={"orbit-count" + (filter === f.value ? " active" : "")}
              aria-pressed={filter === f.value}
              onClick={() => {
                setFilter(filter === f.value ? "all" : f.value);
                setView("list");
              }}
            >
              <b>{count(f.value)}</b> {f.label}
            </button>
          ))}
        </div>
      </section>

      <div className="orbit-toolbar">
        <div className="segmented" role="tablist" aria-label="Vista de tareas">
          {VIEWS.map((v) => (
            <button
              key={v.value}
              role="tab"
              aria-selected={v.value === view}
              className={v.value === view ? "btn-secondary" : "btn-ghost"}
              onClick={() => setView(v.value)}
            >
              {v.label}
            </button>
          ))}
        </div>
        <button className="btn-primary" onClick={() => setModalTask("new")}>
          + Tarea
        </button>
      </div>

      {status === "loading" && (
        <div className="empty-state">
          <p>Cargando…</p>
        </div>
      )}

      {status === "ok" && visible.length === 0 && (
        <div className="empty-state">
          <p>{scoped.length === 0 ? "Aquí todavía no hay tareas." : "No hay tareas en este filtro."}</p>
        </div>
      )}

      {view !== "list" && visible.length > 0 && (
        <ProjectBoard tasks={visible} colorOf={colorOf} mode={view} showProject={scope === "all"} onEdit={(t) => setModalTask(t)} onChanged={reload} />
      )}

      {view === "list" && (
        <div className="record-list">
          {visible.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              color={colorOf(t)}
              expanded={expanded.has(t.id)}
              onToggleExpanded={() => toggleExpanded(t.id)}
              onEdit={() => setModalTask(t)}
              onChanged={reload}
            />
          ))}
        </div>
      )}

      {modalTask && (
        <TaskModal
          task={modalTask}
          projects={projectList}
          defaultProjectId={typeof scope === "number" ? scope : undefined}
          onClose={() => setModalTask(null)}
          onSaved={reload}
        />
      )}

      {projectToDelete && (
        <ConfirmModal
          title="Eliminar proyecto"
          message={`¿Seguro que quieres eliminar "${projectToDelete.name}"? Sus tareas no se borran, pero quedarán sin proyecto.`}
          onConfirm={async () => {
            await projectsApi.remove(projectToDelete.id);
            select("all");
            reload();
          }}
          onCancel={() => setProjectToDelete(null)}
        />
      )}

      {modalProject && <ProjectModal project={modalProject} onClose={() => setModalProject(null)} onSaved={reload} />}
    </main>
  );
}

function ProjectModal({
  project,
  onClose,
  onSaved,
}: {
  project: ProjectDto | "new";
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = project === "new";
  const [form, setForm] = useState<FormState>(
    isNew
      ? emptyForm
      : {
          name: project.name,
          description: project.description ?? "",
          colorHex: project.colorHex,
          status: project.status,
        },
  );
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      if (isNew) {
        await projectsApi.create({
          name: form.name,
          description: form.description || null,
          colorHex: form.colorHex,
        });
      } else {
        await projectsApi.update(project.id, {
          name: form.name,
          description: form.description || null,
          colorHex: form.colorHex,
          status: form.status,
        });
      }
      onSaved();
      onClose();
    } catch (err) {
      alert("No se pudo guardar: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{isNew ? "Nuevo proyecto" : "Editar proyecto"}</h2>

        <div className="field">
          <label>Nombre</label>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
        </div>

        <div className="field">
          <label>Descripción</label>
          <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>

        <div className="field">
          <label>Color</label>
          <input type="color" value={form.colorHex} onChange={(e) => setForm({ ...form, colorHex: e.target.value })} />
        </div>

        {!isNew && (form.status === "Completed" || form.status === "Archived") && (
          <div className="field">
            <label>Estado</label>
            <div className="confirm-message" style={{ margin: 0 }}>
              {projectStatusLabel[form.status]}. Se gestiona solo: un proyecto se completa cuando todas sus tareas
              lo están, y se archiva si no tiene ninguna. Al añadir o reabrir una tarea vuelve a estar activo.
            </div>
          </div>
        )}

        {!isNew && form.status !== "Completed" && form.status !== "Archived" && (
          <div className="field">
            <label>Estado</label>
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as ProjectStatus })}>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {projectStatusLabel[s]}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" disabled={saving || !form.name.trim()} onClick={save}>
            {saving ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}
