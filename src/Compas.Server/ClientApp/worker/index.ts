// Worker de Cloudflare: sirve la web (archivos estáticos de dist/) y reenvía /api y /mcp a la API de Compás en
// Supabase (Edge Function), en el mismo dominio que la web para que la cookie de sesión funcione igual que antes.
const API = "https://jpzsefiwlaptsuddotvz.supabase.co/functions/v1/compas-api";

interface Env { ASSETS: { fetch(req: Request): Promise<Response> } }

async function forward(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("x-compas-client-ip", request.headers.get("cf-connecting-ip") ?? "");
  headers.set("x-compas-origin", url.origin);
  const init: RequestInit = { method: request.method, headers, redirect: "manual" };
  if (request.method !== "GET" && request.method !== "HEAD") init.body = await request.arrayBuffer();
  const res = await fetch(API + url.pathname + url.search, init);
  const out = new Response(res.body, res);
  out.headers.delete("access-control-allow-origin");
  return out;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/") || pathname === "/mcp" || pathname.startsWith("/mcp/")) return forward(request);
    return env.ASSETS.fetch(request);
  },
};
