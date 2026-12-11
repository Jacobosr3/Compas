import { useEffect, useRef, useState } from "react";

/* Web Speech API: en Safari/Chrome existe como webkitSpeechRecognition y no viene en los tipos de TypeScript. */
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function getRecognitionCtor(): (new () => Recognition) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERRORS: Record<string, string> = {
  "not-allowed": "No hay permiso para usar el micrófono. Actívalo en los ajustes del navegador.",
  "service-not-allowed": "El dictado no está disponible aquí. Usa el micrófono del teclado.",
  "no-speech": "No se ha oído nada. Vuelve a intentarlo.",
  "audio-capture": "No se encuentra el micrófono.",
  network: "El dictado necesita conexión a internet.",
};

/*
 * En iPhone (Safari y la app de la pantalla de inicio) el reconocimiento se queda "enganchado" si una sesión
 * no se cierra del todo: stop() a veces no llega a lanzar onend y la siguiente sesión no arranca hasta que se
 * cierra la app. Por eso hay una sola sesión viva a la vez para toda la app, cada cierre acaba en abort()
 * (que sí suelta el micrófono) y, si algo no responde a tiempo, se fuerza el cierre y se deja listo para otra vez.
 */
let active: { rec: Recognition; release: () => void } | null = null;

function killActive() {
  if (!active) return;
  const { rec, release } = active;
  active = null;
  try {
    rec.abort();
  } catch {
    /* ya estaba cerrada */
  }
  release();
}

if (typeof document !== "undefined") {
  // Si la app pasa a segundo plano con el micro abierto, iOS no lo vuelve a dar al volver: se suelta antes.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") killActive();
  });
  window.addEventListener("pagehide", killActive);
}

/**
 * Botón de dictado por voz (español). Va añadiendo al texto lo que se dicta; mientras hablas muestra
 * el texto provisional. Si el navegador no tiene dictado, no se pinta.
 */
export function VoiceButton({ value, onChange, onError }: { value: string; onChange: (text: string) => void; onError?: (msg: string | null) => void }) {
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const baseRef = useRef("");
  const timers = useRef<number[]>([]);
  const Ctor = getRecognitionCtor();

  function clearTimers() {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  }

  useEffect(
    () => () => {
      clearTimers();
      if (active && active.rec === recRef.current) killActive();
    },
    [],
  );

  if (!Ctor) return null;

  function start() {
    onError?.(null);
    clearTimers();
    killActive(); // cualquier sesión anterior (de este u otro botón) se cierra del todo antes de abrir otra

    const rec = new Ctor!();
    rec.lang = "es-ES";
    rec.interimResults = true;
    rec.continuous = true;
    baseRef.current = value.trim();
    let started = false;
    let finished = false;

    const release = () => {
      if (finished) return;
      finished = true;
      clearTimers();
      rec.onstart = rec.onresult = rec.onerror = rec.onend = null;
      if (recRef.current === rec) recRef.current = null;
      setListening(false);
    };

    rec.onstart = () => {
      started = true;
    };
    rec.onresult = (e) => {
      started = true;
      // Se recompone todo lo dictado en cada evento (más robusto que acumular: Safari a veces repite resultados).
      let spoken = "";
      for (let i = 0; i < e.results.length; i++) spoken += e.results[i][0].transcript;
      spoken = spoken.trim();
      onChange([baseRef.current, spoken].filter(Boolean).join(baseRef.current ? " " : ""));
    };
    rec.onerror = (e) => {
      if (e.error !== "aborted") onError?.(ERRORS[e.error] ?? "No se pudo usar el dictado. Prueba con el micrófono del teclado.");
      if (active?.rec === rec) killActive();
      else release();
    };
    rec.onend = () => {
      if (active?.rec === rec) active = null;
      release();
    };

    active = { rec, release };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      killActive();
      onError?.("No se pudo iniciar el dictado. Vuelve a tocar «Dictar».");
      return;
    }
    // Si en unos segundos no ha arrancado, se cierra para que el siguiente toque empiece limpio.
    timers.current.push(
      window.setTimeout(() => {
        if (!started && active?.rec === rec) {
          killActive();
          onError?.("El dictado no ha arrancado. Vuelve a tocar «Dictar».");
        }
      }, 5000),
    );
  }

  function stop() {
    const rec = recRef.current;
    if (!rec) {
      setListening(false);
      return;
    }
    try {
      rec.stop(); // deja que llegue el último trozo dictado
    } catch {
      /* nada */
    }
    // Si onend no llega (pasa en iPhone), se fuerza el cierre.
    timers.current.push(
      window.setTimeout(() => {
        if (active?.rec === rec) killActive();
      }, 1200),
    );
  }

  return (
    <button
      type="button"
      className={"voice-btn" + (listening ? " listening" : "")}
      onClick={listening ? stop : start}
      aria-pressed={listening}
      aria-label={listening ? "Parar dictado" : "Dictar con la voz"}
      title={listening ? "Parar dictado" : "Dictar con la voz"}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0" />
        <path d="M12 18v3" />
      </svg>
      <span>{listening ? "Escuchando… toca para parar" : "Dictar"}</span>
    </button>
  );
}
