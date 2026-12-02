-- Macros fijados a mano en el perfil: equivalente en Postgres/Supabase de la migración EF "AddManualMacroTargets".
-- Es idempotente: se puede volver a ejecutar. Null = objetivo automático.

alter table "UserProfiles" add column if not exists "ProteinTargetG" double precision null;
alter table "UserProfiles" add column if not exists "CarbsTargetG" double precision null;
alter table "UserProfiles" add column if not exists "FatTargetG" double precision null;
