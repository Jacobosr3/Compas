-- Arrastre de presupuestos: equivalente en Postgres/Supabase de la migración EF "AddFinanceBudgetCreatedAt".
-- Es idempotente: se puede volver a ejecutar. Los presupuestos que ya existían empiezan a arrastrar desde hoy.
alter table "FinanceBudgets" add column if not exists "CreatedAt" timestamp without time zone not null default (current_date);
