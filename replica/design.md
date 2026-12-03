# Diseño de Finanzas (replica-design)

No se copia el diseño de la app de referencia: Finanzas usa el sistema de Compás
(`DESIGN.md`, `src/Compas.Server/ClientApp/src/styles/tokens.css`). Los estilos propios
están en `styles/finance.css`, con prefijo `fin-`, y solo usan tokens existentes.

## Roles de color
| rol | token | uso |
| --- | --- | --- |
| positivo | `--color-ok` (#34d399) | ingresos, ahorro, rentabilidad, veredicto «sí» |
| negativo | `--color-ember` (#ff5a5f) | deudas, gastos por encima del presupuesto, veredicto «no» |
| aviso | `#fbbf24` (local `--fin-warn`) | presupuesto ≥ 85 %, veredicto «justo» |
| acento | `--gradient-accent` | cifra del patrimonio neto, barras de progreso |

## Componentes (todos nuevos)
| componente | dónde | estados |
| --- | --- | --- |
| `FinModal` | todos los formularios | abierto, guardando, error de la API |
| `MoneyField` | importes | vacío, válido, coma/punto, negativo (solo saldos) |
| `ProgressBar` | presupuestos | ok, cerca (≥ 85 %), pasado |
| `Sparkline` | patrimonio, ahorro | sube (cian), baja (rojo) |
| `AffordCard` | Resumen y Simular | sin datos, calculando, sí / justo / no |
| selector de categoría | modal de movimiento | sin elegir, elegida |
| fila de movimiento | Movimientos | gasto, ingreso, transferencia, recurrente |
| tarjeta de cuenta | Patrimonio | normal, archivada, saldo negativo |

Móvil primero: pestañas con desplazamiento lateral y degradado que indica que hay más,
botón «＋» compacto, rejillas que pasan a una columna por debajo de 900 px.
