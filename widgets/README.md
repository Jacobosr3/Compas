# Widgets de Compás para iPhone (Scriptable)

1. Despliega la Edge Function `compas-api` y la web con estos cambios.
2. En Compás → Perfil → Widgets del iPhone, crea el token (`cmw_…`, solo lectura).
3. Instala Scriptable, crea un script por cada `.js` de esta carpeta y pega su contenido.
4. Ejecútalo una vez dentro de la app y pega el token (se guarda en el Llavero).
5. En la pantalla de inicio, añade un widget de Scriptable y elige el script
   (pequeño para las kcal y los macros; grande para finanzas, o mediano con saldos y el último movimiento; mediano para el plan del día).

iOS decide cuándo refrescar los widgets: los scripts piden hacerlo cada 30 minutos como pronto.

Al tocarlos se abre Compás como app instalada (`webapp://`). Si en tu iPhone no funciona, pon `safari` en el parámetro del widget.
