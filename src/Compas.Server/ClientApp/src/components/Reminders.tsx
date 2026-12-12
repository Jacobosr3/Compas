import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { AppleReminderDto, AppleRemindersDto } from "../api/types";
import { ymd } from "../utils/reminders";

const QUICK_URL = "https://compas-jacobo.vercel.app/api/quick/reminders";


function fmtDay(date: string) {
  const d = new Date(date + "T12:00:00");
  const today = new Date();
  const t = ymd(today);
  const tomorrow = ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1));
  if (date === t) return "Hoy";
  if (date === tomorrow) return "Mañana";
  return d.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" });
}

function fmtAgo(iso: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "hace un momento";
  if (mins < 60) return `hace ${mins} min`;
  const h = Math.round(mins / 60);
  if (h < 24) return `hace ${h} h`;
  return new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Fila de un recordatorio (con 🔔, hora y lista). */
export function ReminderRow({ r, showDay = false }: { r: AppleReminderDto; showDay?: boolean }) {
  const today = ymd(new Date());
  const overdue = !r.isCompleted && r.dueDate != null && r.dueDate < today;
  return (
    <div className={"reminder-row" + (r.isCompleted ? " done" : "") + (overdue ? " overdue" : "")}>
      <span className="reminder-bell" aria-hidden="true">
        {r.isCompleted ? "✓" : "🔔"}
      </span>
      <div className="reminder-text">
        <span className="reminder-title">{r.title}</span>
        <span className="reminder-meta">
          {[showDay && r.dueDate ? fmtDay(r.dueDate) : null, r.dueTime ?? (r.dueDate ? "Todo el día" : null), r.listName].filter(Boolean).join(" · ")}
        </span>
        {r.notes && <span className="reminder-notes">{r.notes}</span>}
      </div>
    </div>
  );
}

/** Ventana de Recordatorios: lo que ha llegado del iPhone y cómo configurar el atajo. */
export function RemindersModal({ data, onClose }: { data: AppleRemindersDto | null | undefined; onClose: () => void }) {
  const items = data?.items ?? [];
  const [showSetup, setShowSetup] = useState(!data?.lastSyncAt);
  const today = ymd(new Date());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const pending = items.filter((r) => !r.isCompleted);
  const groups: { title: string; list: AppleReminderDto[]; showDay: boolean }[] = [
    { title: "Vencidos", list: pending.filter((r) => r.dueDate != null && r.dueDate < today), showDay: true },
    { title: "Hoy", list: pending.filter((r) => r.dueDate === today), showDay: false },
    { title: "Próximos", list: pending.filter((r) => r.dueDate != null && r.dueDate > today), showDay: true },
    { title: "Sin fecha", list: pending.filter((r) => r.dueDate == null), showDay: false },
    { title: "Completados", list: items.filter((r) => r.isCompleted), showDay: true },
  ];

  return createPortal(
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal reminders-modal" role="dialog" aria-modal="true" aria-label="Recordatorios" onClick={(e) => e.stopPropagation()}>
        <div className="reminders-head">
          <h2>🔔 Recordatorios</h2>
          <button className="btn-ghost" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>
        <p className="muted reminders-sync">
          {data?.lastSyncAt
            ? `De la app Recordatorios del iPhone · sincronizado ${fmtAgo(data.lastSyncAt)}`
            : "Todavía no ha llegado nada del iPhone. Configura el atajo de abajo."}
        </p>

        {items.length > 0 &&
          groups
            .filter((g) => g.list.length > 0)
            .map((g) => (
              <section key={g.title} className="reminders-group">
                <h3>
                  {g.title} <span className="muted">{g.list.length}</span>
                </h3>
                {g.list.map((r) => (
                  <ReminderRow key={r.id} r={r} showDay={g.showDay} />
                ))}
              </section>
            ))}
        {data?.lastSyncAt && items.length === 0 && <p className="empty-mini">No tienes recordatorios pendientes.</p>}

        <p className="muted reminders-note">
          Se ven en la Agenda, en el calendario y en tu plan del día, pero no ocupan tiempo: el planificador organiza igual que siempre. Se
          completan y se editan en el iPhone.
        </p>

        <button className="link-btn reminders-setup-toggle" onClick={() => setShowSetup((v) => !v)} aria-expanded={showSetup}>
          {showSetup ? "Ocultar" : "Ver"} cómo configurar el atajo
        </button>
        {showSetup && (
          <div className="reminders-setup">
            <p>
              <b>1. Crea el atajo</b> en la app Atajos (+), llámalo «Recordatorios a Compás» y añade:
            </p>
            <ol>
              <li>
                <b>Buscar recordatorios</b>. Toca «Añadir filtro», cambia «Todos los siguientes» por <b>«Cualquiera de los siguientes»</b> y pon
                dos filtros: <i>Está completado · es · falso</i> y <i>Fecha de finalización · está en los últimos · 7 días</i>. Si solo quieres
                algunas listas, añade también el filtro de <i>Lista</i>.
              </li>
              <li>
                <b>Repetir con cada</b> elemento de <i>Recordatorios</i>. Dentro, una acción <b>Texto</b> con estas 7 líneas, cada una con la
                variable <i>Elemento repetido</i> y su propiedad:
                <pre>{"@@\nTítulo\nFecha de vencimiento\nLista\nEstá completado\nFecha de creación\nNotas"}</pre>
                En las dos fechas toca la variable y elige <b>Formato de fecha → ISO 8601</b>. La primera línea es el texto «@@» tal cual.
              </li>
              <li>
                Fuera del bucle, <b>Obtener contenido de URL</b>: <code>{QUICK_URL}</code>, método <b>POST</b>, cabecera <code>Authorization</code>{" "}
                = <code>Bearer cmf_…</code> (el mismo token que el atajo de gastos) y cuerpo <b>JSON</b> con un campo <b>Texto</b>{" "}
                <code>text</code> = <i>Resultados de repetir</i>.
              </li>
              <li>
                Opcional: <b>Mostrar notificación</b> con <i>Contenido de la URL</i> («🔔 5 recordatorios pendientes en Compás · 2 para hoy»).
              </li>
            </ol>
            <p>
              <b>2. Que se ejecute solo</b>: Atajos → Automatización → + → <b>Hora del día</b> (p. ej. 8:00), diariamente, <b>Ejecutar
              inmediatamente</b>, acción «Ejecutar atajo» → «Recordatorios a Compás». Repite para las 14:00 y las 20:00. También puedes ponerlo
              en un widget para lanzarlo cuando quieras.
            </p>
            <p className="muted">
              Cada envío es la lista completa: lo que borres en el iPhone desaparece de Compás en la siguiente sincronización.
            </p>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
