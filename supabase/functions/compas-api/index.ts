import { app } from "./app.ts";

// En Supabase la función recibe /compas-api/api/...; se quita el prefijo para que las rutas sean las mismas que antes.
Deno.serve((req) => {
  const url = new URL(req.url);
  const prefix = "/compas-api";
  if (url.pathname === prefix || url.pathname.startsWith(prefix + "/")) {
    url.pathname = url.pathname.slice(prefix.length) || "/";
    req = new Request(url, req);
  }
  return app.fetch(req);
});
