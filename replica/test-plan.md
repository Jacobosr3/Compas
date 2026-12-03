# Plan de pruebas de Finanzas (replica-test)

Prueba automática: `replica/tests/finance-e2e.cjs` (Playwright, móvil 390×844).
Necesita la API local (`src/Compas.Api`, SQLite de desarrollo, puerto 5080) y Vite (5173).
Crea un usuario nuevo en cada ejecución.

```
cd src/Compas.Api && ASPNETCORE_ENVIRONMENT=Development dotnet run --urls http://127.0.0.1:5080
cd src/Compas.Server/ClientApp && npx vite --port 5173
node replica/tests/finance-e2e.cjs            # opcional: carpeta para capturas
```

| flujo | camino feliz | bordes probados |
| --- | --- | --- |
| F00 primer uso | estado vacío con 3 pasos | — |
| F01 cuentas | crear con saldo «2.500,00» | segunda cuenta tipo ahorro |
| F02 movimientos | gasto con categoría | transferencia, editar importe, borrar con confirmación, importe vacío |
| F03 ¿me lo puedo permitir? | al contado | a plazos (cuota) |
| F04 presupuestos | crear límite | — |
| F05 recurrentes | fecha pasada → se registra solo | — |
| F06 simuladores | préstamo 18.000 € 7 % 60 meses = 356,42 € | hipoteca, ahorro |
| F07 importar CSV | 3 filas con `;` y coma decimal | reimportar → 0 importados, 3 saltados |
| F08 búsqueda | «cafe» encuentra «Café» | busca en todo el historial |
| F09 categorías | crear con icono | — |

Pruebas de API hechas a mano con curl (ver build-log.md): aislamiento entre usuarios,
validaciones (misma cuenta en transferencia, categoría de otro tipo), borrar cuenta destino
de transferencias (400), recurrente con día 31 en meses cortos, deduplicación de CSV.

Funciones puras (`utils/money.ts`): `parseAmount` con 15 formatos, fechas de CSV, CSV con
comillas, cuota francesa, cuadro de amortización que cierra en 0, ahorro e interés.
