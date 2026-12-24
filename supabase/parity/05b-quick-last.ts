import type { Step } from "./harness.ts";
import { login } from "./login.ts";
const F = "/api/finance";
const post = (p: string, b: unknown, note?: string) => ({ m: "POST", p: F + p, b, note }) as Step;
const put = (p: string, b: unknown) => ({ m: "PUT", p: F + p, b }) as Step;
const get = (p: string) => ({ m: "GET", p: F + p }) as Step;
const del = (p: string) => ({ m: "DELETE", p: F + p }) as Step;
const tx = (b: Record<string, unknown>, note?: string) => post("/transactions", b, note);
const Q = { authorization: "Bearer cmf_prueba123" };
const quick = (m: string, p: string, b?: unknown, h: Record<string, string> = {}) => ({ m, p: "/api/quick" + p, b, h: { ...Q, ...h } }) as Step;
// Se ejecuta aparte (después de 05, pasado un minuto) por el freno de 20 peticiones por minuto del atajo.
export const steps: Step[] = [
  quick("POST", "/expense", { amount: "3,20", merchant: "Kiosko" }),
  { m: "POST", p: "/api/quick/expense", b: "{malo", raw: true, h: { ...Q, "content-type": "application/json" } },
  quick("POST", "/expense/last", { categoria: "salud" }),
  quick("POST", "/expense/last?category=Nada", undefined),
  quick("POST", "/expense/last", {}),
  get("/transactions?limit=3"),
];
