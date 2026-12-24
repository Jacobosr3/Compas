// Compara la API .NET (referencia) con la API nueva: mismas peticiones, cada una con su base de datos idéntica.
// Uso: deno run -A supabase/parity/harness.ts <escenario.ts> [...]
export type Ctx = Record<string, unknown>;
export type Step = { m: string; p: string | ((ctx: Ctx) => string); save?: string; b?: unknown; h?: Record<string, string>; raw?: boolean; note?: string; skipBody?: boolean };

const NET = Deno.env.get("NET_URL") ?? "http://localhost:5080";
const NEW = Deno.env.get("NEW_URL") ?? "http://localhost:8000";

class Client {
  cookies = new Map<string, string>();
  ctx: Ctx = {};
  constructor(public base: string) {}
  async send(s: Step) {
    const path = typeof s.p === "function" ? s.p(this.ctx) : s.p;
    const headers: Record<string, string> = { ...(s.h ?? {}) };
    if (s.b !== undefined && !s.raw) headers["content-type"] = "application/json";
    if (this.cookies.size) headers["cookie"] = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(this.base + path, { method: s.m, headers, body: s.b === undefined ? undefined : s.raw ? (s.b as BodyInit) : JSON.stringify(s.b), redirect: "manual" });
    for (const sc of res.headers.getSetCookie()) {
      const [kv] = sc.split(";");
      const i = kv.indexOf("=");
      const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (!v || /expires=Thu, 01 Jan 1970/i.test(sc) || /max-age=0/i.test(sc)) this.cookies.delete(k); else this.cookies.set(k, v);
    }
    const ct = res.headers.get("content-type") ?? "";
    const body = await res.text();
    let parsed: unknown = body;
    if (ct.includes("json") && body) try { parsed = JSON.parse(body); } catch { /* texto */ }
    if (s.save) this.ctx[s.save] = parsed;
    return { status: res.status, ct, body: parsed, location: res.headers.get("location") };
  }
}

const DT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;
function norm(v: unknown, key = ""): unknown {
  if (Array.isArray(v)) return v.map((x) => norm(x));
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    // ProblemDetails: solo importan estado y errores
    if ("status" in o && "title" in o && ("type" in o || "traceId" in o)) return { status: o.status, errors: o.errors ? Object.keys(o.errors as object).sort() : undefined };
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, norm(o[k], k)]));
  }
  if (typeof v === "string") {
    if (/^[\[{]/.test(v.trim())) {
      // Texto que es JSON (resultados del conector MCP): se compara ya leído, sin depender de cómo se escapan los acentos.
      const nl = v.indexOf("\n"), head = nl < 0 ? v : v.slice(0, nl);
      try { const parsed = norm(JSON.parse(head)); return nl < 0 ? parsed : [parsed, v.slice(nl)]; } catch { /* no es JSON */ }
    }
    const m = DT.exec(v);
    if (m) return /createdAt|updatedAt|lastUsedAt|lastLoginAt|generatedAt|syncedAt|syncAt|connectedAt|analyzedAt|confirmedAt|sentAt/i.test(key) ? "<ts>" : m[1] + (m[2] ? m[2].slice(0, 3) : ":00");
  }
  if (typeof v === "number") return Math.round(v * 1e6) / 1e6;
  return v;
}

function diff(a: unknown, b: unknown, path = "$"): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    const out: string[] = [];
    for (const k of keys) out.push(...diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`));
    return out.slice(0, 15);
  }
  return [`${path}: .NET=${JSON.stringify(a)?.slice(0, 200)}  nueva=${JSON.stringify(b)?.slice(0, 200)}`];
}

export async function run(name: string, steps: Step[]) {
  const net = new Client(NET), nw = new Client(NEW);
  let fails = 0;
  for (const [i, s] of steps.entries()) {
    const [a, b] = [await net.send(s), await nw.send(s)];
    const problems: string[] = [];
    if (a.status !== b.status) problems.push(`estado .NET=${a.status} nueva=${b.status}`);
    if (!s.skipBody) problems.push(...diff(norm(a.body), norm(b.body)));
    const loc = (l: string | null) => l && l.replace(/([?&])state=[^&]*/, "$1state=<state>").replace(/^https?:\/\/localhost:5080/, "");
    if (loc(a.location) !== loc(b.location)) problems.push(`location .NET=${a.location} nueva=${b.location}`);
    if (problems.length) {
      fails++;
      console.log(`✗ [${name} #${i}] ${s.m} ${typeof s.p === "string" ? s.p : "(dinámica)"}${s.note ? " (" + s.note + ")" : ""}\n   ` + problems.join("\n   "));
    }
  }
  console.log(`${fails ? "✗" : "✓"} ${name}: ${steps.length - fails}/${steps.length} iguales`);
  return fails;
}

if (import.meta.main) {
  let total = 0;
  for (const f of Deno.args) {
    const mod = await import(new URL(f, `file://${Deno.cwd()}/`).href);
    total += await run(f, mod.steps as Step[]);
  }
  Deno.exit(total ? 1 : 0);
}
