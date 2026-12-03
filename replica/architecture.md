# Arquitectura: Finanzas en Compás

## Stack (el de Compás, no el de la guía por defecto)

| capa | elección | por qué |
| --- | --- | --- |
| web | React 19 + Vite + TypeScript (ClientApp de Compás) | la sección vive dentro de Compás y su PWA |
| estilos | global.css de Compás (tokens en `:root`) | mismo aspecto que el resto de la app |
| API | ASP.NET Core 9 (Compas.Api), un `FinanceController` | el backend que ya existe |
| BD | SQLite en desarrollo, Postgres (Supabase) en producción, EF Core | igual que el resto de tablas |
| auth | la de Compás (cookie de sesión) + filtro por `UserId` en cada consulta (`IUserOwned`) | cada usuario ve solo lo suyo |
| jobs | ninguno: los recurrentes se registran al pedir el resumen (idempotente) | evita un cron más |
| hosting | Vercel (como Compás) — **no se despliega en esta rama** | |

## Esquema

Dinero en **céntimos enteros** (`bigint`), moneda EUR (columna `Currency` en cuentas por si acaso).
Fechas de movimiento como fecha (sin hora). Todas las tablas con `UserId` + filtro de consulta de EF
(y RLS activado sin políticas en Postgres, como el resto de tablas de Compás).

```
FinanceAccounts      Id, UserId, Name, Type (cash|bank|savings|investment|other), Currency, InitialBalanceCents,
                     Color, IsArchived, SortOrder, CreatedAt
FinanceCategories    Id, UserId, Name, Kind (expense|income), Color, Emoji, IsArchived
FinanceTransactions  Id, UserId, AccountId -> FinanceAccounts (cascade), Date, AmountCents (>0), Kind (expense|income|transfer),
                     CategoryId -> FinanceCategories (set null), TransferAccountId -> FinanceAccounts (restrict),
                     Note, RecurringId -> FinanceRecurrings (set null), ImportHash, CreatedAt
                     índices: (UserId, Date), AccountId, CategoryId; único (RecurringId, Date) si RecurringId no es null
FinanceBudgets       Id, UserId, CategoryId -> cascade, MonthlyLimitCents; único (UserId, CategoryId)
FinanceRecurrings    Id, UserId, Name, AmountCents, Kind (expense|income), AccountId -> cascade, CategoryId -> set null,
                     Frequency (weekly|monthly|yearly), AnchorDay, NextDate, IsActive, CreatedAt
FinanceDebts         Id, UserId, Name, OutstandingCents, InterestRatePct, MonthlyPaymentCents, Notes, UpdatedAt
FinanceHoldings      Id, UserId, Name, Kind (stock|fund|etf|crypto|other), Symbol, Quantity, CostBasisCents,
                     UnitPrice (decimal, €), PriceUpdatedAt
```

Migración EF `AddFinance` + script `scripts/add_finance_postgres.sql` (idempotente). **No se aplica a Supabase en esta rama.**

## API (`/api/finance`, requiere sesión)

| método ruta | qué hace | flujo |
| --- | --- | --- |
| GET overview | registra recurrentes vencidos y devuelve patrimonio, desglose, mes actual, presupuestos, próximos recurrentes e histórico de 12 meses | F03 |
| GET/POST/PUT/DELETE accounts | cuentas | F03 |
| GET/POST/PUT/DELETE categories | categorías (se crean unas por defecto la primera vez) | F02 |
| GET transactions?from&to&accountId&categoryId&kind&q | lista filtrada | F02 |
| POST/PUT/DELETE transactions | crear/editar/borrar (valida cuentas y categorías del usuario) | F02 |
| POST transactions/import | lote desde CSV, salta duplicados por hash | F06 |
| GET budgets?month / PUT budgets / DELETE budgets/{id} | presupuestos y su gasto del mes | F04 |
| GET/POST/PUT/DELETE recurrings | recurrentes | F05 |
| GET/POST/PUT/DELETE debts, holdings | deudas e inversiones | F03 |
| POST afford | veredicto «¿me lo puedo permitir?» con los datos reales | F01 |

Los simuladores de préstamo, hipoteca y ahorro son cálculo puro en el cliente (sin datos privados).

## Partes delicadas

- **Recurrentes**: al materializar, un índice único (RecurringId, Date) impide duplicados aunque dos
  peticiones lleguen a la vez; día 31 -> último día del mes (AnchorDay).
- **Transferencias**: un solo movimiento con cuenta origen y destino; no cuenta como gasto ni ingreso.
- **CSV**: separador `;` o `,`, decimales con coma, fechas dd/mm/aaaa o aaaa-mm-dd, importe con signo
  o columnas cargo/abono; hash por cuenta+fecha+importe+concepto para no duplicar.
- **Zona horaria**: fechas de movimiento sin hora (Europe/Madrid implícito), «hoy» del servidor.
- **Histórico de patrimonio**: se reconstruye con los movimientos; inversiones y deudas solo tienen
  el valor actual, así que el histórico es aproximado (se indica en la UI).

## Orden de construcción

1. Rebanada vertical: cuentas + categorías + movimientos + resumen con patrimonio (S01, S02, S03, S04).
2. Must: presupuestos (S06), recurrentes (S07), «¿me lo puedo permitir?» y simuladores (S08).
3. Should: deudas e inversiones (S04/S05), importar CSV (S09), evolución del patrimonio.
4. Could: informe imprimible.
