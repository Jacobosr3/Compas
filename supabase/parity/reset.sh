#!/bin/bash
# Vacía las dos bases de datos de prueba (la de la API .NET y la de la API nueva).
for d in compas_net compas_deno; do
  psql -q -h /tmp -p 5433 -U postgres -d $d -c "do \$\$ declare t text; begin
    select string_agg(format('%I', tablename), ', ') into t from pg_tables where schemaname = 'public';
    execute 'truncate ' || t || ' restart identity cascade'; end \$\$;"
done
# Token del atajo de movimientos (cmf_prueba123) para el usuario 1, que crean las pruebas.
for d in compas_net compas_deno; do
  psql -q -h /tmp -p 5433 -U postgres -d $d -c "insert into \"ApiTokens\" (\"UserId\", \"Name\", \"TokenHash\", \"Prefix\", \"CreatedAt\") values (1, 'Atajo', '5995690317815362CD2746D3F41B7ED20B0EF3F8ADF555CE2E5F78E549299FC9', 'cmf_prueba', now())"
done
# Token del atajo de comida (cmq_prueba123).
for d in compas_net compas_deno; do
  psql -q -h /tmp -p 5433 -U postgres -d $d -c "insert into \"ApiTokens\" (\"UserId\", \"Name\", \"TokenHash\", \"Prefix\", \"CreatedAt\") values (1, 'Comida', '53A7F33D54B831E42F5978E73D638FA21E744099911B74D9597CB57EBCBDA3CC', 'cmq_prue', now())"
done
# Token del conector MCP (cmp_prueba123).
for d in compas_net compas_deno; do
  psql -q -h /tmp -p 5433 -U postgres -d $d -c "insert into \"ApiTokens\" (\"UserId\", \"Name\", \"TokenHash\", \"Prefix\", \"CreatedAt\") values (1, 'Claude', '26B386FAE1ECEE615C439CC4029521E23B803AB3E2252ACDE232F90D1D2CD88E', 'cmp_prue', now())"
done
