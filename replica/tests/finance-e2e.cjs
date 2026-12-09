// Prueba de extremo a extremo de Finanzas con Playwright.
// Requisitos: API local (src/Compas.Api, puerto 5080, SQLite de desarrollo) y Vite (5173) arrancados.
// Uso: node replica/tests/finance-e2e.cjs [carpeta-capturas]
// Crea un usuario nuevo cada vez, así que no toca los datos de nadie.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const BASE = process.env.BASE_URL || "http://localhost:5173";
const shots = process.argv[2];
const results = [];
let pageRef = null;
async function step(name, fn) {
  try {
    await fn();
    results.push(["PASS", name]);
  } catch (e) {
    results.push(["FAIL", name, e.message.split("\n")[0]]);
    if (shots) await pageRef?.screenshot({ path: path.join(shots, "fallo-" + name.slice(0, 3) + ".png"), fullPage: true }).catch(() => {});
    // Cierra modales abiertos para que un fallo no arrastre a los pasos siguientes.
    for (let i = 0; i < 3; i++) await pageRef?.keyboard.press("Escape").catch(() => {});
  }
  console.log(results[results.length - 1].join("  "));
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const email = `fin-${Date.now()}@test.local`;
  const reg = await ctx.request.post(`${BASE}/api/auth/register`, { data: { email, password: "Prueba12345!", remember: true } });
  assert.equal(reg.status(), 200, "registro");
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  pageRef = page;
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (n) => shots && (await page.screenshot({ path: path.join(shots, n + ".png"), fullPage: true }));

  await step("F00 estado vacío con primeros pasos", async () => {
    await page.goto(`${BASE}/finanzas`);
    await page.getByText("Empieza en tres pasos").waitFor();
    await shot("e2e-01-vacio");
  });

  await step("F01 crear cuenta con saldo", async () => {
    await page.getByRole("button", { name: "Crear mi primera cuenta" }).click();
    await page.getByLabel("Nombre").fill("Banco principal");
    await page.getByLabel("Saldo actual").fill("2.500,00");
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.getByText("Patrimonio neto").waitFor();
    await page.locator(".fin-hero-num", { hasText: "2500,00" }).waitFor();
  });

  await step("F01 segunda cuenta (ahorro) desde Patrimonio", async () => {
    await page.getByRole("button", { name: "Patrimonio", exact: true }).click();
    await page.getByRole("button", { name: "+ Cuenta" }).click();
    await page.getByLabel("Nombre").fill("Hucha");
    await page.getByRole("button", { name: /Ahorro/ }).click();
    await page.getByLabel("Saldo actual").fill("1000");
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.locator(".fin-acc-card", { hasText: "Hucha" }).waitFor();
  });

  await step("F02 apuntar un gasto con categoría", async () => {
    await page.locator(".fin-add").click();
    await page.getByLabel("Importe", { exact: true }).fill("42,5");
    await page.locator(".fin-cat-pick", { hasText: "Supermercado" }).click();
    await page.getByLabel("Concepto").fill("Compra semanal");
    await shot("e2e-02-gasto");
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.getByRole("button", { name: "Movimientos", exact: true }).click();
    await page.locator(".fin-tx", { hasText: "Compra semanal" }).waitFor();
    assert.match(await page.locator(".fin-tx", { hasText: "Compra semanal" }).innerText(), /42,50/);
  });

  await step("F02 transferencia entre cuentas", async () => {
    await page.locator(".fin-add").click();
    await page.getByRole("tab", { name: "Transferencia" }).click();
    await page.getByLabel("Importe", { exact: true }).fill("100");
    await page.getByLabel("Hacia").selectOption({ label: "Hucha" });
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.locator(".fin-tx", { hasText: "Banco principal → Hucha" }).waitFor();
  });

  await step("F02 editar y borrar un movimiento", async () => {
    await page.locator(".fin-tx", { hasText: "Compra semanal" }).click();
    await page.getByLabel("Importe", { exact: true }).fill("40");
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.locator(".fin-tx", { hasText: "Compra semanal" }).filter({ hasText: "40,00" }).waitFor();
    await page.locator(".fin-tx", { hasText: "Compra semanal" }).click();
    await page.locator(".fin-modal").getByRole("button", { name: "Eliminar" }).click();
    await page.locator(".modal-confirm").getByRole("button", { name: "Eliminar" }).click();
    await page.locator(".fin-tx", { hasText: "Compra semanal" }).waitFor({ state: "detached" });
  });

  await step("F02 validación: importe vacío", async () => {
    await page.locator(".fin-add").click();
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.getByText("Escribe un importe mayor que 0.").waitFor();
    await page.getByRole("button", { name: "Cancelar" }).click();
  });

  await step("F03 ¿me lo puedo permitir? al contado y a plazos", async () => {
    await page.getByRole("button", { name: "Resumen", exact: true }).click();
    // Ya no está en el Resumen: vive en Simular.
    await page.locator(".fin-hero").waitFor();
    assert.equal(await page.locator(".fin-afford").count(), 0);
    await page.getByRole("button", { name: "Simular", exact: true }).click();
    const card = page.locator(".fin-afford");
    await card.getByLabel("¿Cuánto cuesta?").fill("300");
    await card.getByRole("button", { name: "Comprobar" }).click();
    await card.locator(".fin-verdict").waitFor();
    await shot("e2e-03-veredicto");
    await card.getByLabel("¿Cuánto cuesta?").fill("9000");
    await card.getByRole("button", { name: "A plazos" }).click();
    await card.getByRole("button", { name: "Comprobar" }).click();
    await card.locator(".fin-verdict").waitFor();
    assert.match(await card.locator(".fin-verdict").innerText(), /Cuota/);
  });

  await step("F04 presupuesto", async () => {
    await page.getByRole("button", { name: "Presupuestos", exact: true }).click();
    await page.getByRole("button", { name: "Crear presupuesto" }).click();
    await page.getByLabel("Categoría").selectOption({ label: "🍽️ Restaurantes" });
    await page.getByLabel("Límite al mes").fill("150");
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.locator(".fin-budget", { hasText: "Restaurantes" }).waitFor();
  });

  await step("F05 recurrente con fecha pasada se registra solo", async () => {
    await page.getByRole("button", { name: "Recurrentes", exact: true }).click();
    await page.getByRole("button", { name: "Añadir recurrente" }).click();
    await page.getByLabel("Nombre").fill("Gimnasio");
    await page.getByLabel("Importe", { exact: true }).fill("35");
    const d = new Date();
    d.setDate(d.getDate() - 3);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    await page.getByLabel("Próxima fecha").fill(iso);
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.locator(".fin-row", { hasText: "Gimnasio" }).waitFor();
    // Puede caer en el mes anterior: se busca en todo el historial.
    await page.getByRole("button", { name: "Movimientos", exact: true }).click();
    await page.getByPlaceholder("Buscar concepto, categoría o cuenta").fill("gimnasio");
    await page.locator(".fin-tx", { hasText: "Gimnasio" }).first().waitFor();
    await page.getByPlaceholder("Buscar concepto, categoría o cuenta").fill("");
  });

  await step("F06 simuladores de préstamo, hipoteca y ahorro", async () => {
    await page.getByRole("button", { name: "Simular", exact: true }).click();
    await page.getByRole("tab", { name: "Préstamo" }).click();
    await page.getByLabel("Importe", { exact: true }).fill("18000");
    await page.getByLabel("Interés anual (TIN %)").fill("7");
    await page.getByLabel("Plazo (meses)").fill("60");
    await page.locator(".fin-sim-result .fin-hero-num", { hasText: "356,42" }).waitFor();
    await page.getByRole("tab", { name: "Hipoteca" }).click();
    await page.locator(".fin-sim-result").getByText("Necesitas ahorrado").waitFor();
    await page.getByRole("tab", { name: "Ahorro" }).click();
    await page.locator(".fin-sim-result").getByText("Rendimiento").waitFor();
    await shot("e2e-04-ahorro");
  });

  await step("F07 importar CSV y no duplicar al repetir", async () => {
    const csv = path.join(os.tmpdir(), `movs-${Date.now()}.csv`);
    fs.writeFileSync(csv, "Fecha;Concepto;Importe;Saldo\n01/11/2026;Café;-2,50;100\n02/11/2026;Bizum Ana;15,00;115\n03/11/2026;Farmacia;-12,30;102,7\n");
    await page.getByRole("button", { name: "Importar", exact: true }).click();
    await page.locator('.fin-drop input[type="file"]').setInputFiles(csv);
    await page.getByRole("button", { name: "Importar 3 movimientos" }).waitFor();
    await shot("e2e-05-importar");
    await page.getByRole("button", { name: "Importar 3 movimientos" }).click();
    await page.getByText("Importados 3 movimientos").waitFor();
    await page.locator('.fin-drop input[type="file"]').setInputFiles(csv);
    await page.getByRole("button", { name: "Importar 3 movimientos" }).click();
    await page.getByText(/Importados 0 movimientos · 3 saltados/).waitFor();
  });

  await step("F08 búsqueda sin tildes en todo el historial", async () => {
    await page.getByRole("button", { name: "Movimientos", exact: true }).click();
    await page.getByPlaceholder("Buscar concepto, categoría o cuenta").fill("cafe");
    await page.locator(".fin-tx", { hasText: "Café" }).waitFor();
  });

  await step("F09 categoría nueva", async () => {
    await page.getByRole("button", { name: "Categorías", exact: true }).click();
    await page.getByRole("button", { name: "+ Categoría" }).first().click();
    await page.getByLabel("Nombre").fill("Mascotas");
    await page.getByRole("button", { name: "🐾" }).click();
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.locator(".fin-cat-chip", { hasText: "Mascotas" }).waitFor();
  });

  await step("F10 recurrente compartido: reparto, cobro e ingreso", async () => {
    await page.getByRole("button", { name: "Recurrentes", exact: true }).click();
    await page.getByRole("button", { name: "+ Recurrente" }).click();
    await page.getByLabel("Nombre").fill("Plataforma de series");
    await page.getByLabel("Importe", { exact: true }).fill("60");
    await page.getByText("Gasto compartido").click();
    await page.getByLabel("Nombre de la persona 1").fill("Ana");
    await page.getByRole("button", { name: "+ Persona" }).click();
    await page.getByLabel("Nombre de la persona 2").fill("Luis");
    await page.getByRole("button", { name: "Repartir a partes iguales" }).click();
    await page.getByText("Tu parte: 20,00").waitFor();
    await shot("e2e-06-compartido");
    await page.getByRole("button", { name: "Guardar" }).click();
    assert.match(await page.locator(".fin-row", { hasText: "Plataforma de series" }).innerText(), /compartido con Ana, Luis/);
    assert.equal(await page.getByText("Por cobrar").count(), 0);
    // La fecha por defecto es hoy: se registra ya y aparece en «Te deben» del Resumen.
    await page.getByRole("button", { name: "Resumen", exact: true }).click();
    await page.locator(".fin-owed-mini .fin-hero-num", { hasText: "40,00" }).waitFor();
    await page.getByRole("button", { name: "Marcar cobros ›" }).click();
    const ana = page.locator(".fin-owed-row", { hasText: "Ana" });
    await ana.locator("input").check();
    await page.locator(".fin-owed-mini .fin-hero-num", { hasText: "20,00" }).waitFor();
    await shot("e2e-07-por-cobrar");
    await page.getByRole("button", { name: "Movimientos", exact: true }).click();
    await page.locator(".fin-tx", { hasText: "Ana · Plataforma de series" }).filter({ hasText: "+20,00" }).waitFor();
    // El gasto se registró entero (60 €) y desde su ficha se puede desmarcar el cobro.
    await page.locator(".fin-tx", { hasText: "Plataforma de series" }).filter({ hasText: "60,00" }).click();
    await page.locator(".fin-modal .fin-owed-row", { hasText: "Ana" }).locator("input").uncheck();
    await page.locator(".fin-modal .fin-owed-row:not(.paid)", { hasText: "Ana" }).waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".fin-tx", { hasText: "Ana · Plataforma de series" }).waitFor({ state: "detached" });
  });

  await step("F11 gasto puntual compartido desde «+»: reparto, cobro y edición", async () => {
    await page.locator(".fin-add").click();
    await page.getByLabel("Importe", { exact: true }).fill("90");
    await page.getByLabel("Concepto").fill("Cena de cumpleaños");
    await page.getByText("Gasto compartido").click();
    await page.getByLabel("Nombre de la persona 1").fill("Marta");
    await page.getByRole("button", { name: "+ Persona" }).click();
    await page.getByLabel("Nombre de la persona 2").fill("Pablo");
    await page.getByRole("button", { name: "Repartir a partes iguales" }).click();
    await page.getByText("Tu parte: 30,00").waitFor();
    await shot("e2e-08-gasto-compartido");
    await page.getByRole("button", { name: "Guardar" }).click();
    // El gasto entero sale de la cuenta y en su ficha se marca quién ha pagado.
    const cena = page.locator(".fin-tx", { hasText: "Cena de cumpleaños" }).filter({ hasText: "90,00" });
    await cena.click();
    await page.locator(".fin-modal .fin-owed-row", { hasText: "Marta" }).locator("input").check();
    await page.locator(".fin-modal .fin-owed-row.paid", { hasText: "Marta" }).waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".fin-tx", { hasText: "Marta · Cena de cumpleaños" }).filter({ hasText: "+30,00" }).waitFor();
    // Lo cobrado entra como ingreso en «Otros ingresos».
    await page.locator(".fin-tx", { hasText: "Marta · Cena de cumpleaños" }).filter({ hasText: "Otros ingresos" }).waitFor();
    // Cambiar el reparto mantiene lo cobrado y ajusta su ingreso; quitar a alguien lo quita de la lista.
    await cena.click();
    await page.getByLabel("Lo que le toca a Marta").fill("40");
    await page.getByRole("button", { name: "Quitar a Pablo" }).click();
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.locator(".fin-tx", { hasText: "Marta · Cena de cumpleaños" }).filter({ hasText: "+40,00" }).waitFor();
    // Marta ya pagó y Pablo se quitó: en el Resumen solo quedan Ana y Luis del recurrente (40 €).
    await page.getByRole("button", { name: "Resumen", exact: true }).click();
    await page.locator(".fin-owed-mini .fin-hero-num", { hasText: "40,00" }).waitFor();
    await page.getByRole("button", { name: "Marcar cobros ›" }).click();
    await page.locator(".fin-owed-row", { hasText: "Luis" }).waitFor();
    assert.equal(await page.locator(".fin-owed-row", { hasText: /Pablo|Marta/ }).count(), 0);
  });

  await step("F12 recurrente de inversión: sale de la cuenta y compra participaciones", async () => {
    await page.getByRole("button", { name: "Patrimonio", exact: true }).click();
    await page.getByRole("button", { name: "+ Inversión" }).click();
    await page.getByLabel("Nombre").fill("Fondo indexado");
    await page.getByLabel("Participaciones").fill("10");
    await page.getByLabel("Precio actual (€)").fill("50");
    await page.getByLabel("Total invertido").fill("500");
    await page.getByRole("button", { name: "Guardar" }).click();
    const fondo = page.locator(".fin-row", { hasText: "Fondo indexado" });
    await fondo.filter({ hasText: "500,00" }).waitFor();

    await page.getByRole("button", { name: "Recurrentes", exact: true }).click();
    await page.getByRole("button", { name: "+ Recurrente" }).click();
    await page.locator(".fin-modal").getByRole("button", { name: "Inversión", exact: true }).click();
    await page.getByLabel("Importe", { exact: true }).fill("100");
    await page.getByLabel("Va a la inversión").selectOption({ label: "Fondo indexado" });
    assert.equal(await page.getByLabel("Nombre").inputValue(), "Aportación a Fondo indexado");
    await shot("e2e-09-recurrente-inversion");
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.locator(".fin-row", { hasText: "Aportación a Fondo indexado" }).filter({ hasText: "→ Fondo indexado" }).waitFor();
    await page.getByText("A inversiones").waitFor();

    // Hoy ya se registró: la inversión sube 100 € (2 participaciones a 50 €) y el dinero sale de la cuenta.
    await page.getByRole("button", { name: "Patrimonio", exact: true }).click();
    await fondo.filter({ hasText: "600,00" }).waitFor();
    assert.match(await fondo.innerText(), /12 × 50/);
    await page.getByRole("button", { name: "Movimientos", exact: true }).click();
    const aport = page.locator(".fin-tx", { hasText: "Banco principal → Fondo indexado" });
    await aport.filter({ hasText: "100,00" }).waitFor();
    // Borrar la aportación devuelve el dinero y las participaciones.
    await aport.click();
    await page.locator(".fin-modal").getByText("Aportación a inversión").waitFor();
    await page.locator(".fin-modal").getByRole("button", { name: "Eliminar" }).click();
    await page.locator(".modal-confirm").getByRole("button", { name: "Eliminar" }).click();
    await aport.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Patrimonio", exact: true }).click();
    await fondo.filter({ hasText: "500,00" }).waitFor();
  });

  await step("F13 aportación puntual a inversión desde «+»", async () => {
    await page.locator(".fin-add").click();
    await page.getByRole("tab", { name: "Inversión" }).click();
    await page.getByLabel("Importe", { exact: true }).fill("50");
    await page.getByLabel("A la inversión").selectOption({ label: "Fondo indexado" });
    await shot("e2e-10-aportacion");
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.getByRole("button", { name: "Patrimonio", exact: true }).click();
    const fondo = page.locator(".fin-row", { hasText: "Fondo indexado" });
    await fondo.filter({ hasText: "550,00" }).waitFor();
    assert.match(await fondo.innerText(), /11 × 50/);
    await page.getByRole("button", { name: "Movimientos", exact: true }).click();
    const aport = page.locator(".fin-tx", { hasText: "Aportación a Fondo indexado" }).filter({ hasText: "Banco principal → Fondo indexado" });
    await aport.filter({ hasText: "50,00" }).waitFor();
    // Al editarla solo se cambian fecha y concepto.
    await aport.click();
    await page.locator(".fin-modal").getByText("Aportación a inversión").waitFor();
    await page.keyboard.press("Escape");
  });

  await step("F14 ojo: ocultar y mostrar importes (se recuerda al recargar)", async () => {
    await page.getByRole("button", { name: "Resumen", exact: true }).click();
    const hero = page.locator(".fin-hero .fin-hero-num");
    await hero.waitFor();
    assert.match(await hero.innerText(), /\d/);
    await page.getByRole("button", { name: "Ocultar importes" }).click();
    await page.locator(".fin-hero .fin-hero-num", { hasText: "•••••" }).waitFor();
    assert.doesNotMatch(await page.locator(".fin-hero").innerText(), /\d+,\d\d/);
    await shot("e2e-11-ojo");
    await page.reload();
    await page.locator(".fin-hero .fin-hero-num", { hasText: "•••••" }).waitFor();
    await page.getByRole("button", { name: "Mostrar importes" }).click();
    await page.locator(".fin-hero .fin-hero-num", { hasText: /\d/ }).waitFor();
  });

  await step("F15 nómina: el resumen va de nómina a nómina", async () => {
    const d = new Date(Date.now() - 5 * 86400000);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    await page.getByRole("button", { name: "Recurrentes", exact: true }).click();
    await page.getByRole("button", { name: "+ Recurrente" }).click();
    await page.locator(".fin-modal").getByRole("button", { name: "Ingreso", exact: true }).click();
    await page.getByLabel("Nombre").fill("Nómina");
    await page.getByLabel("Importe", { exact: true }).fill("2000");
    await page.getByLabel("Categoría").selectOption({ label: "💼 Nómina" });
    await page.getByLabel("Próxima fecha").fill(iso);
    await page.getByRole("button", { name: "Guardar" }).click();
    await page.locator(".fin-row", { hasText: "Nómina" }).waitFor();
    await page.getByRole("button", { name: "Resumen", exact: true }).click();
    const day = String(d.getDate());
    await page.locator(".fin-delta", { hasText: "desde la nómina del " + day }).waitFor();
    await page.locator(".fin-month h3", { hasText: "Desde la nómina del " + day }).waitFor();
    // La nómina entró hace 5 días: el periodo la incluye.
    const monthText = await page.locator(".fin-month").innerText();
    assert.match(monthText, /Ingresos\s+20\d\d\D/, "texto: " + JSON.stringify(monthText));
    await shot("e2e-12-nomina");
  });

  await step("F16 ¿me lo puedo permitir? desde una cuenta concreta", async () => {
    await page.getByRole("button", { name: "Simular", exact: true }).click();
    const card = page.locator(".fin-afford");
    await card.getByLabel("¿Cuánto cuesta?").fill("5000");
    await card.getByLabel("¿De qué cuenta sale?").selectOption({ index: 2 });
    await card.getByRole("button", { name: "Comprobar" }).click();
    await card.locator(".fin-verdict", { hasText: "No te llega en Hucha" }).waitFor();
    assert.match(await card.locator(".fin-verdict").innerText(), /Con el resto de tus cuentas sí llegarías/);
    await shot("e2e-13-afford-cuenta");
    await card.getByLabel("¿Cuánto cuesta?").fill("50");
    await card.getByRole("button", { name: "Comprobar" }).click();
    await card.locator(".fin-verdict", { hasText: "Saldría de Hucha" }).waitFor();
  });

  await step("F17 atajo de Apple Pay: cuenta por la tarjeta y categoría elegida", async () => {
    const tk = await ctx.request.post(`${BASE}/api/tokens`, { data: { name: "Atajo e2e", kind: "expense" } });
    assert.equal(tk.status(), 200);
    const headers = { Authorization: "Bearer " + (await tk.json()).value };
    const post = async (path, data) => {
      const r = await ctx.request.post(`${BASE}/api/quick/${path}`, { headers, data });
      return [r.status(), await r.text()];
    };
    // Tarjeta «HUCHA Visa» → cuenta Hucha; comercio desconocido → sin categoría.
    let [st, txt] = await post("expense", { importe: "12,30", comercio: "Zumeria Pepita Centro", tarjeta: "HUCHA Visa" });
    assert.equal(st, 200, txt);
    assert.match(txt, /sin categoría · Hucha/, txt);
    // El paso opcional del atajo: elegir la categoría del último.
    [st, txt] = await post("expense/last", { categoria: "Restaurantes" });
    assert.equal(st, 200, txt);
    assert.match(txt, /en Restaurantes/, txt);
    // Sin categoría no adivina nada, aunque el comercio se repita. Tarjeta desconocida: avisa.
    [st, txt] = await post("expense", { importe: "8", comercio: "Zumeria Pepita Centro", tarjeta: "Revolut" });
    assert.equal(st, 200, txt);
    assert.match(txt, /sin categoría/, txt);
    assert.match(txt, /tarjeta «Revolut» sin cuenta/, txt);
    // Con categoría elegida en el atajo.
    [st, txt] = await post("expense", { importe: "35", comercio: "Lateral Fleming", tarjeta: "Banco principal", categoria: "Restaurantes" });
    assert.match(txt, /en Restaurantes · Banco principal/, txt);
  });

  await step("F18 presupuesto: de un gasto compartido solo cuenta tu parte", async () => {
    const api = (path) => `${BASE}/api/finance/${path}`;
    const rest = async () => (await (await ctx.request.get(api("budgets"))).json()).find((b) => b.categoryName === "Restaurantes");
    const before = (await rest()).spentCents;
    const accounts = await (await ctx.request.get(api("accounts"))).json();
    const cats = await (await ctx.request.get(api("categories"))).json();
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const r = await ctx.request.post(api("transactions"), { data: {
      accountId: accounts[0].id, date: iso, amountCents: 10000, kind: "expense",
      categoryId: cats.find((c) => c.name === "Restaurantes").id, note: "Cena compartida e2e",
      shares: [{ name: "Lucía", amountCents: 6000 }],
    } });
    assert.ok(r.ok(), await r.text());
    assert.equal((await rest()).spentCents - before, 4000);
  });

  await step("sin errores de JavaScript", async () => assert.deepEqual(errors, []));

  await browser.close();
  const failed = results.filter((r) => r[0] === "FAIL").length;
  console.log(`\n${results.length - failed}/${results.length} pasos correctos`);
  process.exit(failed ? 1 : 0);
})();
