import type { Context } from "hono";
import { BadDate, fmt, parseDate, parseDateLocal, parseDateOnly } from "./time.ts";

/** JSON como lo escribía ASP.NET: camelCase (ya lo es) y fechas sin zona (2026-12-23T10:00:00). */
export function stringify(data: unknown): string {
  return JSON.stringify(data, function (this: Record<string, unknown>, key, value) {
    const raw = this[key];
    return raw instanceof Date ? fmt(raw) : value;
  });
}

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });

export const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export const noContent = () => new Response(null, { status: 204 });

const titles: Record<number, string> = { 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 409: "Conflict" };
/** Respuesta "problem details" como NotFound(), Unauthorized()… de ASP.NET sin mensaje. */
export const problem = (status: number) =>
  json({ type: `https://tools.ietf.org/html/rfc9110`, title: titles[status] ?? "Error", status }, status, {
    "content-type": "application/problem+json; charset=utf-8",
  });
export const notFound = () => problem(404);
export const badRequest = (msg: string) => text(msg, 400);
export const conflict = (msg: string) => text(msg, 409);

/** Error que se convierte en una respuesta concreta (se lanza desde servicios). */
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
  toResponse() { return this.message ? text(this.message, this.status) : problem(this.status); }
}
export const fail = (status: number, message = "") => new HttpError(status, message);

/** Error de validación del modelo (como [ApiController]): 400 con la lista de campos. */
export function validation(errors: Record<string, string[]>) {
  return json({ type: "https://tools.ietf.org/html/rfc9110#section-15.5.1", title: "One or more validation errors occurred.", status: 400, errors }, 400, {
    "content-type": "application/problem+json; charset=utf-8",
  });
}
export class ValidationError extends Error {
  constructor(public errors: Record<string, string[]>) { super("validation"); }
}

// ---------------- Lectura del cuerpo (como System.Text.Json en ASP.NET: nombres sin distinguir mayúsculas, números en texto) ----------------

export type Body = { has(k: string): boolean; raw(k: string): unknown; obj(k: string): Body | null; list(k: string): unknown[] | null };

export function wrap(o: unknown): Body {
  const map = new Map<string, unknown>();
  if (o && typeof o === "object" && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) map.set(k.toLowerCase(), v);
  return {
    has: (k) => map.has(k.toLowerCase()) && map.get(k.toLowerCase()) !== undefined,
    raw: (k) => map.get(k.toLowerCase()),
    obj: (k) => { const v = map.get(k.toLowerCase()); return v && typeof v === "object" && !Array.isArray(v) ? wrap(v) : null; },
    list: (k) => { const v = map.get(k.toLowerCase()); return Array.isArray(v) ? v : null; },
  };
}

export async function readBody(c: Context): Promise<Body> {
  const t = await c.req.text();
  if (!t.trim()) throw new ValidationError({ "": ["A non-empty request body is required."] });
  try {
    return wrap(JSON.parse(t));
  } catch {
    throw new ValidationError({ "$": ["The JSON value could not be converted."] });
  }
}

/** Valores tipados de un cuerpo. Los "req*" exigen el campo (como un string no anulable en C#). */
export const B = {
  wrap: (o: unknown) => wrap(o),
  str(b: Body, k: string): string | null {
    const v = b.raw(k);
    if (v === null || v === undefined) return null;
    if (typeof v !== "string") throw new ValidationError({ [k]: [`The JSON value could not be converted to System.String.`] });
    return v;
  },
  /** Exige varios campos de texto a la vez (como la validación de ASP.NET, que los informa todos juntos). */
  need(b: Body, ...keys: string[]) {
    const missing = keys.filter((k) => b.raw(k) === null || b.raw(k) === undefined);
    if (missing.length) throw new ValidationError(Object.fromEntries(missing.map((k) => [cap(k), [`The ${cap(k)} field is required.`]])));
  },
  reqStr(b: Body, k: string): string {
    const v = B.str(b, k);
    if (v === null) throw new ValidationError({ [cap(k)]: [`The ${cap(k)} field is required.`] });
    return v;
  },
  num(b: Body, k: string): number | null {
    const v = b.raw(k);
    if (v === null || v === undefined) return null;
    const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
    if (!Number.isFinite(n)) throw new ValidationError({ [k]: [`The JSON value could not be converted to System.Double.`] });
    return n;
  },
  int(b: Body, k: string): number | null {
    const n = B.num(b, k);
    if (n === null) return null;
    if (!Number.isInteger(n)) throw new ValidationError({ [k]: [`The JSON value could not be converted to System.Int32.`] });
    return n;
  },
  date(b: Body, k: string): Date | null {
    try { return parseDate(b.raw(k)); } catch { throw new ValidationError({ [k]: [`The JSON value could not be converted to System.DateTime.`] }); }
  },
  reqDate(b: Body, k: string): Date {
    const d = B.date(b, k);
    if (!d) throw new ValidationError({ [k]: [`The JSON value could not be converted to System.DateTime.`] });
    return d;
  },
  dateLocal(b: Body, k: string): Date | null {
    try { return parseDateLocal(b.raw(k)); } catch { throw new ValidationError({ [k]: [`The JSON value could not be converted to System.DateTime.`] }); }
  },
  /** Entero no anulable de C#: si falta vale 0. */
  int0(b: Body, k: string): number { return B.int(b, k) ?? 0; },
  bool0(b: Body, k: string): boolean { return B.bool(b, k) ?? false; },
  bool(b: Body, k: string): boolean | null {
    const v = b.raw(k);
    if (v === null || v === undefined) return null;
    if (typeof v === "boolean") return v;
    throw new ValidationError({ [k]: [`The JSON value could not be converted to System.Boolean.`] });
  },
};
const cap = (k: string) => k.charAt(0).toUpperCase() + k.slice(1);

/** Convierte excepciones conocidas en respuestas. */
export function errorResponse(e: unknown): Response | null {
  if (e instanceof HttpError) return e.toResponse();
  if (e instanceof ValidationError) return validation(e.errors);
  if (e instanceof BadDate) return validation({ "$": [e.message] });
  return null;
}

/** Parámetro de ruta entero (como {id:int}); si no lo es, la ruta no existe. */
export function idParam(c: Context, name = "id"): number {
  const v = c.req.param(name) ?? "";
  if (!/^-?\d+$/.test(v)) throw fail(404);
  return Number(v);
}

/** Todos los valores de un parámetro repetido (?ids=1&ids=2) como enteros; uno no válido → 400. */
export function queryInts(c: Context, name: string): number[] {
  const url = new URL(c.req.url);
  const out: number[] = [];
  for (const [k, v] of url.searchParams) {
    if (k.toLowerCase() !== name.toLowerCase()) continue;
    if (!/^\s*-?\d+\s*$/.test(v)) throw new ValidationError({ [name]: [`The value '${v}' is not valid.`] });
    out.push(Number(v));
  }
  return out;
}
export function queryInt(c: Context, name: string): number | null {
  const v = query(c, name);
  if (v === undefined || v === "") return null;
  if (!/^\s*-?\d+\s*$/.test(v)) throw new ValidationError({ [name]: [`The value '${v}' is not valid.`] });
  return Number(v);
}
export function queryDate(c: Context, name: string): Date | null {
  const v = query(c, name);
  if (v === undefined || v === "") return null;
  try { return parseDateOnly(v); } catch { throw new ValidationError({ [name]: [`The value '${v}' is not valid.`] }); }
}

/** Parámetro de consulta (?x=) sin distinguir mayúsculas, como el model binding de ASP.NET. */
export function query(c: Context, name: string): string | undefined {
  const url = new URL(c.req.url);
  for (const [k, v] of url.searchParams) if (k.toLowerCase() === name.toLowerCase()) return v;
  return undefined;
}
