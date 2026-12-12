import { useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./components/AuthProvider";
import { useAuth } from "./hooks/useAuth";
import { syncPushSubscription } from "./utils/push";
import { LoginPage } from "./pages/LoginPage";
import { Sidebar } from "./components/Sidebar";
import { TodayPage } from "./pages/TodayPage";
import { ProjectsPage } from "./pages/ProjectsPage";
import { ProjectDetailPage } from "./pages/ProjectDetailPage";
import { AgendaPage } from "./pages/AgendaPage";
import { ProfilePage } from "./pages/ProfilePage";
import { MealsPage } from "./pages/MealsPage";
import { TrainingPage } from "./pages/TrainingPage";
import { HabitsPage } from "./pages/HabitsPage";
import { GoalsPage } from "./pages/GoalsPage";
import { FinancePage } from "./pages/finance/FinancePage";

export default function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}

/** Sin sesión solo se ve el inicio de sesión; con sesión, la aplicación. */
function AuthGate() {
  const auth = useAuth();
  const signedIn = auth.state !== "loading" && auth.state !== "error" && auth.state !== "anonymous";

  // Cada vez que se abre la app (o vuelve a primer plano) se renueva la suscripción a notificaciones de este
  // dispositivo: el iPhone puede cambiarla por su cuenta y, si el servidor sigue con la vieja, los avisos no llegan.
  useEffect(() => {
    if (!signedIn) return;
    syncPushSubscription();
    const onVisible = () => document.visibilityState === "visible" && syncPushSubscription();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [signedIn]);

  if (auth.state === "loading") return <div className="auth-splash">Cargando…</div>;

  if (auth.state === "error") {
    return (
      <main className="auth-page">
        <div className="auth-card">
          <div className="brand">C</div>
          <h1>No se pudo conectar</h1>
          <p className="auth-sub">{auth.error}</p>
          <button className="btn-primary" onClick={auth.reload}>
            Reintentar
          </button>
        </div>
      </main>
    );
  }

  if (auth.state === "anonymous") return <LoginPage info={auth.info} onAuthenticated={auth.setSession} />;

  return (
    <BrowserRouter>
      <div className="shell">
        <Sidebar />
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/proyectos" element={<ProjectsPage />} />
          <Route path="/proyectos/:id" element={<ProjectDetailPage />} />
          <Route path="/agenda" element={<AgendaPage />} />
          <Route path="/bandeja" element={<Navigate to="/proyectos" replace />} />
          {/* La página Entrenos se quitó: la progresión se aplica en las rutinas de Hevy. */}
          <Route path="/entrenos" element={<Navigate to="/entrenamientos" replace />} />
          <Route path="/comidas" element={<MealsPage />} />
          <Route path="/entrenamientos" element={<TrainingPage />} />
          <Route path="/habitos" element={<HabitsPage />} />
          <Route path="/objetivos" element={<GoalsPage />} />
          <Route path="/habits" element={<Navigate to="/habitos" replace />} />
          <Route path="/fitness" element={<Navigate to="/comidas" replace />} />
          <Route path="/finanzas" element={<FinancePage />} />
          <Route path="/perfil" element={<ProfilePage />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}
