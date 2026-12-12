import type { AppleReminderDto } from "../api/types";

export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Recordatorios de un día concreto (yyyy-MM-dd): primero los de todo el día y luego por hora. */
export function remindersOn(items: AppleReminderDto[] | undefined, date: string): AppleReminderDto[] {
  return (items ?? [])
    .filter((r) => r.dueDate === date)
    .sort((a, b) => (a.dueTime ?? "").localeCompare(b.dueTime ?? "") || a.title.localeCompare(b.title));
}

/** Pendientes y vencidos antes de hoy (para avisar en el día de hoy). */
export function overdueReminders(items: AppleReminderDto[] | undefined, today = ymd(new Date())): AppleReminderDto[] {
  return (items ?? []).filter((r) => !r.isCompleted && r.dueDate != null && r.dueDate < today);
}

