import { useState } from "react";
import { financeApi } from "../../api";
import type { FinanceCategoryDto, FinanceCategoryKind } from "../../api/types";
import { ConfirmModal } from "../../components/ConfirmModal";
import { ColorSwatches, FinModal, FormActions } from "./parts";
import { useSaver } from "./helpers";

/** Categorías de gasto e ingreso: nombre, emoji y color. Archivar las oculta al apuntar sin perder el histórico. */
export function CategoriesTab({ categories, onChanged }: { categories: FinanceCategoryDto[]; onChanged: () => void }) {
  const [editing, setEditing] = useState<FinanceCategoryDto | FinanceCategoryKind | null>(null);
  return (
    <>
      {(["expense", "income"] as const).map((kind) => (
        <section key={kind}>
          <div className="section-head fin-section-head">
            <h2>{kind === "expense" ? "Gastos" : "Ingresos"}</h2>
            <button className="btn-secondary" onClick={() => setEditing(kind)}>
              + Categoría
            </button>
          </div>
          <ul className="fin-chips">
            {categories
              .filter((c) => c.kind === kind)
              .map((c) => (
                <li key={c.id}>
                  <button className={"fin-cat-chip" + (c.isArchived ? " archived" : "")} style={{ "--cat": c.color } as React.CSSProperties} onClick={() => setEditing(c)}>
                    <span aria-hidden="true">{c.emoji || "•"}</span> {c.name}
                    {c.isArchived && <span className="fin-tag">archivada</span>}
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
      {editing && (
        <CategoryModal
          category={typeof editing === "string" ? null : editing}
          kind={typeof editing === "string" ? editing : editing.kind}
          onClose={() => setEditing(null)}
          onSaved={onChanged}
        />
      )}
    </>
  );
}

const EMOJIS = ["🛒", "🍽️", "☕", "🚌", "⛽", "🚗", "🏠", "💡", "📱", "🔁", "🎉", "🎬", "✈️", "🩺", "💊", "👕", "🎁", "📚", "🐾", "👶", "🏋️", "💼", "💶", "📈", "🏦", "📦"];

function CategoryModal({
  category,
  kind,
  onClose,
  onSaved,
}: {
  category: FinanceCategoryDto | null;
  kind: FinanceCategoryKind;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(category?.name ?? "");
  const [emoji, setEmoji] = useState(category?.emoji ?? "");
  const [color, setColor] = useState(category?.color ?? "#94a3b8");
  const [archived, setArchived] = useState(category?.isArchived ?? false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { saving, error, setError, run } = useSaver();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return setError("Ponle un nombre.");
    const input = { name: name.trim(), kind, emoji: emoji.trim() || null, color, isArchived: archived };
    run(() => (category ? financeApi.updateCategory(category.id, input) : financeApi.createCategory(input)), () => {
      onSaved();
      onClose();
    });
  }

  return (
    <FinModal title={category ? "Editar categoría" : kind === "expense" ? "Nueva categoría de gasto" : "Nueva categoría de ingreso"} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="c-name">Nombre</label>
          <input id="c-name" value={name} maxLength={60} autoFocus={!category} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label>Icono</label>
          <div className="fin-emoji-grid">
            {EMOJIS.map((e) => (
              <button key={e} type="button" className={"fin-emoji" + (emoji === e ? " on" : "")} aria-pressed={emoji === e} onClick={() => setEmoji(e)}>
                {e}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label>Color</label>
          <ColorSwatches value={color} onChange={setColor} />
        </div>
        {category && (
          <label className="fin-check">
            <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archivada (no aparece al apuntar)
          </label>
        )}
        <FormActions saving={saving} error={error} onCancel={onClose} onDelete={category ? () => setConfirmDelete(true) : undefined} />
      </form>
      {confirmDelete && category && (
        <ConfirmModal
          title="Eliminar categoría"
          message={`Los movimientos de «${category.name}» quedarán sin categoría y se quitará su presupuesto.`}
          onConfirm={async () => {
            await financeApi.deleteCategory(category.id);
            onSaved();
            onClose();
          }}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </FinModal>
  );
}
