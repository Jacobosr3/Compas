import type { CSSProperties } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { PROFILE_SECTION_PATHS } from "./profileSection";
import { FITNESS_SECTION_PATHS } from "./fitnessSection";

const items = [
  {
    to: "/",
    label: "Hoy",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </svg>
    ),
  },
  {
    to: "/proyectos",
    label: "Proyectos",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 6h16M4 12h10M4 18h7" />
      </svg>
    ),
  },
  {
    to: "/finanzas",
    label: "Finanzas",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 7.5A2.5 2.5 0 016.5 5H18a1 1 0 011 1v2" />
        <path d="M4 7.5V17a2 2 0 002 2h13a1 1 0 001-1v-3" />
        <path d="M20 9h-4.5a2.5 2.5 0 000 5H20a1 1 0 001-1v-3a1 1 0 00-1-1z" />
        <circle cx="16" cy="11.5" r=".6" fill="currentColor" />
      </svg>
    ),
  },
  {
    to: "/comidas",
    label: "Fitness",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
      </svg>
    ),
  },
  {
    to: "/perfil",
    label: "Perfil",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="8" r="4" />
        <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
      </svg>
    ),
  },
];

export function Sidebar() {
  const { pathname } = useLocation();

  // Misma regla que NavLink (con `end` solo en "/"), calculada aquí para
  // poder colocar el indicador deslizante bajo la pestaña activa.
  const activeIndex = items.findIndex((item) =>
    item.to === "/perfil"
      ? PROFILE_SECTION_PATHS.includes(pathname)
      : item.to === "/comidas"
        ? FITNESS_SECTION_PATHS.includes(pathname)
        : item.to === "/"
        ? pathname === "/"
        : pathname === item.to || pathname.startsWith(item.to + "/"),
  );

  return (
    <aside className="rail-left">
      <span className="rail-aura" aria-hidden="true" />
      <div className="brand">C</div>
      <nav className="nav" style={{ "--count": items.length } as CSSProperties}>
        {activeIndex >= 0 && (
          <span className="nav-indicator" aria-hidden="true" style={{ "--idx": activeIndex } as CSSProperties} />
        )}
        {items.map((item, i) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === "/"}
            className={"nav-item" + (i === activeIndex ? " active" : "")}
          >
            <span className="i">{item.icon}</span>
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
