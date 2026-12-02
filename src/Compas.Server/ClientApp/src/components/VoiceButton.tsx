import { useEffect, useRef, useState } from "react";

/* Web Speech API: en Safari/Chrome existe como webkitSpeechRecognition y no viene en los tipos de TypeScript. */
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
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

/**
 * Botón de dictado por voz (español). Va añadiendo al texto lo que se dicta; mientras hablas muestra
 * el texto provisional. Si el navegador no tiene dictado, no se pinta.
 */
export function VoiceButton({ value, onChange, onError }: { value: string; onChange: (text: string) => void; onError?: (msg: string | null) => void }) {
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const baseRef = useRef("");
  const Ctor = getRecognitionCtor();

  useEffect(() => () => recRef.current?.abort(), []);

  if (!Ctor) return null;

  function start() {
    onError?.(null);
    const rec = new Ctor!();
    rec.lang = "es-ES";
    rec.interimResults = true;
    rec.continuous = true;
    baseRef.current = value.trim();
    rec.onresult = (e) => {
      // Se recompone todo lo dictado en cada evento (más robusto que acumular: Safari a veces repite resultados).
      let spoken = "";
      for (let i = 0; i < e.results.length; i++) spoken += e.results[i][0].transcript;
      spoken = spoken.trim();
      onChange([baseRef.current, spoken].filter(Boolean).join(baseRef.current ? " " : ""));
    };
    rec.onerror = (e) => {
      if (e.error !== "aborted") onError?.(ERRORS[e.error] ?? "No se pudo usar el dictado. Prueba con el micrófono del teclado.");
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
    };
    try {
      rec.start();
      recRef.current = rec;
      setListening(true);
    } catch {
      onError?.("No se pudo iniciar el dictado.");
    }
  }

  function stop() {
    recRef.current?.stop();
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
