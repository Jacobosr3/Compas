// Scriptable · widget grande (o mediano, solo saldos): cuentas y últimos movimientos.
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

const money = (cents) => `${(cents / 100).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")} €`;

async function render(widget) {
  const { data, stale } = await load("finance");
  const large = config.widgetFamily !== "medium";
  const row = (left, right, size, color, bold) => {
    const s = widget.addStack();
    label(s, left, size, color, bold);
    s.addSpacer();
    label(s, right, size, color, bold);
  };
  row(stale ? "Cuentas (sin conexión)" : "Cuentas", money(data.accounts.reduce((n, a) => n + a.balanceCents, 0)), 13, Color.white(), true);
  widget.addSpacer(3);
  for (const a of data.accounts.slice(0, large ? 6 : 3)) row(a.name, money(a.balanceCents), 12, new Color(a.color), false);
  if (large) {
    widget.addSpacer(8);
    label(widget, "Últimos movimientos", 13, Color.white(), true);
    widget.addSpacer(3);
    for (const t of data.recent) {
      const sign = t.kind === "income" ? "+" : t.kind === "expense" ? "-" : "";
      const color = t.kind === "income" ? new Color("#22c55e") : GREY;
      row(`${t.date.slice(8, 10)}/${t.date.slice(5, 7)}  ${t.label}`, `${sign}${money(t.amountCents)}`, 12, color, false);
    }
  }
  widget.addSpacer();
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
else await widget.presentLarge();
Script.complete();
