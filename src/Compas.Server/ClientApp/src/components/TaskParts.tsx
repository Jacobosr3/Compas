import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { workItemsApi } from "../api";
import { ConfirmModal } from "./ConfirmModal";
import type { Priority, SubtaskDto, WorkItemDto } from "../api/types";
import { fmtDate, priorityLabel, statusLabel } from "../utils/format";

const PRIORITY_OPTIONS: Priority[] = ["Low", "Medium", "High", "Urgent"];

/** Fila de una tarea con sus acciones y el panel de pasos desplegable. */
export function TaskRow({
  task: t,
  expanded,
  onToggleExpanded,
  onEdit,
  onChanged,
  color,
}: {
  task: WorkItemDto;
  /** Color del proyecto para teñir la fila (solo en vistas que mezclan proyectos). */
  color?: string;
  expanded: boolean;
  onToggleExpanded: () => void;
  onEdit: () => void;
  onChanged: () => void;
}) {
  async function toggleComplete() {
    await workItemsApi.update(t.id, {
      title: t.title,
      description: t.description,
      projectId: t.projectId,
      priority: t.priority,
      estimatedHours: t.estimatedHours,
      estimatedMinutes: t.estimatedMinutes,
      dueDate: t.dueDate,
      status: t.status === "Completed" ? "Pending" : "Completed",
    });
    onChanged();
  }

  const [confirmingDelete, setConfirmingDelete] = useState(false);

  async function remove() {
    await workItemsApi.remove(t.id);
    onChanged();
  }

  return (
    <div
      className={"record-row clickable" + (color ? " task-colored" : "")}
      style={color ? ({ "--pc": color } as CSSProperties) : undefined}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      onClick={onToggleExpanded}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onToggleExpanded();
        }
      }}
    >
      <div className="record-main">
        <div className="record-title" style={{ opacity: t.status === "Completed" ? 0.55 : 1 }}>
          {t.status === "Completed" ? "✓ " : ""}
          {t.title}
        </div>

        <div className="record-meta">
          <span
            className={
              "tag" +
              (t.priority === "High" || t.priority === "Urgent" ? " priority-" + t.priority.toLowerCase() : "")
            }
          >
            {priorityLabel[t.priority]}
          </span>

          <span className="tag">{statusLabel[t.status]}</span>

          <span>
            {t.estimatedHours}h {t.estimatedMinutes}m estimados
          </span>

          {t.projectName && <span className={color ? "task-project" : undefined}>{t.projectName}</span>}

          {t.dueDate && <span>Vence: {fmtDate(t.dueDate)}</span>}

          {t.subtasks.length > 0 && (
            <span className="tag">
              ☑ {t.subtasks.filter((s) => s.isCompleted).length}/{t.subtasks.length}
            </span>
          )}
        </div>
      </div>

      <div className="record-actions" onClick={(e) => e.stopPropagation()}>
        <button className="btn-secondary" onClick={toggleComplete}>
          {t.status === "Completed" ? "Reabrir" : "Completar"}
        </button>

        <button className="btn-secondary" onClick={onEdit}>
          Editar
        </button>

        <button className="btn-danger" onClick={() => setConfirmingDelete(true)}>
          Eliminar
        </button>
      </div>

      {confirmingDelete && (
        <ConfirmModal
          title="Eliminar tarea"
          message={`¿Seguro que quieres eliminar "${t.title}"? Se borrarán también sus pasos y no se puede deshacer.`}
          onConfirm={remove}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}

      {/* Siempre montado para poder animar la altura; oculto (y fuera del tabulador) al plegar. */}
      <div
        className={"subtasks-wrap" + (expanded ? " open" : "")}
        aria-hidden={!expanded}
        onClick={(e) => e.stopPropagation()}
      >
        <SubtaskPanel taskId={t.id} subtasks={t.subtasks} onChanged={onChanged} />
      </div>
    </div>
  );
}

/** Modal con los pasos de una tarea. Va en un portal para que sus clics no activen la tarjeta de origen. */
export function SubtasksModal({
  task,
  onClose,
  onChanged,
}: {
  task: WorkItemDto;
  onClose: () => void;
  onChanged: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="modal-overlay"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Pasos de ${task.title}`}
        onClick={(e) => e.stopPropagation()}
      >
        <h2>{task.title}</h2>
        <SubtaskPanel taskId={task.id} subtasks={task.subtasks} onChanged={onChanged} />
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function SubtaskPanel({
  taskId,
  subtasks,
  onChanged,
}: {
  taskId: number;
  subtasks: SubtaskDto[];
  onChanged: () => void;
}) {
  const [title, setTitle] = useState("");
  // Orden optimista mientras se guarda; solo vale mientras `subtasks` sea el mismo array
  // sobre el que se calculó (al recargar llega el orden real del servidor).
  const [pending, setPending] = useState<{ base: SubtaskDto[]; ids: number[] } | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);

  const shown =
    pending && pending.base === subtasks
      ? pending.ids.map((id) => subtasks.find((s) => s.id === id)).filter((s): s is SubtaskDto => !!s)
      : subtasks;

  async function moveTo(id: number, toIndex: number) {
    const ids = shown.map((s) => s.id).filter((x) => x !== id);
    ids.splice(toIndex, 0, id);
    if (ids.every((x, i) => x === shown[i]?.id)) return;

    setPending({ base: subtasks, ids });
    try {
      await workItemsApi.reorderSubtasks(taskId, ids);
      onChanged();
    } catch (err) {
      setPending(null);
      alert("No se pudo guardar: " + (err instanceof Error ? err.message : String(err)));
    }
  }

  async function run(action: () => Promise<unknown>) {
    try {
      await action();
      onChanged();
    } catch (err) {
      alert(
        "No se pudo guardar: " +
          (err instanceof Error ? err.message : String(err))
      );
    }
  }

  async function add() {
    const value = title.trim();
    if (!value) return;
    await run(() => workItemsApi.addSubtask(taskId, value));
    setTitle("");
  }

  return (
    // Los eventos de arrastre no deben subir a un posible contenedor arrastrable (p. ej. la tarjeta del tablero).
    <div
      className="subtasks"
      onDragStart={(e) => e.stopPropagation()}
      onDragOver={(e) => e.stopPropagation()}
      onDrop={(e) => e.stopPropagation()}
    >
      {shown.map((s, index) => (
        <SubtaskRow
          key={s.id}
          taskId={taskId}
          subtask={s}
          run={run}
          dragging={dragId === s.id}
          over={overId === s.id && dragId !== s.id}
          onDragStart={() => setDragId(s.id)}
          onDragOver={() => dragId !== null && setOverId(s.id)}
          onDrop={() => {
            if (dragId !== null) moveTo(dragId, index);
            setDragId(null);
            setOverId(null);
          }}
          onDragEnd={() => {
            setDragId(null);
            setOverId(null);
          }}
        />
      ))}

      <div className="quick-add">
        <input
          placeholder="Nuevo paso…"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />

        <button onClick={add}>Añadir</button>
      </div>
    </div>
  );
}

function SubtaskRow({
  taskId,
  subtask,
  run,
  dragging,
  over,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  taskId: number;
  subtask: SubtaskDto;
  run: (action: () => Promise<unknown>) => Promise<void>;
  dragging: boolean;
  over: boolean;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(subtask.title);

  function startEdit() {
    setDraft(subtask.title);
    setEditing(true);
  }

  async function commit() {
    const value = draft.trim();
    setEditing(false);
    if (!value || value === subtask.title) return;
    await run(() =>
      workItemsApi.updateSubtask(taskId, subtask.id, value, subtask.isCompleted)
    );
  }

  function toggle() {
    return run(() =>
      workItemsApi.updateSubtask(taskId, subtask.id, subtask.title, !subtask.isCompleted)
    );
  }

  return (
    <div
      className={"subtask-row" + (dragging ? " dragging" : "") + (over ? " drag-over" : "")}
      draggable={!editing}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(subtask.id));
        onDragStart();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop();
      }}
      onDragEnd={onDragEnd}
    >
      {editing ? (
        <input
          className="subtask-edit"
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setEditing(false);
          }}
        />
      ) : (
        <span
          className={"subtask-title" + (subtask.isCompleted ? " done" : "")}
          role="checkbox"
          aria-checked={subtask.isCompleted}
          tabIndex={0}
          onClick={toggle}
          onKeyDown={(e) => {
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              toggle();
            }
          }}
        >
          {subtask.title}
        </span>
      )}

      <div className="subtask-actions">
        <button
          className="btn-ghost"
          aria-label={`Editar paso "${subtask.title}"`}
          onClick={startEdit}
        >
          ✎
        </button>

        <button
          className="btn-ghost"
          aria-label={`Eliminar paso "${subtask.title}"`}
          onClick={() => run(() => workItemsApi.removeSubtask(taskId, subtask.id))}
        >
          ✕
        </button>
      </div>
    </div>
  );
}

export function TaskModal({
  task,
  projects,
  onClose,
  onSaved,
  defaultProjectId,
}: {
  task: WorkItemDto | "new";
  projects: { id: number; name: string }[];
  /** Proyecto preseleccionado al crear una tarea nueva. */
  defaultProjectId?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = task === "new";

  const [title, setTitle] = useState(
    isNew ? "" : task.title
  );

  const [description, setDescription] = useState(
    isNew ? "" : task.description ?? ""
  );

  const [projectId, setProjectId] = useState<string>(
    isNew ? defaultProjectId?.toString() ?? "" : task.projectId?.toString() ?? ""
  );

  const [priority, setPriority] = useState<Priority>(
    isNew ? "Medium" : task.priority
  );

  const [estimatedHours, setEstimatedHours] = useState(
    isNew ? 0 : task.estimatedHours
  );

  const [estimatedMinutes, setEstimatedMinutes] = useState(
    isNew ? 30 : task.estimatedMinutes
  );

  const [dueDate, setDueDate] = useState(
    isNew
      ? ""
      : task.dueDate
        ? task.dueDate.slice(0, 10)
        : ""
  );

  const [saving, setSaving] = useState(false);

  async function save() {
    if (!title.trim()) return;

    setSaving(true);

    try {
      const parsedProjectId = projectId
        ? Number(projectId)
        : null;

      const parsedDueDate = dueDate
        ? new Date(dueDate).toISOString()
        : null;

      if (isNew) {
        await workItemsApi.create({
          title,
          description: description || null,
          projectId: parsedProjectId,
          priority,
          estimatedHours,
          estimatedMinutes,
          dueDate: parsedDueDate,
        });
      } else {
        await workItemsApi.update(task.id, {
          title,
          description: description || null,
          projectId: parsedProjectId,
          priority,
          estimatedHours,
          estimatedMinutes,
          dueDate: parsedDueDate,
          status: task.status,
        });
      }

      onSaved();
      onClose();
    } catch (err) {
      alert(
        "No se pudo guardar: " +
          (err instanceof Error
            ? err.message
            : String(err))
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
    >
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>
          {isNew
            ? "Nueva tarea"
            : "Editar tarea"}
        </h2>

        <div className="field">
          <label>Título</label>

          <input
            value={title}
            onChange={(e) =>
              setTitle(e.target.value)
            }
            autoFocus
          />
        </div>

        <div className="field">
          <label>
            Descripción (opcional)
          </label>

          <textarea
            value={description}
            onChange={(e) =>
              setDescription(e.target.value)
            }
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label>Proyecto</label>

            <select
              value={projectId}
              onChange={(e) =>
                setProjectId(e.target.value)
              }
            >
              <option value="">
                Sin proyecto
              </option>

              {projects.map((p) => (
                <option
                  key={p.id}
                  value={p.id}
                >
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Prioridad</label>

            <select
              value={priority}
              onChange={(e) =>
                setPriority(
                  e.target.value as Priority
                )
              }
            >
              {PRIORITY_OPTIONS.map((p) => (
                <option
                  key={p}
                  value={p}
                >
                  {priorityLabel[p]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field-row">
          <div className="field">
            <label>
              Horas estimadas
            </label>

            <input
              type="number"
              min={0}
              value={estimatedHours}
              onChange={(e) =>
                setEstimatedHours(
                  Math.max(0, Number(e.target.value))
                )
              }
            />
          </div>

          <div className="field">
            <label>
              Minutos estimados
            </label>

            <input
              type="number"
              min={0}
              max={59}
              step={5}
              value={estimatedMinutes}
              onChange={(e) =>
                setEstimatedMinutes(
                  Math.min(59, Math.max(0, Number(e.target.value)))
                )
              }
            />
          </div>
        </div>

        <div className="field">
          <label>
            Fecha de vencimiento
          </label>

          <input
            type="date"
            value={dueDate}
            onChange={(e) =>
              setDueDate(e.target.value)
            }
          />
        </div>

        <div className="modal-actions">
          <button
            className="btn-secondary"
            onClick={onClose}
          >
            Cancelar
          </button>

          <button
            className="btn-primary"
            disabled={
              saving || !title.trim()
            }
            onClick={save}
          >
            {saving
              ? "Guardando…"
              : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}