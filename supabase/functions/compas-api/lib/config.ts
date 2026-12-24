/** Configuración que llega por variables de entorno (secretos de la función en Supabase). */
export const env = (k: string) => Deno.env.get(k) ?? "";
export const googleConfigured = () => !!env("GOOGLE_CLIENT_ID") && !!env("GOOGLE_CLIENT_SECRET");
