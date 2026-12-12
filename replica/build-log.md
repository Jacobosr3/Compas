# Finanzas: registro de la construcción y pendientes

Rama `finanzas` (sale de `master` 9456eea). **Sin push.** Nada aplicado en Supabase.

## Qué hay
- **Backend** (`src/Compas.Api`): `Models/Finance.cs`, `Services/FinanceService.cs`,
  `Controllers/FinanceController.cs` (rutas `/api/finance/...`), migración EF `AddFinance` (SQLite, desarrollo)
  y `scripts/add_finance_postgres.sql` (Postgres/Supabase, idempotente, con RLS como el resto de tablas).
  Todo filtrado por usuario; dinero en céntimos (`long`).
- **Frontend** (`ClientApp/src`): pestaña **Finanzas** en la barra (entre Proyectos y Perfil), ruta `/finanzas`,
  `pages/finance/*`, `styles/finance.css`, `utils/money.ts`.
  Secciones: Resumen · Movimientos · Patrimonio · Presupuestos · Recurrentes · Simular · Importar · Categorías.

## Cómo se ha probado
- API con curl (SQLite): cuentas, movimientos, transferencias, validaciones, aislamiento entre usuarios,
  recurrente con día 31, importación sin duplicados, veredictos.
- `node replica/tests/finance-e2e.cjs`: **15/15** contra SQLite y **15/15 contra Postgres 16 local**
  con el esquema creado por `add_finance_postgres.sql` (el script se ejecutó dos veces: es idempotente
  y su esquema coincide con el modelo EF en columnas, índices y claves).
- Funciones de `utils/money.ts` (importes «1.234,56», CSV, cuota, amortización, ahorro).
- `npm run build` y `npm run lint` limpios; `dotnet build` sin avisos.

## Fallos encontrados y arreglados durante las pruebas
1. Al abrir Finanzas por primera vez se creaban las categorías de partida dos veces (peticiones simultáneas).
   → índice único (usuario, tipo, nombre). En el log aparece un `duplicate key` capturado: es esperado.
2. Volver a elegir el mismo CSV no hacía nada. → se vacía el selector de archivo tras leerlo.
3. El servidor corre en modo de globalización invariante: formato de euros y búsqueda sin tildes hechos a mano.
4. Desbordes en móvil (selector de importe del CSV y botón de importar).

## Pendiente (para ti)
1. **Revisar en local** la rama y decidir si se fusiona a `master`.
2. **Antes de desplegar:** ejecutar `scripts/add_finance_postgres.sql` en Supabase (SQL editor o MCP).
   Sin esas tablas, la sección Finanzas dará error en producción (el resto de la app no se ve afectada).
3. Push / merge a `master` → despliegue en Vercel.

## Fuera de alcance o por hacer
- Informe mensual en PDF (could).
- Precios de mercado automáticos (necesita proveedor y clave), widget de iPhone, importación con IA,
  gestión de vivienda: no hay descripción pública ni API.
- El histórico de patrimonio usa el valor actual de inversiones y deudas (no guardan historia).
- Idea: herramienta MCP `get_finance_summary` para que Claude consulte tus finanzas.

## Añadido después: gastos recurrentes compartidos
- En un recurrente de gasto, «Gasto compartido» permite añadir personas y lo que le toca a cada una
  (o repartir a partes iguales). Cada cargo resta el total de la cuenta y deja apuntado lo que debe cada persona.
- Recurrentes → «Por cobrar»: lista por cargo con una casilla por persona. Al marcarla se crea un ingreso con
  su parte en la cuenta del gasto; al desmarcarla se borra. También desde la ficha del movimiento.
  El Resumen muestra «Te deben» cuando hay partes pendientes.
- Tablas `FinanceRecurringShares` y `FinanceTransactionShares` (migración EF `AddFinanceShares`,
  `scripts/add_finance_shares_postgres.sql`). Cambiar el reparto afecta solo a los cargos futuros.
- E2E 16/16 (SQLite y Postgres 16 local).

## Gasto compartido desde «+»

- El modal de movimiento (gasto) tiene «Gasto compartido» con el mismo editor de personas que los recurrentes.
  Sin tablas nuevas: reutiliza `FinanceTransactionShares`; `FinanceTransactionInput.Shares` (null = sin cambios).
- Al editar, el reparto se empareja por nombre: lo ya cobrado se conserva y su ingreso se ajusta al nuevo importe;
  quitar a alguien que ya pagó borra su ingreso. Pasar el movimiento a ingreso o transferencia quita el reparto.
- E2E 17/17 (SQLite).

## Resumen y Recurrentes más limpios

- Fuera la tarjeta «¿Me lo puedo permitir?» del Resumen (sigue en Simular) y la de «Por cobrar» de Recurrentes.
- Los cobros se marcan desde «Te deben» del Resumen (se despliega con «Marcar cobros») o desde la ficha del gasto.
- E2E 17/17 (SQLite).

## Recurrentes de inversión

- Nuevo tipo de recurrente «Inversión»: cuenta de origen + inversión de destino. Cada cargo es una transferencia sin cuenta
  de destino (no cuenta como gasto) que compra participaciones al precio actual (`HoldingUnits`) y suma el importe a lo
  invertido: el patrimonio neto no baja. Borrar la aportación devuelve el dinero y las participaciones.
- La aportación solo deja cambiar fecha y concepto. Borrar la inversión borra su recurrente (las aportaciones pasadas quedan).
- Migración EF `AddFinanceInvestmentRecurring` y `scripts/add_finance_investment_recurring_postgres.sql` (aplicado en Supabase).
- E2E 18/18 en SQLite y en Postgres 16 local.

## Aportación a inversión desde «+»

- Cuarta pestaña «Inversión» en el modal de nuevo movimiento: cuenta de origen, inversión, fecha y concepto.
  La API acepta `kind: "investment"` + `holdingId` solo al crear y lo guarda como la aportación de los recurrentes
  (misma función `Contribute`). Sin cambios de esquema.
- E2E 19/19 (SQLite).

## Ojo para ocultar importes

- Botón con un ojo en la barra superior de Finanzas (en móvil, a la izquierda de la fila de «Actualizar» y el estado).
  Tapa todos los importes de la sección con «••••• €» (`setMoneyHidden` en `utils/money.ts`, solo mientras Finanzas
  está abierta) y se recuerda en el dispositivo (`localStorage`). Los campos de los formularios siguen mostrando su valor.
- Topbar acepta `leading` para ese botón. E2E 20/20 (SQLite).

## Atajo de gastos para iPhone (tarea «Crear atajo»)

- `POST /api/quick/expense` (JSON, formulario o query: amount, category, account, note, merchant, date) y
  `GET /api/quick/expense/categories|accounts` (texto, una por línea). Token propio `cmf_` en `Authorization: Bearer`,
  creado en Perfil → «Atajo de gastos»; no abre el MCP ni la captura de comidas. Respuesta en texto para la notificación.
- Categoría por nombre sin tildes; si no llega, la del último gasto con el mismo comercio/concepto. Cuenta por nombre o la
  del último gasto. Importe en texto flexible («12,50 €», «1.234,56», 12.5).
- Instrucciones en la tarjeta: atajo manual (pide importe y categoría) y automatización de Cartera al pagar con Apple Pay.
- Probado con curl en local (alta, categorías, aprendizaje por comercio, errores 400/401). Sin cambios de esquema.
- Primera vez en un comercio: categoría por palabras de su nombre (cadenas españolas habituales → categorías de partida),
  por palabras completas para no confundir «dia» con «India». Probado con curl.

## Atajo de movimientos (los cuatro tipos)

- `POST /api/quick/expense` acepta `kind` (gasto por defecto, ingreso, transferencia, inversión) y `target` (lo elegido:
  categoría, o «Origen → Destino»). `GET /api/quick/expense/options?kind=` devuelve las opciones de cada tipo, para un
  atajo lineal: tipo → importe → opción → enviar. El de Apple Pay sigue igual (sin `kind` = gasto).
- Probado con curl: los cuatro tipos, saldos y participaciones correctos, errores de tipo y de mismo origen/destino.
- Elegir cuenta en el atajo: `GET /api/quick/expense/accounts` (la última usada primero) y
  `options?kind=…&account=…` devuelve solo destinos en transferencias e inversiones. Un par «Origen → Destino» en
  `target` sigue funcionando y manda sobre `account`. Probado con curl (saldos correctos).

## 2026-12-03 · Nómina a nómina y cuenta en «¿Me lo puedo permitir?»

- Tarea 78: el periodo financiero va de nómina a nómina. Se detecta por la recurrente de ingreso mensual «Nómina» (o por los ingresos con categoría/nombre «nómina» de los últimos 15 meses). Resumen: la variación del patrimonio se mide desde el día de la última nómina, la tarjeta del mes pasa a «Desde la nómina del …» y las medias son por periodo completo de nómina a nómina. El simulador usa esas mismas medias. Sin nómina se sigue usando el mes natural. Los presupuestos siguen siendo mensuales.
- Tarea 77: «¿Me lo puedo permitir?» deja elegir la cuenta de la que sale el gasto (o las cuotas). Si esa cuenta no llega, el veredicto es «No te llega en {cuenta}» y dice cuánto falta y si moviendo dinero de otras cuentas sí llegaría.
- E2E: F15 (nómina) y F16 (cuenta en el simulador). 22/22.

## 2026-12-04 · Atajo de Apple Pay: cuenta y categoría

- `card`/`tarjeta` en `POST /api/quick/expense`: la cuenta es la que comparte una palabra con el nombre de la tarjeta de Cartera; si no hay una clara, la de siempre y el mensaje lo avisa.
- Sin categoría adivinada: el atajo envía la que eliges; si no, queda sin categoría (a petición del usuario, se quitan la lista de comercios y el aprendizaje por historial).
- `POST /api/quick/expense/last` con `category`: pone la categoría al último movimiento (≤30 min), para el paso opcional del atajo en comercios nuevos.
- E2E F17. 23/23.

## 2026-12-04 · Cobros de gastos compartidos en «Otros ingresos»

- Al marcar como cobrada la parte de alguien, el ingreso se crea con la categoría «Otros ingresos». E2E F11 lo comprueba. 23/23.

## 2026-12-04 · Presupuestos con arrastre de nómina a nómina

- Los presupuestos van por tramos de nómina a nómina (o meses sin nómina). Cada tramo arrastra la suma de (límite − gastado) de los anteriores desde que se creó el presupuesto: disponible = límite + arrastre.
- Nueva columna FinanceBudgets.CreatedAt (migración EF + scripts/add_finance_budget_createdat_postgres.sql, aplicada en Supabase). Los existentes arrastran desde hoy.
- Comprobado a mano: sobran 20 € → 170 disponibles; gasto 200 → −30 → 120 en el siguiente. E2E 23/23.

## 2026-12-09 · Presupuestos: solo tu parte de los gastos compartidos

- El gastado de cada presupuesto (y su arrastre) resta lo que les toca a los demás en los gastos compartidos. E2E F18. 24/24.

## 2026-12-09 · Otros entrenamientos (no de pesas)

- Fitness → Entrenamientos → «Otros entrenamientos»: deporte (nombre libre con sugerencias), categoría, día, duración, intensidad, zona trabajada, distancia, kcal (estimadas por MET netos o del reloj) y notas.
- Sus kcal se suman al objetivo de comidas de ese día (a hidratos) al momento: /api/meals/targets?date=, resumen con activityCalories, targetCalories por día y averageTargetCalories.
- MCP: list_activities; la progresión semanal de Hevy los usa para la fatiga.
- Tabla TrainingActivities (migración EF + scripts/add_training_activities_postgres.sql, aplicada en Supabase).

## 2026-12-11 · Fitness → Hábitos

- Pestaña nueva «Hábitos» en Fitness: hábitos para construir o dejar, con contador por día, racha, nota del día y estadística.
- Semana navegable con anillo de progreso por día, categorías como filtro y panel de filtros (estado y momento del día).
- Tablas `Habits` y `HabitLogs` (migración EF `AddHabits` y `scripts/add_habits_postgres.sql`, aplicado en Supabase).
- Prueba: `replica/tests/habits-e2e.cjs`.

## 2026-12-11 · Alarmas de hábitos y aviso de las 22:45

- Cada hábito puede tener hasta 5 alarmas (detalle → Alarmas, o al editarlo). Avisan por push si ese día toca y aún no está cumplido.
- A las 22:45 llega un resumen con los hábitos de construir que quedan sin cumplir.
- `POST /api/cron/habits` (cabecera `X-Cron-Secret` = `Cron__Secret`), llamado cada minuto por pg_cron + pg_net en Supabase. `ReminderLogs` evita repetir avisos.
- `scripts/add_habit_reminders_postgres.sql` (aplicado).

## 2026-12-11 · Atajo para sumar a un hábito

- POST /api/quick/habit (token cmf_ del atajo): habit + amount opcional («330 ml», negativo resta, sin cantidad suma el paso). GET /api/quick/habit/list da los nombres.
- Nombre sin tildes ni mayúsculas, vale un trozo si solo encaja un hábito.

## 2026-12-11 · Dictado por voz: funciona más de una vez seguida

- En iPhone stop() no siempre lanza onend y la sesión se quedaba abierta: el botón seguía en «Escuchando» y no volvía a dictar hasta cerrar la app.
- Ahora hay una sola sesión viva a la vez; parar fuerza abort() si onend no llega en 1,2 s; si no arranca en 5 s se cierra; al pasar a segundo plano se suelta el micrófono.

## 2026-12-12 · Objetivos semanales, mensuales y anuales

- Nueva vista /objetivos, con acceso desde Hábitos (tarjeta «🎯 Objetivos» con el resumen de la semana).
- Con hábito: se cumple si el hábito se cumple el X % de los días que toca en el periodo; marca No cumplido en cuanto ya no da tiempo.
- Por su cuenta: meta numérica con unidad (− / +) o casilla hecho / no hecho. Opción de repetir cada periodo.
- Tablas Goals y GoalEntries (scripts/add_goals_postgres.sql), aplicadas en Supabase antes de publicar.

## 2026-12-12 · Comidas con calorías y macros puestos a mano

- En «Añadir comida», selector «Que lo calcule Claude» / «Lo pongo yo». A mano: alimentos con cantidad, kcal y macros; si faltan las kcal se calculan con 4/4/9.
- POST /api/meals acepta items: la comida se guarda ya confirmada y no pasa por el análisis de Claude.

## 2026-12-12 · Notificaciones: renovar la suscripción al abrir la app

- La automatización de comidas envía bien (Apple acepta, «enviada a 1 dispositivo») pero el iPhone no la muestra: probable suscripción caducada en el móvil.
- Al abrir la app o volver a primer plano (máx. cada 10 min), si hay permiso, se reenvía la suscripción al servidor y se recrea si el navegador la perdió.

## 2026-12-12 · Recordatorios de Apple

- Atajo del iPhone → POST /api/quick/reminders (token cmf_): bloques «@@» con título, vencimiento (ISO 8601 o formato español), lista, completado, creación y notas; también JSON. Cada envío es la foto completa (lo que falta se borra).
- Se ven en Agenda (botón 🔔 Recordatorios junto a + Nuevo evento, lista del día y marcas en la semana), en el mini calendario de Hoy (punto) y en el plan del día (franja arriba y avisos intercalados por hora). No entran en el algoritmo de planificación.
- Tablas AppleReminders y ReminderSyncs (scripts/add_apple_reminders_postgres.sql), aplicadas en Supabase antes de publicar.
