# Marca (replica-brand)

- Nombre: **Finanzas**, una sección más de Compás, con su icono de cartera en la barra.
- Paleta y tipografía: las de Compás; nada del original.
- Textos: escritos de cero, en español, tuteando como el resto de la app.
- Barrido: `python3 ~/.claude/skills/replica-brand/sweep.py --avoid "Margen,getmargen" --domains getmargen.com src`
  → limpio. Se cambió una frase del veredicto («poco margen») para no usar esa palabra.
- La carpeta `replica/` sí nombra la app de referencia (es documentación de trabajo, no se publica en la app).

Launch y deploy: no aplican (no es un producto a la venta). El despliegue es el de Compás:
ver «Pendiente» en `build-log.md`.
