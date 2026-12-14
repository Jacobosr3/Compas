import { useRef, useState } from "react";
import { Topbar } from "../components/Topbar";
import { ConnectionBanner } from "../components/ConnectionBanner";
import { ConfirmModal } from "../components/ConfirmModal";
import { VoiceButton } from "../components/VoiceButton";
import { useApiData } from "../hooks/useApiData";
import { mealsApi, profileApi } from "../api";
import { MacroTargetsCard } from "./TrainingPage";
import { GearButton, SettingsModal } from "../components/SettingsModal";
import { FitnessTabs } from "../components/FitnessTabs";
import type { MealDto, MealItemDto, MealType, NutritionSummaryDto, NutritionTargetsDto } from "../api/types";
import { toDateInputValue } from "../utils/format";
import { errorText } from "../utils/errors";

const MEAL_TYPES: { value: MealType; label: string }[] = [
  { value: "breakfast", label: "Desayuno" },
  { value: "lunch", label: "Comida" },
  { value: "snack", label: "Merienda / snack" },
  { value: "dinner", label: "Cena" },
  { value: "other", label: "Otra" },
];
const TYPE_LABEL = Object.fromEntries(MEAL_TYPES.map((t) => [t.value, t.label])) as Record<string, string>;
const STATUS_LABEL = { Pending: "Esperando a Claude", Proposed: "Por revisar", Confirmed: "Confirmada" } as const;

const MAX_SIDE = 1280;

function fmtDay(date: string): string {
  return new Date(date + "T00:00:00").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
}

const n = (v: number | null | undefined) => (v == null ? "" : String(Math.round(v * 10) / 10));

/** Reduce la foto en el navegador (lado máximo 1280 px, JPEG) para que pese poco al subirla y al analizarla. */
async function shrinkImage(file: File): Promise<{ base64: string; contentType: string; preview: string }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("No se pudo leer la imagen. Usa una foto JPEG, PNG o WebP.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("El navegador no puede procesar la imagen.");
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
  return { base64: dataUrl.slice(dataUrl.indexOf(",") + 1), contentType: "image/jpeg", preview: dataUrl };
}

function shiftDay(date: string, delta: number): string {
  const d = new Date(date + "T00:00:00");
  d.setDate(d.getDate() + delta);
  return toDateInputValue(d);
}

export function MealsPage() {
  const today = toDateInputValue(new Date());
  const [day, setDay] = useState(today);
  const meals = useApiData(() => mealsApi.list(day, day), [day]);
  const summary = useApiData(() => mealsApi.summary(), []);
  // Objetivo del día que se está viendo: incluye las kcal de sus otros entrenamientos (cardio, deportes…).
  const dayTargets = useApiData(() => mealsApi.dayTargets(day), [day]);
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  function reload() {
    meals.reload();
    summary.reload();
    dayTargets.reload();
  }

  const dayMeals = (meals.data ?? []).filter((m) => m.date === day);

  return (
    <main className="main">
      <Topbar
        title="Fitness"
        subtitle="Foto, estimación de Claude y tu confirmación"
        status={meals.status}
        onRefresh={reload}
        leading={
          <GearButton onClick={() => setShowSettings(true)} />
        }
      />
      <FitnessTabs />
      {showSettings && (
        <MealSettingsModal
          onClose={() => {
            setShowSettings(false);
            summary.reload();
            dayTargets.reload();
          }}
        />
      )}

      {meals.status === "error" && <ConnectionBanner message={meals.error || ""} />}
      {error && <p className="connector-error">{error}</p>}

      <UploadCard key={day} defaultDate={day} maxDate={today} onCreated={reload} onError={setError} />

      <DayHero
        day={day}
        today={today}
        meals={dayMeals}
        loading={meals.status === "loading"}
        targets={dayTargets.data ?? summary.data?.targets ?? null}
        onChange={setDay}
      />

      <div className="meal-list">
        {meals.status === "loading" && dayMeals.length === 0 && (
          <div className="empty-state">
            <p>Cargando comidas…</p>
          </div>
        )}
        {meals.status === "ok" && dayMeals.length === 0 && (
          <div className="empty-state">
            <p>{day === today ? "Hoy todavía no has registrado comidas." : "No hay comidas registradas este día."}</p>
          </div>
        )}
        {dayMeals.map((m) => (
          <MealCard key={m.id} meal={m} onChanged={reload} onError={setError} />
        ))}
      </div>

      <SummaryCard summary={summary.data} status={summary.status} />
    </main>
  );
}

const sum = (meals: MealDto[], pick: (m: MealDto) => number | null | undefined) => meals.reduce((acc, m) => acc + (pick(m) ?? 0), 0);

/** Globo del día: calorías confirmadas frente al objetivo, macros y flechas para cambiar de día. */
function DayHero({
  day,
  today,
  meals,
  loading,
  targets,
  onChange,
}: {
  day: string;
  today: string;
  meals: MealDto[];
  loading: boolean;
  targets: NutritionTargetsDto | null;
  onChange: (day: string) => void;
}) {
  const targetCalories = targets?.targetCalories ?? null;
  const confirmed = meals.filter((m) => m.status === "Confirmed");
  const proposed = meals.filter((m) => m.status === "Proposed");
  const pending = meals.filter((m) => m.status === "Pending").length;
  const kcal = Math.round(sum(confirmed, (m) => m.totalCalories));
  const proposedKcal = Math.round(sum(proposed, (m) => m.totalCalories));
  const p = sum(confirmed, (m) => m.proteinG);
  const h = sum(confirmed, (m) => m.carbsG);
  const g = sum(confirmed, (m) => m.fatG);
  const macroKcal = p * 4 + h * 4 + g * 9;
  const pct = targetCalories ? Math.min(1, kcal / targetCalories) : 0;
  const isToday = day === today;
  const label = fmtDay(day);

  const macros = [
    { key: "p", name: "Proteínas", grams: p, kcal: p * 4, target: targets?.proteinTargetG ?? null },
    { key: "h", name: "Hidratos", grams: h, kcal: h * 4, target: targets?.carbsTargetG ?? null },
    { key: "g", name: "Grasas", grams: g, kcal: g * 9, target: targets?.fatTargetG ?? null },
  ];

  return (
    <section className="card meal-hero" aria-live="polite">
      <div className="meal-hero-nav">
        <button className="meal-hero-arrow" onClick={() => onChange(shiftDay(day, -1))} aria-label="Día anterior">
          ‹
        </button>
        <div className="meal-hero-date">
          <strong>{isToday ? "Hoy" : label.charAt(0).toUpperCase() + label.slice(1)}</strong>
          <small>{isToday ? label : day === shiftDay(today, -1) ? "Ayer" : ""}</small>
        </div>
        <button className="meal-hero-arrow" onClick={() => onChange(shiftDay(day, 1))} disabled={isToday} aria-label="Día siguiente">
          ›
        </button>
      </div>

      <div className="meal-hero-body">
        <div className="meal-globe" style={{ ["--pct" as string]: `${pct * 360}deg` }}>
          <div className="meal-globe-inner">
            <b>{loading ? "…" : kcal}</b>
            <small>kcal</small>
            {targetCalories != null && <span>de {Math.round(targetCalories)}</span>}
          </div>
        </div>

        <div className="meal-macros">
          {macros.map((mc) => {
            const grams = Math.round(mc.grams);
            const target = mc.target != null && mc.target > 0 ? Math.round(mc.target) : null;
            // Con objetivo: la barra se llena hacia los gramos objetivo. Sin él (perfil incompleto): reparto de las kcal.
            const fill = target != null ? Math.min(1, grams / target) : macroKcal > 0 ? mc.kcal / macroKcal : 0;
            const left = target != null ? target - grams : 0;
            return (
              <div key={mc.key} className={"meal-macro " + mc.key + (target != null && grams > target * 1.1 ? " over" : "")}>
                <div className="meal-macro-head">
                  <span>{mc.name}</span>
                  <b>
                    {grams} g{target != null && <em> de {target} g</em>}
                  </b>
                </div>
                <div className="meal-macro-bar">
                  <i style={{ width: `${fill * 100}%` }} />
                </div>
                <small>
                  {target == null
                    ? macroKcal > 0
                      ? `${Math.round((mc.kcal / macroKcal) * 100)}% de las kcal`
                      : "—"
                    : left > 0
                      ? `Faltan ${left} g`
                      : left === 0
                        ? "Objetivo cumplido"
                        : `${-left} g por encima`}
                </small>
              </div>
            );
          })}
        </div>
      </div>

      {targets?.activityCalories ? (
        <p className="meal-hero-activity">
          {(targets.activities ?? []).every((a) => a.endsWith(" pasos")) ? "👣" : "🏃"} {(targets.activities ?? []).join(", ")}: <b>+{Math.round(targets.activityCalories)} kcal</b> sumadas al objetivo de este día
        </p>
      ) : null}
      <p className="meal-hero-foot">
        {meals.length === 0
          ? "Sin comidas este día"
          : `${meals.length} ${meals.length === 1 ? "comida" : "comidas"} · ${confirmed.length} confirmadas`}
        {proposed.length > 0 && ` · ${proposedKcal} kcal por revisar`}
        {pending > 0 && ` · ${pending} esperando a Claude`}
        {!isToday && (
          <button className="btn-ghost meal-hero-today" onClick={() => onChange(today)}>
            Ir a hoy
          </button>
        )}
      </p>
    </section>
  );
}

function UploadCard({
  defaultDate,
  maxDate,
  onCreated,
  onError,
}: {
  defaultDate: string;
  maxDate: string;
  onCreated: () => void;
  onError: (msg: string | null) => void;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<{ base64: string; contentType: string; preview: string } | null>(null);
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState("");
  const [mealType, setMealType] = useState<MealType | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const [items, setItems] = useState<EditItem[]>([emptyItem()]);

  function setItem(i: number, patch: Partial<EditItem>) {
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  }

  const manualItems: MealItemDto[] = items
    .filter((it) => it.name.trim() || num(it.calories) != null || num(it.proteinG) != null || num(it.carbsG) != null || num(it.fatG) != null)
    .map((it) => ({
      name: it.name.trim() || note.trim().slice(0, 120) || "Comida",
      quantity: it.quantity.trim() || null,
      calories: num(it.calories) ?? macroKcal(it) ?? 0,
      proteinG: num(it.proteinG),
      carbsG: num(it.carbsG),
      fatG: num(it.fatG),
    }));
  const manualTotal = manualItems.reduce(
    (t, it) => ({ kcal: t.kcal + it.calories, p: t.p + (it.proteinG ?? 0), c: t.c + (it.carbsG ?? 0), f: t.f + (it.fatG ?? 0) }),
    { kcal: 0, p: 0, c: 0, f: 0 },
  );

  async function pick(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = ""; // permite volver a elegir la misma foto
    onError(null);
    if (!file) return;
    try {
      setPhoto(await shrinkImage(file));
    } catch (err) {
      setPhoto(null);
      onError(errorText(err));
    }
  }

  async function submit() {
    onError(null);
    setBusy(true);
    try {
      await mealsApi.create({
        date,
        time: time || null,
        mealType: mealType || null,
        note: note.trim() || null,
        photoBase64: photo?.base64 ?? null,
        photoContentType: photo?.contentType ?? null,
        items: manual ? manualItems : null,
      });
      setPhoto(null);
      setNote("");
      setItems([emptyItem()]);
      setTime("");
      setMealType("");
      if (cameraRef.current) cameraRef.current.value = "";
      if (galleryRef.current) galleryRef.current.value = "";
      onCreated();
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card meal-form">
      <h3>Añadir comida</h3>
      <div className="segmented meal-mode" role="radiogroup" aria-label="Cómo se calculan las calorías">
        <button type="button" role="radio" aria-checked={!manual} className={!manual ? "btn-secondary" : "btn-ghost"} onClick={() => setManual(false)}>
          Que lo calcule Claude
        </button>
        <button type="button" role="radio" aria-checked={manual} className={manual ? "btn-secondary" : "btn-ghost"} onClick={() => setManual(true)}>
          Lo pongo yo
        </button>
      </div>
      <p className="connector-help">
        {manual
          ? "Escribe las calorías y los macros (proteínas, hidratos y grasas) de cada alimento o de la comida entera. Se guarda ya confirmada y cuenta al momento en el día."
          : "Sube una foto del plato, descríbelo con texto o las dos cosas. La automatización de Claude estima los alimentos, las calorías y los macros (proteínas, hidratos y grasas); tú los revisas y confirmas."}
      </p>
      <div className="form-grid">
        <div className="field">
          <label>Foto (opcional)</label>
          <div className="photo-actions">
            <button type="button" className="btn-secondary" onClick={() => cameraRef.current?.click()}>
              Hacer foto
            </button>
            <button type="button" className="btn-secondary" onClick={() => galleryRef.current?.click()}>
              Elegir de la galería
            </button>
          </div>
          {/* Con capture el móvil abre la cámara; sin él, la galería (y en iOS también la cámara o archivos). */}
          <input ref={cameraRef} id="meal-photo-camera" type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e.currentTarget)} />
          <input ref={galleryRef} id="meal-photo-gallery" type="file" accept="image/*" hidden onChange={(e) => pick(e.currentTarget)} />
        </div>
        <div className="field">
          <label htmlFor="meal-date">Día</label>
          <input id="meal-date" type="date" value={date} max={maxDate} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="meal-time">Hora (opcional)</label>
          <input id="meal-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="meal-type">Tipo (opcional)</label>
          <select id="meal-type" value={mealType} onChange={(e) => setMealType(e.target.value as MealType | "")}>
            <option value="">{manual ? "Sin tipo" : "Que lo deduzca Claude"}</option>
            {MEAL_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <div className="note-label-row">
          <label htmlFor="meal-note">{manual ? "Nota (opcional)" : photo ? "Nota para Claude (opcional)" : "Qué has comido (o nota para Claude)"}</label>
          <VoiceButton value={note} onChange={(t) => setNote(t.slice(0, 500))} onError={onError} />
        </div>
        <textarea
          id="meal-note"
          rows={2}
          maxLength={500}
          value={note}
          placeholder={photo ? "Ej.: arroz de 80 g en crudo, con dos cucharadas de aceite" : "Ej.: 2 huevos revueltos, 2 rebanadas de pan integral y un café con leche"}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {manual && (
        <div className="meal-manual">
          {items.map((it, i) => {
            const auto = num(it.calories) == null ? macroKcal(it) : null;
            return (
              <div key={i} className="meal-manual-item">
                <div className="meal-edit-row meal-manual-head" aria-hidden="true">
                  <span>{items.length > 1 ? `Alimento ${i + 1}` : "Alimento"}</span>
                  <span>Cantidad</span>
                  <span>kcal</span>
                </div>
                <div className="meal-edit-row">
                  <input aria-label="Alimento" placeholder={i === 0 ? "Alimento o comida" : "Alimento"} value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} />
                  <input aria-label="Cantidad" placeholder="Cantidad" value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} />
                  <input
                    aria-label="Calorías"
                    placeholder={auto != null ? `≈${Math.round(auto)}` : "kcal"}
                    inputMode="decimal"
                    value={it.calories}
                    onChange={(e) => setItem(i, { calories: e.target.value.replace(",", ".") })}
                  />
                </div>
                <div className="meal-edit-macros meal-manual-head" aria-hidden="true">
                  <span>Proteína (g)</span>
                  <span>Hidratos (g)</span>
                  <span>Grasa (g)</span>
                  <span className="meal-manual-x" />
                </div>
                <div className="meal-edit-macros">
                  <input aria-label="Proteínas (g)" placeholder="Prot. g" inputMode="decimal" value={it.proteinG} onChange={(e) => setItem(i, { proteinG: e.target.value.replace(",", ".") })} />
                  <input aria-label="Hidratos (g)" placeholder="Hidr. g" inputMode="decimal" value={it.carbsG} onChange={(e) => setItem(i, { carbsG: e.target.value.replace(",", ".") })} />
                  <input aria-label="Grasas (g)" placeholder="Grasa g" inputMode="decimal" value={it.fatG} onChange={(e) => setItem(i, { fatG: e.target.value.replace(",", ".") })} />
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={items.length === 1}
                    onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))}
                    aria-label="Quitar alimento"
                  >
                    ✕
                  </button>
                </div>
              </div>
            );
          })}
          <div className="actions-inline" style={{ marginTop: 8 }}>
            <button type="button" className="btn-ghost" onClick={() => setItems((prev) => [...prev, emptyItem()])}>
              + Añadir alimento
            </button>
          </div>
          <p className="meal-total">
            Total: {Math.round(manualTotal.kcal)} kcal · P {fmt1(manualTotal.p)} g · H {fmt1(manualTotal.c)} g · G {fmt1(manualTotal.f)} g
          </p>
          <p className="muted meal-manual-hint">Si dejas las kcal vacías, se calculan con los macros (4 kcal por gramo de proteína o hidrato y 9 por gramo de grasa).</p>
        </div>
      )}
      {photo && <img className="meal-preview" src={photo.preview} alt="Vista previa de la comida" />}
      <div className="actions-inline" style={{ marginTop: 12 }}>
        <button
          className="btn-primary"
          onClick={submit}
          disabled={busy || !date || (manual ? manualItems.length === 0 || manualItems.some((it) => it.calories <= 0) : !photo && !note.trim())}
        >
          {busy ? "Subiendo…" : "Guardar comida"}
        </button>
      </div>
    </section>
  );
}

function SummaryCard({ summary, status }: { summary: NutritionSummaryDto | null | undefined; status: string }) {
  if (status === "loading") return <section className="card"><p className="connector-help">Cargando resumen…</p></section>;
  if (!summary) return null;
  const t = summary.targets;
  return (
    <section className="card">
      <h3>Últimos 7 días</h3>
      <div className="meal-stats">
        <div>
          <b>{Math.round(summary.averageCalories)}</b>
          <small>kcal/día (media, confirmadas)</small>
        </div>
        <div>
          <b>{t.targetCalories != null ? Math.round(t.targetCalories) : "—"}</b>
          <small>objetivo ({t.phase})</small>
        </div>
        <div>
          <b>{t.maintenanceCalories != null ? Math.round(t.maintenanceCalories) : "—"}</b>
          <small>mantenimiento estimado</small>
        </div>
      </div>
      {t.note && <p className="connector-help">{t.note}</p>}
      {(summary.pendingMeals > 0 || summary.proposedMeals > 0) && (
        <p className="connector-help">
          {summary.pendingMeals > 0 && `${summary.pendingMeals} esperando a Claude. `}
          {summary.proposedMeals > 0 && `${summary.proposedMeals} por revisar: solo cuentan las confirmadas.`}
        </p>
      )}
      {summary.days.length > 0 && (
        <div className="table-scroll">
          <table className="measure-table">
            <thead>
              <tr>
                <th>Día</th>
                <th>kcal</th>
                <th>P</th>
                <th>H</th>
                <th>G</th>
              </tr>
            </thead>
            <tbody>
              {summary.days.map((d) => (
                <tr key={d.date}>
                  <td>{d.date.slice(5)}</td>
                  <td>{d.calories}</td>
                  <td>{d.proteinG}</td>
                  <td>{d.carbsG}</td>
                  <td>{d.fatG}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

type EditItem = { name: string; quantity: string; calories: string; proteinG: string; carbsG: string; fatG: string };

const toEdit = (i: MealItemDto): EditItem => ({
  name: i.name,
  quantity: i.quantity ?? "",
  calories: n(i.calories),
  proteinG: n(i.proteinG),
  carbsG: n(i.carbsG),
  fatG: n(i.fatG),
});

const num = (s: string): number | null => (s.trim() === "" || Number.isNaN(Number(s)) ? null : Number(s));

const emptyItem = (): EditItem => ({ name: "", quantity: "", calories: "", proteinG: "", carbsG: "", fatG: "" });

/** Calorías a partir de los macros (4/4/9), si hay alguno. */
const macroKcal = (it: EditItem): number | null => {
  const p = num(it.proteinG), c = num(it.carbsG), f = num(it.fatG);
  return p == null && c == null && f == null ? null : (p ?? 0) * 4 + (c ?? 0) * 4 + (f ?? 0) * 9;
};

const fmt1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString("es-ES");

function MealCard({ meal, onChanged, onError }: { meal: MealDto; onChanged: () => void; onError: (msg: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [items, setItems] = useState<EditItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");

  function startEdit() {
    setItems(meal.items.length > 0 ? meal.items.map(toEdit) : [{ name: "", quantity: "", calories: "", proteinG: "", carbsG: "", fatG: "" }]);
    setEditing(true);
  }

  function startNoteEdit() {
    setNoteDraft(meal.note ?? "");
    setEditingNote(true);
  }

  const noteUnchanged = noteDraft.trim() === (meal.note ?? "");
  const noteInvalid = !meal.hasPhoto && noteDraft.trim() === "";

  async function saveNote(reanalyze: boolean) {
    onError(null);
    setBusy(true);
    try {
      await mealsApi.updateNote(meal.id, noteDraft.trim(), reanalyze);
      setEditingNote(false);
      onChanged();
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function setItem(i: number, patch: Partial<EditItem>) {
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  }

  async function run(action: () => Promise<unknown>) {
    onError(null);
    setBusy(true);
    try {
      await action();
      setEditing(false);
      onChanged();
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function confirm() {
    const payload: MealItemDto[] = items
      .filter((it) => it.name.trim() !== "")
      .map((it) => ({
        name: it.name.trim(),
        quantity: it.quantity.trim() || null,
        calories: num(it.calories) ?? 0,
        proteinG: num(it.proteinG),
        carbsG: num(it.carbsG),
        fatG: num(it.fatG),
      }));
    return run(() => mealsApi.confirm(meal.id, { items: payload }));
  }

  const title = [meal.mealType ? TYPE_LABEL[meal.mealType] : "Comida", meal.time].filter(Boolean).join(" · ");
  const canEdit = meal.status !== "Pending";

  return (
    <article className={"card meal-card" + (meal.hasPhoto ? "" : " no-photo")}>
      {meal.hasPhoto && <img src={mealsApi.photoUrl(meal.id)} alt={`Foto: ${title}`} loading="lazy" />}
      <div>
        <header>
          <h3>{title}</h3>
          <span className={"meal-badge " + meal.status.toLowerCase()}>{STATUS_LABEL[meal.status]}</span>
        </header>
        {editingNote ? (
          <div className="meal-note-edit field">
            <div className="note-label-row">
              <label htmlFor={`meal-note-${meal.id}`}>Descripción</label>
              <VoiceButton value={noteDraft} onChange={(t) => setNoteDraft(t.slice(0, 500))} onError={onError} />
            </div>
            <textarea
              id={`meal-note-${meal.id}`}
              rows={3}
              maxLength={500}
              value={noteDraft}
              placeholder="Ej.: 2 huevos revueltos, 2 rebanadas de pan integral y un café con leche"
              onChange={(e) => setNoteDraft(e.target.value)}
            />
            <div className="actions-inline" style={{ marginTop: 8 }}>
              <button className="btn-primary" onClick={() => saveNote(false)} disabled={busy || noteUnchanged || noteInvalid}>
                {busy ? "Guardando…" : "Guardar"}
              </button>
              {meal.status !== "Pending" && (
                <button className="btn-secondary" onClick={() => saveNote(true)} disabled={busy || noteInvalid}>
                  Guardar y que Claude la vuelva a estimar
                </button>
              )}
              <button className="btn-ghost" onClick={() => setEditingNote(false)} disabled={busy}>
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="meal-note">
            {meal.note ? <small>Tu descripción: {meal.note}</small> : <small>Sin descripción</small>}
            <button className="btn-ghost meal-note-btn" onClick={startNoteEdit} disabled={busy}>
              {meal.note ? "Editar descripción" : "Añadir descripción"}
            </button>
          </div>
        )}

        {meal.status === "Pending" && <p className="connector-help">Claude la analizará en su próxima ejecución.</p>}

        {!editing && meal.items.length > 0 && (
          <>
            <ul className="meal-items">
              {meal.items.map((it, i) => (
                <li key={i}>
                  {it.name}
                  {it.quantity ? ` (${it.quantity})` : ""} — {Math.round(it.calories)} kcal
                </li>
              ))}
            </ul>
            <p className="meal-total">
              {Math.round(meal.totalCalories)} kcal
              {meal.proteinG != null ? ` · P ${Math.round(meal.proteinG)} g` : ""}
              {meal.carbsG != null ? ` · H ${Math.round(meal.carbsG)} g` : ""}
              {meal.fatG != null ? ` · G ${Math.round(meal.fatG)} g` : ""}
            </p>
            {meal.analysisNotes && <small>Notas de Claude: {meal.analysisNotes}</small>}
          </>
        )}

        {editing && (
          <div>
            {items.map((it, i) => (
              <div key={i}>
                <div className="meal-edit-row">
                  <input aria-label="Alimento" placeholder="Alimento" value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} />
                  <input aria-label="Cantidad" placeholder="Cantidad" value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} />
                  <input aria-label="Calorías" placeholder="kcal" inputMode="decimal" value={it.calories} onChange={(e) => setItem(i, { calories: e.target.value })} />
                </div>
                <div className="meal-edit-macros">
                  <input aria-label="Proteínas (g)" placeholder="P g" inputMode="decimal" value={it.proteinG} onChange={(e) => setItem(i, { proteinG: e.target.value })} />
                  <input aria-label="Hidratos (g)" placeholder="H g" inputMode="decimal" value={it.carbsG} onChange={(e) => setItem(i, { carbsG: e.target.value })} />
                  <input aria-label="Grasas (g)" placeholder="G g" inputMode="decimal" value={it.fatG} onChange={(e) => setItem(i, { fatG: e.target.value })} />
                  <button className="btn-ghost" onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))} aria-label="Quitar alimento">
                    ✕
                  </button>
                </div>
              </div>
            ))}
            <div className="actions-inline" style={{ marginTop: 8 }}>
              <button className="btn-ghost" onClick={() => setItems((prev) => [...prev, { name: "", quantity: "", calories: "", proteinG: "", carbsG: "", fatG: "" }])}>
                + Añadir alimento
              </button>
            </div>
          </div>
        )}

        <div className="actions-inline" style={{ marginTop: 10 }}>
          {editing ? (
            <>
              <button className="btn-primary" onClick={confirm} disabled={busy || items.every((it) => it.name.trim() === "")}>
                {busy ? "Guardando…" : "Confirmar"}
              </button>
              <button className="btn-secondary" onClick={() => setEditing(false)} disabled={busy}>
                Cancelar
              </button>
            </>
          ) : (
            <>
              {meal.status === "Proposed" && (
                <button className="btn-primary" onClick={() => run(() => mealsApi.confirm(meal.id, {}))} disabled={busy}>
                  Confirmar
                </button>
              )}
              {canEdit && (
                <button className="btn-secondary" onClick={startEdit} disabled={busy}>
                  Corregir
                </button>
              )}
              {canEdit && meal.hasPhoto && (
                <button className="btn-ghost" onClick={() => run(() => mealsApi.reanalyze(meal.id))} disabled={busy}>
                  Que Claude la vuelva a analizar
                </button>
              )}
              <button className="btn-ghost" onClick={() => setDeleting(true)} disabled={busy}>
                Borrar
              </button>
            </>
          )}
        </div>
      </div>
      {deleting && (
        <ConfirmModal
          title="Borrar comida"
          message="Se borrará la comida y su foto. No se puede deshacer."
          onConfirm={() => mealsApi.remove(meal.id).then(onChanged)}
          onCancel={() => setDeleting(false)}
        />
      )}
    </article>
  );
}

/** Ajustes de comidas (engranaje): los macros diarios. */
function MealSettingsModal({ onClose }: { onClose: () => void }) {
  const profile = useApiData(() => profileApi.get(), []);
  const [error, setError] = useState<string | null>(null);
  return (
    <SettingsModal onClose={onClose} error={error ?? (profile.status === "error" ? profile.error : null)}>
      {profile.status === "loading" && <p className="empty-mini">Cargando…</p>}
      {profile.data && (
        <MacroTargetsCard profileKey={JSON.stringify([profile.data.profile, profile.data.measurements[0]])} onError={setError} />
      )}
    </SettingsModal>
  );
}
