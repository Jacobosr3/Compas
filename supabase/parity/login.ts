import type { Step } from "./harness.ts";
/** Crea el usuario de pruebas e inicia sesión (en cada API, contra su propia base de datos). */
export const login: Step[] = [
  { m: "POST", p: "/api/auth/register", b: { email: "a@b.com", password: "contraseña-larga-1", displayName: "Jacobo" }, skipBody: true },
];
