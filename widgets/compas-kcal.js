// Scriptable · widget pequeño: kcal y macros que faltan hoy.
const API = "https://jpzsefiwlaptsuddotvz.supabase.co/functions/v1/compas-api/api/quick/widget";
const KEY = "compas.widget.token";
// Al tocar el widget se abre Compás en Safari. Para probar a abrirlo como app instalada (no es oficial de Apple y no va en
// todos los iPhone): mantén pulsado el widget → Editar widget → Parameter: app
const HOST = "compas-jacobo.jacosanro.workers.dev";
const openUrl = (path) =>
  `${(args.widgetParameter ?? "").trim().toLowerCase() === "app" ? "webapp" : "https"}://${HOST}${path}`;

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
      return { data, stale: false, at: new Date() };
    }
  } catch (e) {
    status = 0;
  }
  if (status === 401) {
    Keychain.remove(KEY);
    throw new Error("Token no válido. Abre el script y pega otro.");
  }
  if (fm.fileExists(file)) return { data: JSON.parse(fm.readString(file)), stale: true, at: fm.modificationDate(file) };
  throw new Error(status ? `Error ${status}` : "Sin conexión");
}

function text(parent, value, font, color = WHITE) {
  const t = parent.addText(String(value));
  t.font = font;
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}
const WHITE = new Color("#f8fafc");
const GREY = new Color("#94a3b8");

// Hora de los datos que se ven: la de la última actualización o, sin conexión (en rojo), la de los datos guardados.
function updatedAt(parent, at, stale, size) {
  const time = `${at.getHours()}:${String(at.getMinutes()).padStart(2, "0")}`;
  text(parent, `↻ ${time}`, Font.mediumRoundedSystemFont(size), stale ? new Color("#fb7185") : GREY);
}

function background(from, to) {
  const g = new LinearGradient();
  g.colors = [new Color(from), new Color(to)];
  g.locations = [0, 1];
  g.startPoint = new Point(0, 0);
  g.endPoint = new Point(1, 1);
  return g;
}
const RED = "#fb7185";
const thousands = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

// Anillo con puntas redondeadas y texto en el centro (DrawContext no tiene arcos: se traza con segmentos).
function ring(progress, color, center, fontSize) {
  const size = 160, width = 17, r = (size - width) / 2 - 1;
  const ctx = new DrawContext();
  ctx.size = new Size(size, size);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const at = (f) => {
    const a = -Math.PI / 2 + 2 * Math.PI * f;
    return new Point(size / 2 + r * Math.cos(a), size / 2 + r * Math.sin(a));
  };
  const arc = (fraction, stroke) => {
    const path = new Path();
    const steps = Math.max(2, Math.ceil(120 * fraction));
    for (let i = 0; i <= steps; i++) {
      if (i === 0) path.move(at(0));
      else path.addLine(at((fraction * i) / steps));
    }
    ctx.addPath(path);
    ctx.setStrokeColor(stroke);
    ctx.setLineWidth(width);
    ctx.strokePath();
  };
  arc(1, new Color(color, 0.2));
  const done = Math.min(Math.max(progress, 0), 1);
  if (done > 0) {
    arc(done, new Color(color));
    ctx.setFillColor(new Color(color));
    for (const p of [at(0), at(done)]) ctx.fillEllipse(new Rect(p.x - width / 2, p.y - width / 2, width, width));
  }
  ctx.setTextAlignedCenter();
  ctx.setTextColor(WHITE);
  ctx.setFont(Font.boldRoundedSystemFont(fontSize));
  ctx.drawTextInRect(center, new Rect(0, size / 2 - fontSize * 0.6, size, fontSize * 1.3));
  return ctx.getImage();
}

function macro(parent, name, eaten, target, color, side) {
  const s = parent.addStack();
  s.layoutVertically();
  s.spacing = 3;
  const left = Math.round((target ?? 0) - (eaten ?? 0));
  const over = target != null && left < 0;
  // En el centro, los gramos que faltan; si te pasas, «+12» en rojo.
  const center = target == null ? "–" : over ? `+${-left}` : left === 0 ? "✓" : String(left);
  const image = s.addImage(ring(target ? eaten / target : 0, over ? RED : color, center, 50));
  image.imageSize = new Size(side, side);
  const l = s.addStack();
  l.size = new Size(side, 11);
  l.centerAlignContent();
  text(l, name, Font.mediumRoundedSystemFont(9), new Color(over ? RED : color));
}

async function render(widget) {
  const { data, stale, at } = await load("kcal");
  // Caché de otro día: hoy todavía no hay nada que enseñar como consumido.
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const isToday = data.date === `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const today = (v) => (isToday ? v ?? 0 : 0);
  const eaten = Math.round(today(data.calories));
  const target = data.targetCalories == null ? null : Math.round(data.targetCalories);
  const over = target !== null && eaten > target;

  const top = widget.addStack();
  top.centerAlignContent();
  const info = top.addStack();
  info.layoutVertically();
  text(info, target === null ? "HOY" : over ? "TE PASAS" : "QUEDAN", Font.semiboldRoundedSystemFont(9), new Color(over ? RED : "#fbbf24"));
  text(info, thousands(target === null ? eaten : Math.abs(target - eaten)), Font.boldRoundedSystemFont(27));
  text(info, target === null ? "kcal" : `de ${thousands(target)} kcal`, Font.mediumRoundedSystemFont(9), GREY);
  top.addSpacer();
  const percent = target ? Math.round((eaten / target) * 100) : 0;
  const image = top.addImage(ring(target ? eaten / target : 0, over ? RED : "#fbbf24", `${percent}%`, 40));
  image.imageSize = new Size(46, 46);

  widget.addSpacer();
  const caption = widget.addStack();
  caption.centerAlignContent();
  text(caption, stale ? "SIN CONEXIÓN" : "GRAMOS QUE FALTAN", Font.semiboldRoundedSystemFont(8), GREY);
  caption.addSpacer();
  updatedAt(caption, at, stale, 8);
  widget.addSpacer(5);
  const row = widget.addStack();
  macro(row, "Proteína", today(data.proteinG), data.proteinTargetG, "#22d3ee", 39);
  row.addSpacer();
  macro(row, "Carbos", today(data.carbsG), data.carbsTargetG, "#a78bfa", 39);
  row.addSpacer();
  macro(row, "Grasas", today(data.fatG), data.fatTargetG, "#4ade80", 39);
}

const widget = new ListWidget();
widget.backgroundGradient = background("#1e1b4b", "#0b1120");
widget.setPadding(13, 13, 11, 13);
try {
  await render(widget);
} catch (e) {
  text(widget, e.message, Font.systemFont(12)).lineLimit = 4;
}
widget.url = openUrl("/comidas");
widget.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentSmall();
Script.complete();
