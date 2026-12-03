-- Aportaciones periódicas a inversiones: equivalente en Postgres/Supabase de la migración EF "AddFinanceInvestmentRecurring".
-- Es idempotente: se puede volver a ejecutar.

-- Recurrente de tipo "investment": inversión a la que aporta (si se borra la inversión, se borra su aportación periódica).
alter table "FinanceRecurrings" add column if not exists "HoldingId" integer null;
-- Movimiento de aportación: transferencia sin cuenta de destino que compró HoldingUnits participaciones.
alter table "FinanceTransactions" add column if not exists "HoldingId" integer null;
alter table "FinanceTransactions" add column if not exists "HoldingUnits" numeric(28,10) null;

create index if not exists "IX_FinanceRecurrings_HoldingId" on "FinanceRecurrings" ("HoldingId");
create index if not exists "IX_FinanceTransactions_HoldingId" on "FinanceTransactions" ("HoldingId");

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'FK_FinanceRecurrings_FinanceHoldings_HoldingId') then
    alter table "FinanceRecurrings" add constraint "FK_FinanceRecurrings_FinanceHoldings_HoldingId"
      foreign key ("HoldingId") references "FinanceHoldings" ("Id") on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'FK_FinanceTransactions_FinanceHoldings_HoldingId') then
    alter table "FinanceTransactions" add constraint "FK_FinanceTransactions_FinanceHoldings_HoldingId"
      foreign key ("HoldingId") references "FinanceHoldings" ("Id") on delete set null;
  end if;
end $$;
