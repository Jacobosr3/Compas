import { NavLink } from "react-router-dom";

/** Pestañas de la sección Fitness: comidas y entrenamientos. */
const tabs = [
  { to: "/comidas", label: "Comidas" },
  { to: "/entrenamientos", label: "Entrenamientos" },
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
