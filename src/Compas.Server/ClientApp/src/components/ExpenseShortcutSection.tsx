import { useState } from "react";
import { tokensApi } from "../api";
import type { CreatedApiTokenDto } from "../api/types";
import { errorText } from "../utils/errors";

/**
 * Atajo de gastos para iPhone: crea el token (cmf_) y explica cómo montar el atajo en la app Atajos, tanto el manual
 * (pide importe y categoría) como la automatización de Cartera que apunta solo cada pago con Apple Pay.
 */
export function ExpenseShortcutSection({ onCreated }: { onCreated: () => void }) {
  const [created, setCreated] = useState<CreatedApiTokenDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      setCreated(await tokensApi.createExpense("Atajo de gastos"));
      setCopied(null);
      onCreated();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function copy(label: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setError("No se pudo copiar; selecciona el texto y cópialo a mano.");
    }
  }

  const url = created?.quickExpenseUrl ?? "";
  const auth = created ? `Bearer ${created.value}` : "";
  const fields: [string, string, string][] = created
    ? [
        ["url", "Dirección para apuntar (POST)", url],
        ["cats", "Lista de categorías (GET)", url + "/categories"],
        ["auth", "Cabecera Authorization", auth],
      ]
    : [];

  return (
    <>
      <h3>Atajo de gastos (iPhone)</h3>
      <p className="connector-help">
        Apunta un gasto desde Atajos sin abrir Compás: a mano (te pide importe y categoría) o solo, cada vez que pagas con Apple Pay. El token
        solo sirve para apuntar gastos y leer los nombres de tus categorías.
      </p>

      {created && (
        <div className="connector-new">
          <strong>Datos para el atajo (el token solo se muestra ahora)</strong>
          {fields.map(([id, label, value]) => (
            <div key={id} className="shortcut-field">
              <label className="connector-help" htmlFor={`exp-${id}`}>
                {label}
              </label>
              <div className="actions-inline">
                <input id={`exp-${id}`} readOnly value={value} onFocus={(e) => e.currentTarget.select()} />
                <button className="btn-primary" onClick={() => copy(id, value)}>
                  {copied === id ? "Copiado" : "Copiar"}
                </button>
              </div>
            </div>
          ))}
          <button className="btn-ghost" onClick={() => setCreated(null)}>
            Ocultar
          </button>
        </div>
      )}

      <div className="connector-create">
        <button className="btn-secondary" disabled={busy} onClick={create}>
          {busy ? "Creando…" : "Crear token del atajo de gastos"}
        </button>
      </div>
      {error && <p className="connector-error">{error}</p>}

      <details className="shortcut-howto">
        <summary>Cómo montar el atajo</summary>
        <p className="connector-help">
          <b>A · Atajo manual</b> (desde la pantalla de inicio, el widget o «Oye Siri, gasto»). En la app Atajos, nuevo atajo con:
        </p>
        <ol className="connector-help">
          <li>
            <b>Solicitar entrada</b> → tipo <i>Número</i>, pregunta «¿Cuánto?».
          </li>
          <li>
            <b>Obtener contenido de URL</b> → la <i>lista de categorías</i>; método GET; cabecera <code>Authorization</code> con el valor
            copiado.
          </li>
          <li>
            <b>Dividir texto</b> (el resultado) por <i>saltos de línea</i> y <b>Elegir de la lista</b>.
          </li>
          <li>
            <b>Obtener contenido de URL</b> → la <i>dirección para apuntar</i>; método POST; la misma cabecera; cuerpo <i>JSON</i> con{" "}
            <code>amount</code> = Entrada proporcionada y <code>category</code> = Elemento elegido (opcional: <code>note</code>,{" "}
            <code>account</code>).
          </li>
          <li>
            <b>Mostrar notificación</b> con el contenido de la URL: verás «Apuntado: 12,50 € en Supermercado · Banco».
          </li>
        </ol>
        <p className="connector-help">
          <b>B · Automático al pagar con Apple Pay.</b> Atajos → Automatización → Nueva → <i>Transacción</i> (Cartera), elige tus tarjetas y
          marca <i>Ejecutar inmediatamente</i>. Acción: <b>Obtener contenido de URL</b> (POST, misma cabecera) con <code>amount</code> ={" "}
          <i>Importe</i> y <code>merchant</code> = <i>Comercio</i>. No se abre ninguna app: el pago se apunta en segundo plano y ves la
          notificación. La categoría sale del último gasto en ese comercio o, la primera vez, de su nombre (Mercadona → Supermercado, Repsol →
          Transporte, Netflix → Suscripciones…); si no se reconoce, queda sin categoría y la eliges una vez en Movimientos.
        </p>
        <p className="connector-help">
          La cuenta es la del último gasto salvo que envíes <code>account</code> con su nombre. Si el token se filtra, revócalo abajo.
        </p>
      </details>
    </>
  );
}
