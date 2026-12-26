// Scriptable · widget mediano (o grande, con más líneas): lo que toca ahora, lo siguiente del plan de hoy y los recordatorios.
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
const GREEN = "#34d399", YELLOW = "#fbbf24", PURPLE = "#a78bfa", ORANGE = "#fb923c";
const ROW = 27;
const hm = (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function duration(a, b) {
  const m = Math.round((b - a) / 60000);
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60}` : `${m / 60} h`;
}
// Los colores muy oscuros no se leen sobre el fondo: se aclaran mezclándolos con blanco.
function readable(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex ?? "")) return PURPLE;
  let [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  while (0.299 * r + 0.587 * g + 0.114 * b < 125) [r, g, b] = [r, g, b].map((v) => Math.min(255, Math.round(v + (255 - v) * 0.15 + 1)));
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

function canvas(w, h) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  return ctx;
}

function ring(progress, color) {
  const size = 198, width = 18, r = (size - width) / 2 - 1;
  const ctx = canvas(size, size);
  const at = (f) => {
    const a = -Math.PI / 2 + 2 * Math.PI * f;
    return new Point(size / 2 + r * Math.cos(a), size / 2 + r * Math.sin(a));
  };
  const arc = (fraction, stroke) => {
    const path = new Path();
    const steps = Math.max(2, Math.ceil(120 * fraction));
    path.move(at(0));
    for (let i = 1; i <= steps; i++) path.addLine(at((fraction * i) / steps));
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
  return ctx.getImage();
}

// Punto de la línea de tiempo, con el trazo que lo une al anterior y al siguiente.
function dot(color, first, last) {
  const ctx = canvas(17 * 3, ROW * 3);
  const mid = (ROW * 3) / 2;
  ctx.setFillColor(new Color("#ffffff", 0.18));
  if (!first) ctx.fillRect(new Rect(20, 0, 5, mid - 18));
  if (!last) ctx.fillRect(new Rect(20, mid + 18, 5, mid - 18));
  ctx.setFillColor(new Color(color));
  ctx.fillEllipse(new Rect(9, mid - 13.5, 27, 27));
  return ctx.getImage();
}

function centered(parent, value, font, color) {
  const s = parent.addStack();
  s.addSpacer();
  const t = text(s, value, font, color);
  t.centerAlignText();
  s.addSpacer();
  return t;
}

// Tarjeta izquierda: anillo con la cuenta atrás en directo (la mueve iOS, sin refrescar el widget).
function nowCard(parent, { cap, color, title, sub, progress, until, mark }) {
  const card = parent.addStack();
  card.layoutVertically();
  card.size = new Size(112, 0);
  card.setPadding(8, 7, 8, 7);
  card.cornerRadius = 17;
  card.backgroundColor = new Color(color, 0.13);
  centered(card, cap, Font.boldRoundedSystemFont(9), new Color(color));
  card.addSpacer();
  const line = card.addStack();
  line.addSpacer();
  const circle = line.addStack();
  circle.size = new Size(66, 66);
  circle.centerAlignContent();
  circle.backgroundImage = ring(progress, color);
  circle.setPadding(0, 9, 0, 9);
  if (until) {
    const t = circle.addDate(until);
    t.applyTimerStyle();
    t.font = Font.boldRoundedSystemFont(until - new Date() >= 3600000 ? 12 : 15);
    t.textColor = WHITE;
    t.lineLimit = 1;
    t.minimumScaleFactor = 0.6;
    t.centerAlignText();
  } else text(circle, mark, Font.boldRoundedSystemFont(24), new Color(color));
  line.addSpacer();
  card.addSpacer();
  centered(card, title, Font.boldRoundedSystemFont(11)).lineLimit = 2;
  if (sub) centered(card, sub, Font.mediumRoundedSystemFont(9), GREY);
}

function planRow(parent, item, first, last) {
  const row = parent.addStack();
  row.centerAlignContent();
  const time = row.addStack();
  time.size = new Size(32, ROW);
  time.centerAlignContent();
  text(time, item.when ?? hm(item.start), Font.semiboldRoundedSystemFont(10.5), GREY);
  time.addSpacer();
  const image = row.addImage(dot(item.color, first, last));
  image.imageSize = new Size(17, ROW);
  text(row, item.title, Font.semiboldRoundedSystemFont(12.5)).minimumScaleFactor = 0.85;
  row.addSpacer(4);
  row.addSpacer();
  const length = row.addStack();
  length.size = new Size(item.kind === "reminder" ? 16 : 38, ROW);
  length.centerAlignContent();
  length.addSpacer();
  text(length, item.kind === "reminder" ? "🔔" : duration(item.start, item.end), Font.mediumRoundedSystemFont(10), GREY);
}

let nextRefresh = Date.now() + 15 * 60 * 1000;

async function render(widget) {
  const { data, stale, at } = await load("plan");
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const isToday = data.date === `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const local = (s) => {
    const [y, m, d, h, min] = s.split(/[-T:]/).map(Number);
    return new Date(y, m - 1, d, h, min);
  };
  // Las horas llegan en hora local, sin zona.
  const all = (isToday ? data.items : []).map((i) => ({
    ...i, start: local(i.start), end: local(i.end), color: i.kind === "event" ? GREEN : readable(i.color),
  }));
  const open = all.filter((i) => !i.done);
  const left = open.filter((i) => i.end > now);
  const running = left.filter((i) => i.start <= now);
  const current = running.find((i) => i.kind === "task") ?? running[0];
  const blocks = left.filter((i) => i !== current);
  const upcoming = blocks.find((i) => i.start > now);

  // Recordatorios: los de hoy con hora van en su sitio de la lista; los atrasados y los que no tienen hora, detrás si caben.
  const reminders = (isToday ? data.reminders ?? [] : []).map((x) => ({
    title: x.title, kind: "reminder", color: ORANGE, start: local(`${x.date}T${x.time ?? "00:00"}`), today: x.date === data.date, time: x.time,
  }));
  const timed = reminders.filter((x) => x.today && x.time && x.start > now);
  const loose = reminders.filter((x) => !timed.includes(x)).map((x) => ({ ...x, when: x.today && !x.time ? "Hoy" : "Antes" }));
  const next = [...blocks, ...timed].sort((a, b) => a.start - b.start);

  let card;
  if (current) {
    card = { cap: "AHORA", color: current.color, title: current.title, sub: `hasta las ${hm(current.end)}`,
      progress: (now - current.start) / (current.end - current.start), until: current.end };
  } else if (upcoming) {
    // El hueco empieza cuando acabó lo anterior, o al empezar el día.
    const before = all.filter((i) => i.end <= now).map((i) => i.end.getTime());
    const from = before.length ? Math.max(...before) : new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    card = { cap: "LIBRE", color: YELLOW, title: `Hasta ${upcoming.title}`, sub: `a las ${hm(upcoming.start)}`,
      progress: (now - from) / (upcoming.start - from), until: upcoming.start };
  } else {
    card = isToday && all.length
      ? { cap: "HOY", color: GREEN, title: "Día terminado", progress: 1, mark: "✓" }
      : { cap: "HOY", color: "#94a3b8", title: "Sin plan", progress: 0, mark: "–" };
  }
  // Pide refrescar justo cuando cambie lo de ahora.
  for (const d of [card.until, timed[0]?.start]) if (d) nextRefresh = Math.min(nextRefresh, d.getTime() + 5000);

  const body = widget.addStack();
  nowCard(body, card);
  body.addSpacer(11);
  const side = body.addStack();
  side.layoutVertically();
  side.setPadding(3, 0, 2, 5);
  const max = config.widgetFamily === "large" ? 10 : 4;
  const shown = [...next, ...loose].slice(0, max);
  const hidden = Math.max(0, next.length - max);
  const looseHidden = loose.length - Math.max(0, shown.length - next.length);
  shown.forEach((item, i) => planRow(side, item, i === 0, i === shown.length - 1));
  if (!shown.length) {
    const empty = side.addStack();
    text(empty, "Nada más por hoy", Font.semiboldRoundedSystemFont(13));
    empty.addSpacer();
  }
  side.addSpacer();

  const tasks = left.filter((i) => i.kind === "task").length, events = left.length - tasks;
  const missed = open.filter((i) => i.kind === "task" && i.end <= now).length;
  const parts = [tasks && plural(tasks, "tarea", "tareas"), events && plural(events, "evento", "eventos")].filter(Boolean);
  let foot;
  if (stale) foot = "Sin conexión";
  else if (!isToday || !data.planned) foot = "Abre Compás para organizar el día";
  else if (hidden) foot = `+${hidden} más${left.length ? ` · acabas a las ${hm(new Date(Math.max(...left.map((i) => i.end))))}` : ""}`;
  else if (missed) foot = `${plural(missed, "tarea", "tareas")} sin completar de antes`;
  else if (!tasks && all.some((i) => i.kind === "task")) foot = "Tareas del día terminadas ✓";
  else foot = parts.length ? `${left.length === 1 ? "Queda" : "Quedan"} ${parts.join(" y ")}` : "";
  // Los que no han cabido se avisan junto al resumen.
  if (looseHidden > 0) foot = `${foot ? `${foot} · ` : ""}🔔 +${looseHidden}`;
  const bottom = side.addStack();
  bottom.centerAlignContent();
  if (foot) text(bottom, foot, Font.semiboldRoundedSystemFont(9.5), GREY);
  bottom.addSpacer();
  const clock = bottom.addStack();
  clock.size = new Size(38, 12);
  clock.centerAlignContent();
  clock.addSpacer();
  updatedAt(clock, at, stale, 9);
}

const widget = new ListWidget();
widget.backgroundGradient = background("#1f1a3d", "#0b1120");
widget.setPadding(9, 9, 9, 9);
try {
  await render(widget);
} catch (e) {
  text(widget, e.message, Font.systemFont(12)).lineLimit = 4;
}
widget.url = openUrl("/");
widget.refreshAfterDate = new Date(nextRefresh);
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
