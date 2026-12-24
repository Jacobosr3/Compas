import { useState } from "react";
import { tokensApi } from "../api";
import { errorText } from "../utils/errors";

/** Token de solo lectura (cmw_) para los widgets de Scriptable de la carpeta widgets/ del repositorio. */
export function WidgetSection({ onCreated }: { onCreated: () => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      setToken((await tokensApi.createWidget("Widgets iPhone")).value);
      onCreated();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h3>Widgets del iPhone</h3>
      <p className="connector-help">
        Token de solo lectura para los widgets de Scriptable (kcal de hoy, saldos y últimos movimientos). Pégalo al ejecutar
        cada script por primera vez.
      </p>
      {error && <p className="connector-help">{error}</p>}
      {token && (
        <div className="connector-new">
          <strong>Token (solo se muestra ahora)</strong>
          <input readOnly value={token} onFocus={(e) => e.currentTarget.select()} aria-label="Token de los widgets" />
        </div>
      )}
      <button className="btn-secondary" disabled={busy} onClick={create}>
        {busy ? "Creando…" : "Crear token de widgets"}
      </button>
    </>
  );
}
