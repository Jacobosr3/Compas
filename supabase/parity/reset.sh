#!/bin/bash
# Vacía las dos bases de datos de prueba (la de la API .NET y la de la API nueva).
for d in compas_net compas_deno; do
  psql -q -h /tmp -p 5433 -U postgres -d $d -c "do \$\$ declare t text; begin
    select string_agg(format('%I', tablename), ', ') into t from pg_tables where schemaname = 'public';
    execute 'truncate ' || t || ' restart identity cascade'; end \$\$;"
done
