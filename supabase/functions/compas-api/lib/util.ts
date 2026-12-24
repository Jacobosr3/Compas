/** Redondeo como Math.Round de .NET (al par en el punto medio). */
export function round(x: number, digits = 0): number {
  const f = 10 ** digits;
  const v = x * f;
  const r = Math.round(v);
  const isHalf = Math.abs(v % 1) === 0.5;
  return (isHalf ? (r % 2 === 0 ? r : r - 1) : r) / f;
}

/** Enum.TryParse(ignoreCase): por nombre sin distinguir mayúsculas o por su número. */
export function parseEnum<T extends string>(values: readonly T[], v: unknown): T | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (/^\d+$/.test(s)) return values[Number(s)] ?? null;
  return values.find((x) => x.toLowerCase() === s.toLowerCase()) ?? null;
}

export const ProjectStatuses = ["Active", "OnHold", "Completed", "Archived"] as const;
export const Priorities = ["Low", "Medium", "High", "Urgent"] as const;
export const WorkItemStatuses = ["Pending", "Scheduled", "InProgress", "Completed", "Cancelled"] as const;
export type Priority = typeof Priorities[number];
export type WorkItemStatus = typeof WorkItemStatuses[number];

/** Peso de la prioridad (orden del enum de C#). */
export const priorityRank = (p: string) => Math.max(0, Priorities.indexOf(p as Priority));
