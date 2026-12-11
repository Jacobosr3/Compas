import { NavLink } from "react-router-dom";

/** Pestañas de la sección Fitness: comidas, entrenamientos y hábitos. */
const tabs = [
  { to: "/comidas", label: "Comidas" },
  { to: "/entrenamientos", label: "Entrenamientos" },
  { to: "/habitos", label: "Hábitos" },
];

export function FitnessTabs() {
  return (
    <nav className="profile-tabs segmented" aria-label="Secciones de fitness">
      {tabs.map((t) => (
        <NavLink key={t.to} to={t.to} className={({ isActive }) => "profile-tab" + (isActive ? " active" : "")}>
          {t.label}
        </NavLink>
      ))}
    </nav>
  );
}
