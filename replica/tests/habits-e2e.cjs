// Prueba de punta a punta de Fitness → Hábitos (API + vista móvil).
// Uso: NODE_PATH=$(npm root -g) node replica/tests/habits-e2e.cjs <carpeta-capturas>  (API en 5080, Vite en 5173)
const { chromium, devices } = require("playwright");
const assert = require("assert");
const B = process.env.BASE_URL || "http://localhost:5173", out = process.argv[2];
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices["iPhone 13"] });
  const page = await ctx.newPage(); const errs = []; page.on("pageerror", e => errs.push(e.message)); page.on("console", m => m.type()==="error" && errs.push(m.text()));
  const r = await ctx.request.post(`${B}/api/auth/register`, { data: { email: `h${Date.now()}@x.es`, password: "Prueba12345!", remember: true } });
  assert.ok(r.ok());
  const mk = async d => { const x = await ctx.request.post(`${B}/api/habits`, { data: d }); assert.ok(x.ok(), await x.text()); return (await x.json()).id; };
  const snus = await mk({ name: "Snups", emoji: "🚫", kind: "quit", target: 3, color: "#2a9d8f", category: "Healthy" });
  const agua = await mk({ name: "Beber agua", emoji: "💧", target: 2500, unit: "ml", step: 250, color: "#1f2f3a", category: "Healthy" });
  await mk({ name: "Cepillarse los dientes", emoji: "🪥", target: 2, color: "#3a3533", timeOfDay: "night" });
  const cafe = await mk({ name: "Café", emoji: "☕", target: 2, color: "#9a6a22", timeOfDay: "morning" });
  await mk({ name: "Leer", emoji: "📖", target: 1, color: "#3b2a33", category: "Desarrollo" });
  // validaciones
  let bad = await ctx.request.post(`${B}/api/habits`, { data: { name: "", target: 1 } }); assert.equal(bad.status(), 400);
  bad = await ctx.request.post(`${B}/api/habits`, { data: { name: "x", target: 0 } }); assert.equal(bad.status(), 400);
  // historial: café 3 días atrás cumplido → racha; snus pasado del límite anteayer
  const d = n => { const t = new Date(); t.setDate(t.getDate() - n); return t.toISOString().slice(0,10).replace(/.*/, () => `${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,"0")}-${String(t.getDate()).padStart(2,"0")}`); };
  for (const n of [1,2,3]) assert.ok((await ctx.request.put(`${B}/api/habits/${cafe}/log`, { data: { date: d(n), count: 2 } })).ok());
  assert.ok((await ctx.request.put(`${B}/api/habits/${snus}/log`, { data: { date: d(5), count: 0 } })).ok());
  assert.ok((await ctx.request.put(`${B}/api/habits/${snus}/log`, { data: { date: d(2), count: 5 } })).ok());
  const fut = await ctx.request.put(`${B}/api/habits/${cafe}/log`, { data: { date: d(-1), count: 1 } }); assert.equal(fut.status(), 400);
  const wk = await (await ctx.request.get(`${B}/api/habits/week`)).json();
  const by = n => wk.habits.find(h => h.name === n);
  console.log("rachas: café", by("Café").streak, "snus", by("Snups").streak, "agua", by("Beber agua").streak);
  assert.equal(by("Café").streak, 3); // ayer, anteayer, hace 3 (hoy sin cumplir no rompe)
  assert.equal(by("Snups").streak, 2); // hoy y ayer limpios; anteayer se pasó
  const st = await (await ctx.request.get(`${B}/api/habits/${snus}/stats`)).json();
  console.log("stats snus", JSON.stringify({ c: st.currentStreak, b: st.bestStreak, d: st.daysDone }));

  await page.goto(`${B}/habitos`); await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/1-lista.png` });
  assert.equal(await page.locator(".habit-card").count(), 5);
  // categoría
  await page.locator(".habit-cats .habit-chip", { hasText: "Healthy" }).click();
  assert.equal(await page.locator(".habit-card").count(), 2);
  await page.locator(".habit-cats .habit-chip", { hasText: "Todos" }).click();
  // filtros
  await page.locator(".habit-filter-btn").click(); await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/2-filtros.png` });
  await page.locator(".habit-filter-opt", { hasText: "Cumplido" }).last().click();
  await page.locator(".habit-filter-opt", { hasText: "Noche" }).click();
  await page.mouse.click(200, 560); await page.waitForTimeout(300);
  console.log("filtro cumplido+noche:", await page.locator(".habit-card").count(), "| etiqueta:", await page.locator(".habit-filter-btn").innerText());
  await page.locator(".habit-filter-btn").click(); await page.locator(".habit-filter-opt", { hasText: "Todos" }).first().click(); await page.locator(".habit-filter-row").last().locator(".habit-filter-opt", { hasText: "Todos" }).click(); await page.mouse.click(200, 560); await page.waitForTimeout(300);
  assert.equal(await page.locator(".habit-card").count(), 5);
  // detalle agua: agregar 2 veces (250) y check
  await page.locator(".habit-card", { hasText: "Beber agua" }).click(); await page.waitForTimeout(400);
  await page.locator(".habit-action-main").click(); await page.locator(".habit-action-main").click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/3-detalle.png` });
  assert.equal(await page.locator(".habit-big-count").innerText(), "500");
  await page.locator(".habit-bottom-btn", { hasText: "Memo" }).click();
  await page.locator(".habit-panel textarea").fill("Buen día");
  await page.locator(".habit-panel .btn-primary").click(); await page.waitForTimeout(500);
  await page.locator(".habit-bottom-btn", { hasText: "Estadística" }).click(); await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/4-stats.png` });
  await page.locator(".habit-round-btn[aria-label=Volver]").click(); await page.waitForTimeout(900);
  assert.match(await page.locator(".habit-card", { hasText: "Beber agua" }).innerText(), /500\/2\.?500 ml/);
  const w2 = await (await ctx.request.get(`${B}/api/habits/week`)).json();
  assert.equal(Object.values(w2.habits.find(h=>h.name==="Beber agua").notes)[0], "Buen día");
  // día anterior y semana anterior
  await page.locator(".habit-nav-arrow[aria-label='Semana anterior']").click(); await page.waitForTimeout(900);
  console.log("semana anterior título:", await page.locator(".habit-day-title").innerText(), "tarjetas:", await page.locator(".habit-card").count());
  await page.locator(".habit-day-title").click(); await page.waitForTimeout(900);
  // nuevo hábito por formulario
  await page.locator(".habit-add-btn").click(); await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/5-form.png` });
  await page.locator(".habit-kind button", { hasText: "Dejar" }).click();
  await page.locator(".habit-form-name input").last().fill("Picar entre horas");
  await page.locator(".habit-form .btn-primary").click(); await page.waitForTimeout(900);
  assert.equal(await page.locator(".habit-card").count(), 6);
  // editar + borrar
  await page.locator(".habit-card", { hasText: "Picar" }).click(); await page.waitForTimeout(300);
  await page.locator(".habit-round-btn[aria-label='Más opciones']").click(); await page.locator(".habit-menu button", { hasText: "Eliminar" }).click();
  await page.locator(".modal .btn-danger, .modal button", { hasText: "Eliminar" }).last().click(); await page.waitForTimeout(900);
  assert.equal(await page.locator(".habit-card").count(), 5);
  // deslizar a la derecha sobre «Leer» (objetivo 1) lo marca; sobre «Beber agua» hasta la mitad ≈ 1250 ml
  const swipe = async (name, frac) => {
    const box = await page.locator(".habit-card", { hasText: name }).boundingBox();
    const y = box.y + box.height / 2, x0 = frac < 0 ? box.x + box.width - 20 : box.x + 20;
    await page.mouse.move(x0, y); await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(x0 + (box.width * frac * i) / 12, y);
    await page.mouse.up(); await page.waitForTimeout(900);
  };
  await swipe("Leer", 0.95);
  assert.match(await page.locator(".habit-card", { hasText: "Leer" }).innerText(), /1\/1/);
  assert.equal(await page.locator(".habit-detail").count(), 0, "deslizar no debe abrir el detalle");
  await swipe("Beber agua", 0.3);
  const aguaTxt = await page.locator(".habit-card", { hasText: "Beber agua" }).innerText();
  console.log("agua tras deslizar:", aguaTxt.replace(/\n/g, " "));
  const w3 = await (await ctx.request.get(`${B}/api/habits/week`)).json();
  const aguaHoy = Object.values(w3.habits.find(h => h.name === "Beber agua").counts)[0];
  assert.ok(aguaHoy > 500 && aguaHoy % 250 === 0, "agua debe subir en pasos de 250: " + aguaHoy);
  // a la izquierda quita: «Leer» vuelve a 0 y «Beber agua» baja
  await swipe("Leer", -0.95);
  assert.match(await page.locator(".habit-card", { hasText: "Leer" }).innerText(), /0\/1/);
  await swipe("Beber agua", -0.2);
  const w4 = await (await ctx.request.get(`${B}/api/habits/week`)).json();
  const aguaBaja = Object.values(w4.habits.find(h => h.name === "Beber agua").counts)[0] ?? 0;
  console.log("agua tras deslizar a la izquierda:", aguaBaja);
  assert.ok(aguaBaja < aguaHoy && aguaBaja % 250 === 0, "agua debe bajar en pasos de 250");
  assert.equal(await page.locator(".habit-detail").count(), 0, "deslizar a la izquierda no debe abrir el detalle");
  // organizar: bajar el primero
  await page.locator(".habit-order-btn").click(); await page.waitForTimeout(300);
  const first = await page.locator(".habit-order-row .habit-card-name").first().innerText();
  await page.locator(".habit-order-arrows button[aria-label^='Bajar']").first().click(); await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}/7-organizar.png` });
  await page.locator(".habit-order-bar .btn-primary").click(); await page.waitForTimeout(900);
  const names = await page.locator(".habit-card .habit-card-name").allInnerTexts();
  console.log("orden:", names.join(" > "));
  assert.equal(names[1], first, "el primero pasa a segundo");
  await page.screenshot({ path: `${out}/8-tras-deslizar.png` });
  // alarmas desde el detalle de «Leer»
  await page.locator(".habit-card", { hasText: "Leer" }).click(); await page.waitForTimeout(400);
  await page.locator(".habit-bottom-btn", { hasText: "Alarmas" }).click();
  await page.locator(".habit-alarm-add").click();
  await page.locator(".habit-alarm input[type=time]").first().fill("08:00");
  await page.locator(".habit-alarm-add").click();
  await page.locator(".habit-alarm input[type=time]").nth(1).fill("21:30");
  await page.screenshot({ path: `${out}/9-alarmas.png` });
  await page.locator(".habit-panel .btn-primary").click(); await page.waitForTimeout(800);
  console.log("línea del día:", await page.locator(".habit-detail-day").innerText());
  await page.locator(".habit-round-btn[aria-label=Volver]").click(); await page.waitForTimeout(600);
  const w5 = await (await ctx.request.get(`${B}/api/habits/week`)).json();
  const leer = w5.habits.find(h => h.name === "Leer");
  assert.deepEqual(leer.reminders, ["08:00", "21:30"]);
  bad = await ctx.request.put(`${B}/api/habits/${leer.id}`, { data: { name: "Leer", target: 1, reminders: ["25:00"] } }); assert.equal(bad.status(), 400);

  // tarea programada: sin clave no existe; con clave y hora simulada decide los avisos
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const today = d(0);
    const cron = async (at) => (await (await ctx.request.post(`${B}/api/cron/habits?dry=true&at=${today}T${at}`, { headers: { "X-Cron-Secret": secret } })).json()).sent.filter(x => x.userId === leer.userId || true);
    assert.equal((await ctx.request.post(`${B}/api/cron/habits?dry=true`)).status(), 404);
    assert.equal((await ctx.request.post(`${B}/api/cron/habits?dry=true`, { headers: { "X-Cron-Secret": "mala" } })).status(), 404);
    const mine = r => r.filter(x => x.key.startsWith(`h${leer.id}@`) || x.key === "pending");
    let r = await cron("08:03"); console.log("08:03 →", JSON.stringify(mine(r).map(x => x.key + " | " + x.title + " | " + x.body)));
    const myAlarm = mine(r).find(x => x.key === `h${leer.id}@08:00`);
    assert.ok(myAlarm);
    const myUser = myAlarm.userId;
    r = await cron("08:30"); assert.ok(!mine(r).some(x => x.key === `h${leer.id}@08:00`), "fuera de la ventana no avisa");
    // la base local guarda usuarios de otras pruebas: se mira solo el resumen de este usuario
    const mineSummary = r => r.find(x => x.key === "pending" && x.userId === myUser);
    r = await cron("22:46"); const p = mineSummary(r);
    console.log("22:46 →", p && p.title + " | " + p.body); assert.ok(p && /Leer/.test(p.body), "resumen de la noche con Leer pendiente");
    // si se cumple, la alarma ya no salta
    const lr = await ctx.request.put(`${B}/api/habits/${leer.id}/log`, { data: { date: today, count: 1 } }); assert.ok(lr.ok(), "apuntar Leer: " + lr.status() + " " + await lr.text());
    r = await cron("21:31"); assert.ok(!mine(r).some(x => x.key === `h${leer.id}@21:30`), "cumplido: sin alarma");
    r = await cron("22:46"); const p2 = mineSummary(r); console.log("22:46 tras cumplir Leer →", p2 && p2.body);
    assert.ok(p2 && !/Leer/.test(p2.body), "cumplido: no sale en el resumen");
  } else console.log("(sin CRON_SECRET: se omite la prueba de la tarea programada)");
  // unidades: al poner «ml» el paso pasa a 250 y el detalle permite apuntar en ml
  await page.locator(".habit-add-btn").click(); await page.waitForTimeout(300);
  await page.locator(".habit-form-name input").last().fill("Agua con gas");
  const unitInput = page.locator(".habit-form .field", { hasText: "Unidad" }).locator("input");
  await unitInput.fill("ml");
  assert.equal(await page.locator(".habit-form .field", { hasText: "Suma cada vez" }).locator("input").inputValue(), "250");
  await page.locator(".habit-form .field", { hasText: "Objetivo al día" }).locator("input").fill("1000");
  await page.locator(".habit-form .btn-primary").click(); await page.waitForTimeout(900);
  await page.locator(".habit-card", { hasText: "Agua con gas" }).click(); await page.waitForTimeout(400);
  console.log("chips:", (await page.locator(".habit-amount-chip").allInnerTexts()).join(" "));
  await page.locator(".habit-amount-chip", { hasText: "+330 ml" }).click();
  await page.locator(".habit-amount-custom input").fill("120");
  await page.locator(".habit-amount-btn[aria-label='Añadir esa cantidad']").click();
  await page.locator(".habit-amount-custom input").fill("50");
  await page.locator(".habit-amount-btn[aria-label='Quitar esa cantidad']").click();
  assert.equal(await page.locator(".habit-big-count").innerText(), "400");
  await page.screenshot({ path: `${out}/10-unidades.png` });
  await page.locator(".habit-round-btn[aria-label=Volver]").click(); await page.waitForTimeout(900);
  assert.match(await page.locator(".habit-card", { hasText: "Agua con gas" }).innerText(), /400\/1000 ml/);
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log("desborde horizontal:", ov, "errores:", errs);
  await page.screenshot({ path: `${out}/6-final.png` });
  await b.close();
})().catch(e => { console.error("FALLO", e.message); process.exit(1); });
