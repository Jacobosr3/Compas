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
        ["accs", "Lista de cuentas (GET)", url + "/accounts"],
        ["opts", "Opciones según el tipo y la cuenta (GET)", url + "/options?kind="],
        ["auth", "Cabecera Authorization", auth],
      ]
    : [];

  return (
    <>
      <h3>Atajo de movimientos (iPhone)</h3>
      <p className="connector-help">
        Apunta gastos, ingresos, transferencias o aportaciones a inversiones desde Atajos sin abrir Compás, o cada pago con Apple Pay de
        forma automática. El token solo sirve para apuntar movimientos y leer los nombres de tus categorías, cuentas e inversiones.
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
          {busy ? "Creando…" : "Crear token del atajo de movimientos"}
        </button>
      </div>
      {error && <p className="connector-error">{error}</p>}

      <details className="shortcut-howto">
        <summary>Cómo montar el atajo</summary>
        <p className="connector-help">
          <b>A · Atajo manual</b> (pantalla de inicio, widget, botón de acción o «Oye Siri, movimiento»). En la app Atajos, nuevo atajo con:
        </p>
        <ol className="connector-help">
          <li>
            <b>Lista</b> con <i>Gasto</i>, <i>Ingreso</i>, <i>Transferencia</i> e <i>Inversión</i>, y <b>Elegir de la lista</b> («¿Qué
            apuntas?»).
          </li>
          <li>
            <b>Solicitar entrada</b> → tipo <i>Número</i> con decimales, «¿Cuánto?».
          </li>
          <li>
            <b>Obtener contenido de URL</b> → la <i>lista de cuentas</i>; GET; cabecera <code>Authorization</code>. <b>Dividir texto</b> por
            nuevas líneas y <b>Elegir de la lista</b> («¿Qué cuenta?»; la última usada sale primera).
          </li>
          <li>
            <b>Obtener contenido de URL</b> → las <i>opciones</i>: la dirección acaba en <code>kind=</code>, detrás el tipo elegido, luego{" "}
            <code>&amp;account=</code> y la cuenta elegida; GET; la misma cabecera. Devuelve las categorías, o los destinos en
            transferencias e inversiones. <b>Dividir texto</b> y <b>Elegir de la lista</b> («¿Categoría o destino?»).
          </li>
          <li>
            <b>Obtener contenido de URL</b> → la <i>dirección para apuntar</i>; POST; la misma cabecera; cuerpo <i>JSON</i> con{" "}
            <code>kind</code> = el tipo, <code>amount</code> = el número, <code>account</code> = la cuenta y <code>target</code> = la opción
            elegida (opcional: <code>note</code>).
          </li>
          <li>
            <b>Mostrar notificación</b> con el contenido de la URL: «Apuntado: 12,50 € en Supermercado · Banco», «Transferencia: 100,00 € de
            Banco a Hucha»…
          </li>
        </ol>
        <p className="connector-help">
          <b>B · Automático al pagar con Apple Pay.</b> Atajos → Automatización → Nueva → <i>Transacción</i> (Cartera), elige tus tarjetas y
          marca <i>Ejecutar inmediatamente</i>. Acción: <b>Obtener contenido de URL</b> (POST, misma cabecera) con <code>amount</code> ={" "}
          <i>Importe</i>, <code>merchant</code> = <i>Comercio</i> y <code>card</code> = <i>Tarjeta o pase</i>. No se abre ninguna app: el
          pago se apunta en segundo plano y ves la notificación. La cuenta es la que tenga en su nombre una palabra de la tarjeta («BBVA Aqua»
          → Bbva). La categoría sale de gastos anteriores en ese comercio (también en otro local de la misma cadena) o, la primera vez, de su
          nombre (Mercadona → Supermercado, Repsol → Transporte, Netflix → Suscripciones…).
        </p>
        <p className="connector-help">
          <b>Opcional, para comercios nuevos:</b> después, <b>Si</b> el contenido de la URL <i>contiene</i> «sin categoría»: <b>Obtener
          contenido de URL</b> de <code>…/api/quick/expense/categories</code>, <b>Elegir de la lista</b> y <b>Obtener contenido de URL</b> (POST)
          a <code>…/api/quick/expense/last</code> con <code>category</code> = <i>Ítem seleccionado</i>. Solo te pregunta la primera vez en cada
          comercio.
        </p>
        <p className="connector-help">
          En gastos e ingresos la cuenta es la del último movimiento de ese tipo salvo que envíes <code>account</code> con su nombre. Si el token se filtra, revócalo abajo.
        </p>
      </details>
    </>
  );
}
