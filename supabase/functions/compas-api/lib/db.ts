import postgres from "postgres";

const url = Deno.env.get("COMPAS_DB_URL") ?? Deno.env.get("SUPABASE_DB_URL");
if (!url) throw new Error("Falta la conexión a la base de datos (SUPABASE_DB_URL).");

/**
 * Cliente de Postgres. Las columnas timestamp (sin zona) se leen como fechas "ingenuas" (ver lib/time.ts),
 * bigint y numeric como número (los importes van en céntimos y caben de sobra).
 */
export const sql = postgres(url, {
  prepare: false, // el pooler de Supabase en modo transacción no admite sentencias preparadas
  max: 4,
  idle_timeout: 20,
  connection: { TimeZone: "UTC" },
  types: {
    timestamp: {
      to: 1114, from: [1114],
      serialize: (d: Date | string) => (typeof d === "string" ? d : d.toISOString().replace("Z", "")),
      parse: (s: string) => new Date(s.replace(" ", "T") + "Z"),
    },
    date: { to: 1082, from: [1082], serialize: (s: string) => s, parse: (s: string) => s },
    bigint: { to: 20, from: [20], serialize: (n: number) => String(n), parse: (s: string) => Number(s) },
    numeric: { to: 1700, from: [1700], serialize: (n: number) => String(n), parse: (s: string) => Number(s) },
  },
});

/** Una fecha como parámetro de una columna timestamp (sin zona): se manda tal cual, sin convertir. */
export const ts = (d: Date) => sql.typed(d, 1114);
/** Igual que ts() pero admite null. */
export const tsn = (d: Date | null | undefined) => (d ? sql.typed(d, 1114) : null);

export type Sql = typeof sql;
/** Trozo de SQL para componer consultas (sql`...` vacío o con condiciones). */
// deno-lint-ignore no-explicit-any
export type Frag = any;
