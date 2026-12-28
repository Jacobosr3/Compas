import { env } from "./config.ts";

/**
 * Lanza la tarea programada de Claude «Análisis de comidas con foto» en cuanto hay una comida pendiente.
 * El token (secreto MEALS_ROUTINE_TOKEN) solo sirve para lanzar esa tarea. Sin él, o si la llamada falla, no pasa nada:
 * la comida queda pendiente y la recoge la ejecución con horario.
 */
const RoutineId = "trig_0125UD4XNh388umNXFVCnUco";

async function fire(token: string) {
  try {
    const base = env("MEALS_ROUTINE_BASE_URL") || "https://api.anthropic.com";
    // Sin reintentos: cada llamada aceptada abre una ejecución nueva.
    const r = await fetch(`${base}/v1/claude_code/routines/${RoutineId}/fire`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "anthropic-version": "2023-06-01", "anthropic-beta": "experimental-cc-routine-2026-04-01" },
      signal: AbortSignal.timeout(15000),
    });
    const body = await r.text();
    if (r.ok) console.log("Análisis de comidas lanzado");
    else console.error(`No se pudo lanzar el análisis de comidas: ${r.status} ${body.slice(0, 200)}`);
  } catch (e) {
    console.error("No se pudo lanzar el análisis de comidas:", (e as Error).message);
  }
}

/** No espera a la respuesta. La tarea usa el conector del dueño de Compás, así que solo se lanza con sus comidas. */
export function analyzeSoon(uid: number) {
  const token = env("MEALS_ROUTINE_TOKEN").trim();
  if (!token || uid !== Number(env("MEALS_ROUTINE_USER_ID") || "1")) return;
  const task = fire(token);
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil(task);
}
