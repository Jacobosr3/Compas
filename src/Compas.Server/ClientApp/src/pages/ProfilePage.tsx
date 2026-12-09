import { useState } from "react";
import { Topbar } from "../components/Topbar";
import { ProfileTabs } from "../components/ProfileTabs";
import { ConnectionBanner } from "../components/ConnectionBanner";
import { ConfirmModal } from "../components/ConfirmModal";
import { ConnectorCard } from "../components/ConnectorCard";
import { NotificationsCard } from "../components/NotificationsCard";
import { GoogleCalendarCard } from "../components/GoogleCalendarCard";
import { useApiData } from "../hooks/useApiData";
import { useAuth } from "../hooks/useAuth";
import { profileApi } from "../api";

/** Perfil: conexiones (Google Calendar, notificaciones, conector de Claude, atajos) y la cuenta. */
export function ProfilePage() {
  const overview = useApiData(() => profileApi.get(), []);

  return (
    <main className="main">
      <Topbar title="Perfil" subtitle="Conexiones, atajos y tu cuenta" status={overview.status} onRefresh={overview.reload} />
      <ProfileTabs />
      {overview.status === "error" && <ConnectionBanner message={overview.error || ""} />}

      <GoogleCalendarCard onSynced={() => {}} />
      <NotificationsCard />
      <ConnectorCard />
      <AccountCard />
    </main>
  );
}

/** Cuenta: con qué email has entrado y el botón para cerrar sesión en este dispositivo. */
function AccountCard() {
  const auth = useAuth();
  const [confirming, setConfirming] = useState(false);
  return (
    <section className="card account-card">
      <div>
        <h3>Cuenta</h3>
        {auth.email && <p>Has entrado como {auth.email}</p>}
      </div>
      <button className="btn-secondary" onClick={() => setConfirming(true)}>
        Cerrar sesión
      </button>
      {confirming && (
        <ConfirmModal
          title="Cerrar sesión"
          message={`Se cerrará la sesión de ${auth.email ?? "esta cuenta"} en este dispositivo. Para volver a entrar tendrás que iniciar sesión.`}
          confirmLabel="Cerrar sesión"
          onConfirm={auth.logout}
          onCancel={() => setConfirming(false)}
        />
      )}
    </section>
  );
}
