/** Configuración que llega por variables de entorno (secretos de la función en Supabase). */
export const env = (k: string) => Deno.env.get(k) ?? "";
export const googleConfigured = () => !!env("GOOGLE_CLIENT_ID") && !!env("GOOGLE_CLIENT_SECRET");
/** Dirección pública de Compás (la del Worker), para las URL que se dan al usuario. */
export const publicUrl = () => (env("PUBLIC_URL") || env("GOOGLE_DEFAULT_CLIENT_URL") || "https://compas-jacobo.jacosanro.workers.dev").replace(/\/+$/, "");
