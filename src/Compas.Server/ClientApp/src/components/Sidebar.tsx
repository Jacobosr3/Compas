import { useState, type CSSProperties } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { PROFILE_SECTION_PATHS } from "./profileSection";
import { useAuth } from "../hooks/useAuth";
import { ConfirmModal } from "./ConfirmModal";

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
    label: "Comidas",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M7 3v6a2 2 0 002 2v10M7 3v5M11 3v5a2 2 0 01-2 2" />
        <path d="M17 3c-1.7 1.2-3 3.6-3 6.5 0 1.6 1 2.5 3 2.5V21" />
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
  const auth = useAuth();
  const { pathname } = useLocation();
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  // Misma regla que NavLink (con `end` solo en "/"), calculada aquí para
  // poder colocar el indicador deslizante bajo la pestaña activa.
  const activeIndex = items.findIndex((item) =>
    item.to === "/perfil"
      ? PROFILE_SECTION_PATHS.includes(pathname)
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
      <button
        className="nav-item rail-account"
        title={auth.email ? `Cerrar sesión (${auth.email})` : "Cerrar sesión"}
        aria-label="Cerrar sesión"
        onClick={() => setConfirmingLogout(true)}
      >
        <span className="i">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 8l-4 4 4 4M6 12h10" />
          </svg>
        </span>
        <span>Salir</span>
      </button>
      {confirmingLogout && (
        <ConfirmModal
          title="Cerrar sesión"
          message={`Se cerrará la sesión de ${auth.email ?? "esta cuenta"} en este dispositivo. Para volver a entrar tendrás que iniciar sesión.`}
          confirmLabel="Cerrar sesión"
          onConfirm={auth.logout}
          onCancel={() => setConfirmingLogout(false)}
        />
      )}
    </aside>
  );
}
