# Recon map: app de finanzas personales de referencia (iOS + web de marketing)

Scope: el núcleo — patrimonio neto, cuentas y movimientos, presupuestos, recurrentes, deudas,
inversiones y el simulador «¿me lo puedo permitir?» (más préstamo, hipoteca y ahorro).
For: uso personal del dueño de Compás, como sección «Finanzas» dentro de Compás (no es un producto a vender).
Date: 2026-12-03

> En este documento la app original se llama «la referencia». Su nombre no se usa en el código.

## Sources

| # | source | URL | notes |
| --- | --- | --- | --- |
| 1 | marketing site | https://getmargen.com | NO accesible desde la sesión (proxy 403 / DNS). Solo se vio el título y fragmentos vía buscador |
| 2 | blog: comparativa de apps 2026 | https://getmargen.com/blog/app-finanzas-personales-espana-2026 | fragmentos vía buscador: sin open banking, entrada manual + CSV, simulador con datos reales, precio Premium |
| 3 | blog: tracking de inversiones | https://getmargen.com/blog/tracking-inversiones-gratis-espana | fragmentos: posiciones de inversión, límite en el plan gratis |
| 4 | comparativa de un competidor | https://whisper.money/compare/margen-vs-whisper-money | NO accesible; fragmento: precios, «solo iPhone» (no verificado) |
| 5 | app store listing | — | no encontrada por el buscador |
| 6 | cuenta propia del usuario | — | no disponible: el usuario no dio acceso (y no se pide) |
| 7 | reseñas públicas | — | el buscador no encontró ninguna reseña independiente |

**Limitación importante:** sin capturas ni acceso a la web, las pantallas y el modelo de datos son
inferencias a partir de la lista de funciones pública. Marcado como «suposición» donde aplica.

## Core loop

Antes de comprar algo, saber si te lo puedes permitir mirando tus datos reales (saldo, ingresos,
gastos fijos y deudas), con el patrimonio neto siempre al día.

## Funciones públicas encontradas (evidencia)

- Patrimonio neto en vivo con bancos, inversiones, cripto y deudas (1, 2).
- Simuladores: préstamo, hipoteca y ahorro; «¿me lo puedo permitir?» con datos reales (1, 2).
- Sin conexión bancaria obligatoria: entrada manual e importación CSV (1, 2).
- Plan gratis: movimientos y cuentas (ilimitados según la web; 30/mes según un post — contradicción),
  widget de iPhone, simuladores ilimitados, 1 deuda, 2 presupuestos, 2 recurrentes, 1 activo / 5 posiciones (1, 3).
- Premium (~4,99 €/mes o ~3,33 €/mes anual): activos, deudas, presupuestos y recurrentes ilimitados,
  gestión de vivienda, importación con IA, informe en PDF (1, 2, 4).
- Hecho en España, euros (1).

## Screens (inferidas — suposición salvo que se indique)

| ID | screen | route / how to reach | purpose | key components | states |
| --- | --- | --- | --- | --- | --- |
| S01 | Resumen | inicio de la sección | patrimonio neto y salud del mes | cifra de patrimonio, variación, ingresos/gastos del mes, tasa de ahorro, próximos recurrentes, presupuestos, acceso rápido al simulador | vacío (sin cuentas), lleno, error |
| S02 | Movimientos | pestaña | ver y buscar movimientos | lista por día, filtros (mes, cuenta, categoría, tipo, texto), totales | vacío, lleno, filtro sin resultados |
| S03 | Nuevo / editar movimiento | botón + o tocar uno | registrar gasto, ingreso o transferencia | importe, tipo, cuenta, categoría, fecha, nota | validación, guardando, error |
| S04 | Patrimonio (cuentas, inversiones, deudas) | pestaña | ver de qué se compone el patrimonio | cuentas por tipo con saldo, posiciones de inversión/cripto, deudas con pendiente | vacío, lleno |
| S05 | Cuenta / activo / deuda (editar) | tocar un elemento | crear o editar | nombre, tipo, saldo inicial, color; cantidad y precio; principal, interés, cuota | validación |
| S06 | Presupuestos | pestaña | límites mensuales por categoría | barra de progreso por categoría, restante, exceso | vacío, lleno, superado |
| S07 | Recurrentes | pestaña | gastos/ingresos fijos | lista con próxima fecha, importe, frecuencia, activar/pausar | vacío, lleno |
| S08 | Simular | pestaña | decidir compras y préstamos | «¿me lo puedo permitir?», préstamo, hipoteca, ahorro | sin datos, resultado ok/justo/no |
| S09 | Importar CSV | desde Movimientos | traer movimientos del banco | subir archivo, mapear columnas, vista previa, duplicados | error de formato, importado |
| S10 | Categorías | ajustes de la sección | ordenar gastos | lista con color/emoji, crear/editar | vacío |

## Flows

```
F01 ¿Me lo puedo permitir?
    S01 (acceso rápido) -> S08 introducir precio y forma de pago -> veredicto con el impacto
    happy path clicks: 3
    edge: sin datos todavía, precio mayor que el líquido, financiado a plazos, colchón de emergencia

F02 Registrar un gasto
    S01/S02 -> S03 importe, categoría, cuenta -> guardar -> vuelve a la lista con el saldo actualizado
    happy path clicks: 4
    edge: importe 0 o negativo, fecha futura, cuenta archivada, decimales con coma

F03 Ver mi patrimonio
    S01 -> S04 desglose por tipo
    edge: sin cuentas, deudas mayores que activos (patrimonio negativo)

F04 Crear un presupuesto
    S06 -> elegir categoría y límite -> progreso del mes
    edge: categoría ya con presupuesto, mes sin gastos, gasto superior al límite

F05 Gasto recurrente
    S07 -> crear (importe, frecuencia, próxima fecha) -> se registra solo al llegar la fecha
    edge: fecha pasada (rellenar atrasos sin duplicar), pausar, fin de mes (31 -> 30/28)

F06 Importar CSV del banco
    S02 -> S09 subir -> mapear -> previsualizar -> importar
    edge: separador ; o ,, decimales con coma, fechas dd/mm/aaaa, duplicados, filas vacías

F07 Simular préstamo / hipoteca / ahorro
    S08 -> elegir simulador -> datos -> cuota, intereses totales, tabla/evolución
```

## Components

Tarjeta de cifra (KPI), anillo/barra de progreso, lista agrupada por día, fila de movimiento,
modal de formulario, selector segmentado, chips de filtro, input de importe, selector de categoría
con color, gráfico de línea (patrimonio), barras de presupuesto, estado vacío, aviso de error.
Compás ya tiene casi todos: se reutilizan (card, segmented, modal, chips, record-row, globo).

## Inferred data model (suposición, confianza media)

```
Account      id, name, type (cash|bank|savings|investment|crypto|loan|credit|property|other),
             initial_balance, currency (EUR), color, archived           evidencia: patrimonio con bancos/inversión/cripto
Transaction  id, account_id, date, amount, kind (expense|income|transfer), category_id,
             note, transfer_account_id, recurring_id, import_hash       evidencia: movimientos manuales y CSV
Category     id, name, kind (expense|income), color, emoji              suposición
Budget       id, category_id, monthly_limit                              evidencia: «presupuestos» en límites del plan
Recurring    id, name, amount, kind, account_id, category_id,
             frequency (weekly|monthly|yearly), next_date, active        evidencia: «recurrentes»
Debt         id, name, outstanding, interest_rate, monthly_payment,
             (opcional) account                                          evidencia: «deudas» en patrimonio
Holding      id, name, kind (stock|fund|etf|crypto|other), quantity,
             cost_basis, current_price, price_date                       evidencia: posiciones de inversión
```

## What cannot be cloned (skip)

- Widget de iPhone nativo: Compás es una PWA; no hay widgets de pantalla de inicio.
- Precios de mercado en tiempo real de inversiones/cripto: requiere un proveedor de datos con clave;
  el precio se pone a mano (pendiente de decidir proveedor).
- Importación con IA y gestión de vivienda: funciones Premium sin descripción pública suficiente.
- Planes, pago y límites: es para uso personal dentro de Compás, sin paywall.

## Size

10 pantallas, 7 flujos, 7 entidades. Partes difíciles: (1) recurrentes que se registran solos sin
duplicar, (2) importación CSV robusta con formatos españoles, (3) veredicto «¿me lo puedo permitir?»
creíble a partir de datos reales. Tamaño: M (aquí, en una noche, la base completa y lo demás pendiente).
