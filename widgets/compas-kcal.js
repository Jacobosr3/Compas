// Scriptable · widget pequeño: kcal de hoy.
const API = "https://jpzsefiwlaptsuddotvz.supabase.co/functions/v1/compas-api/api/quick/widget";
const KEY = "compas.widget.token";

async function token() {
  if (Keychain.contains(KEY)) return Keychain.get(KEY);
  if (config.runsInWidget) throw new Error("Abre el script en Scriptable para pegar el token.");
  const a = new Alert();
  a.title = "Token de widgets";
  a.message = "Compás → Perfil → Widgets del iPhone";
  a.addSecureTextField("cmw_…");
  a.addAction("Guardar");
  a.addCancelAction("Cancelar");
  if ((await a.presentAlert()) === -1) throw new Error("Sin token.");
  const value = a.textFieldValue(0).trim();
  Keychain.set(KEY, value);
  return value;
}

// Devuelve los datos y, si la red falla, la última respuesta guardada.
async function load(path) {
  const fm = FileManager.local();
  const file = fm.joinPath(fm.documentsDirectory(), `compas-${path}.json`);
  const req = new Request(`${API}/${path}`);
  req.headers = { Authorization: `Bearer ${await token()}` };
  req.timeoutInterval = 15;
  let status = 0;
  try {
    const body = await req.loadString();
    status = req.response.statusCode;
    if (status === 200) {
      const data = JSON.parse(body);
      fm.writeString(file, body);
      return { data, stale: false };
    }
  } catch (e) {
    status = 0;
  }
  if (status === 401) {
    Keychain.remove(KEY);
    throw new Error("Token no válido. Abre el script y pega otro.");
  }
  if (fm.fileExists(file)) return { data: JSON.parse(fm.readString(file)), stale: true };
  throw new Error(status ? `Error ${status}` : "Sin conexión");
}

function label(parent, value, size, color = Color.white(), bold = false) {
  const t = parent.addText(String(value));
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  return t;
}
const GREY = new Color("#94a3b8");

// Anillo: DrawContext no tiene arcos, así que se traza con segmentos.
function ring(progress, color) {
  const size = 240, width = 24, r = (size - width) / 2;
  const ctx = new DrawContext();
  ctx.size = new Size(size, size);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const arc = (fraction, stroke) => {
    if (fraction <= 0) return;
    const path = new Path();
    const steps = Math.ceil(180 * fraction);
    for (let i = 0; i <= steps; i++) {
      const a = -Math.PI / 2 + 2 * Math.PI * fraction * (i / steps);
      const p = new Point(size / 2 + r * Math.cos(a), size / 2 + r * Math.sin(a));
      if (i === 0) path.move(p);
      else path.addLine(p);
    }
    ctx.addPath(path);
    ctx.setStrokeColor(stroke);
    ctx.setLineWidth(width);
    ctx.strokePath();
  };
  arc(1, new Color("#1e293b"));
  arc(Math.min(progress, 1), color);
  return ctx;
}

async function render(widget) {
  const { data, stale } = await load("kcal");
  // Caché de otro día: hoy todavía no hay nada que enseñar como consumido.
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const isToday = data.date === `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const eaten = isToday ? Math.round(data.calories) : 0;
  const target = data.targetCalories;
  const over = target !== null && eaten > target;
  const ctx = ring(target ? eaten / target : 0, new Color(over ? "#ef4444" : "#22d3ee"));
  ctx.setTextAlignedCenter();
  ctx.setTextColor(Color.white());
  ctx.setFont(Font.boldSystemFont(52));
  ctx.drawTextInRect(String(eaten), new Rect(0, 76, 240, 64));
  ctx.setTextColor(GREY);
  ctx.setFont(Font.systemFont(24));
  ctx.drawTextInRect(target === null ? "kcal" : `de ${Math.round(target)}`, new Rect(0, 138, 240, 32));
  const image = widget.addImage(ctx.getImage());
  image.centerAlignImage();
  const left = target === null ? "Completa tu perfil" : over ? `${eaten - target} de más` : `Quedan ${target - eaten}`;
  label(widget, stale ? "Sin conexión" : left, 11, GREY).centerAlignText();
}

const widget = new ListWidget();
widget.backgroundColor = new Color("#0f172a");
try {
  await render(widget);
} catch (e) {
  const t = widget.addText(e.message);
  t.font = Font.systemFont(12);
  t.textColor = Color.white();
}
widget.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentSmall();
Script.complete();
