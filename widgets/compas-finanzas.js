// Scriptable · widget grande (o mediano): saldo, cuentas y últimos movimientos con su cuenta.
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
const GREEN = new Color("#4ade80");
const RED = new Color("#fb7185");
const money = (cents) =>
  `${cents < 0 ? "−" : ""}${(Math.abs(cents) / 100).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")} €`;

// Tarjeta de una cuenta: el espaciador interior reparte el ancho a partes iguales.
function accountCard(parent, a) {
  const card = parent.addStack();
  card.layoutVertically();
  card.setPadding(7, 9, 7, 9);
  card.cornerRadius = 12;
  card.backgroundColor = new Color(a.color, 0.18);
  const name = card.addStack();
  text(name, a.name, Font.semiboldRoundedSystemFont(10), new Color(a.color));
  name.addSpacer();
  card.addSpacer(2);
  text(card, money(a.balanceCents), Font.boldRoundedSystemFont(13), a.balanceCents < 0 ? RED : WHITE);
}

function dayName(iso) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const now = new Date();
  const days = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(y, m - 1, d)) / 86400000);
  if (days === 0) return "Hoy";
  if (days === 1) return "Ayer";
  return `${d} ${["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"][m - 1]}`;
}

function movement(parent, t, colors) {
  const row = parent.addStack();
  row.centerAlignContent();
  const icon = row.addStack();
  icon.size = new Size(28, 28);
  icon.cornerRadius = 9;
  icon.centerAlignContent();
  icon.backgroundColor = new Color(t.color ?? "#94a3b8", 0.22);
  text(icon, t.emoji ?? (t.kind === "transfer" ? "⇄" : t.label.slice(0, 1).toUpperCase()), Font.boldRoundedSystemFont(14));
  row.addSpacer(9);
  const info = row.addStack();
  info.layoutVertically();
  text(info, t.label.length > 24 ? `${t.label.slice(0, 23).trim()}…` : t.label, Font.semiboldRoundedSystemFont(13));
  const sub = info.addStack();
  if (t.account) {
    text(sub, t.toAccount ? `${t.account} → ${t.toAccount}` : t.account, Font.semiboldRoundedSystemFont(10), new Color(colors.get(t.account) ?? "#94a3b8"));
    text(sub, "  ·  ", Font.mediumRoundedSystemFont(10), GREY);
  }
  text(sub, dayName(t.date), Font.mediumRoundedSystemFont(10), GREY);
  row.addSpacer();
  const income = t.kind === "income", transfer = t.kind === "transfer";
  text(row, `${income ? "+" : transfer ? "" : "−"}${money(t.amountCents)}`, Font.boldRoundedSystemFont(13), income ? GREEN : transfer ? GREY : WHITE);
}

async function render(widget) {
  const { data, stale, at } = await load("finance");
  const large = config.widgetFamily !== "medium";
  const total = data.accounts.reduce((n, a) => n + a.balanceCents, 0);
  const colors = new Map(data.accounts.map((a) => [a.name, a.color]));

  const header = widget.addStack();
  header.centerAlignContent();
  const title = header.addStack();
  title.layoutVertically();
  text(title, "Saldo total", Font.semiboldRoundedSystemFont(12), GREY);
  updatedAt(title, at, stale, 9);
  header.addSpacer();
  text(header, money(total), Font.boldRoundedSystemFont(large ? 24 : 20), total < 0 ? RED : WHITE);
  widget.addSpacer(large ? 8 : 6);

  // Caben tres tarjetas: si hay más cuentas, la tercera suma el resto.
  const shown = data.accounts.length <= 3 ? data.accounts : [
    ...data.accounts.slice(0, 2),
    { name: `Otras ${data.accounts.length - 2}`, color: "#94a3b8", balanceCents: data.accounts.slice(2).reduce((n, a) => n + a.balanceCents, 0) },
  ];
  const cards = widget.addStack();
  cards.spacing = 7;
  for (const a of shown) accountCard(cards, a);

  // Los espaciadores se estiran para que los movimientos lleguen hasta abajo.
  if (large) widget.addSpacer(12);
  else widget.addSpacer();
  const recent = data.recent.slice(0, large ? 6 : 1);
  recent.forEach((t, i) => {
    if (i > 0) widget.addSpacer();
    movement(widget, t, colors);
  });
  if (recent.length < 4 && large) widget.addSpacer();
}

const widget = new ListWidget();
widget.backgroundGradient = background("#132a3f", "#0b1120");
widget.setPadding(14, 15, 14, 15);
try {
  await render(widget);
} catch (e) {
  text(widget, e.message, Font.systemFont(12)).lineLimit = 4;
}
widget.url = openUrl("/finanzas");
widget.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentLarge();
Script.complete();
