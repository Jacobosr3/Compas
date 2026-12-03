import { setMoneyHidden } from "../../utils/money";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Topbar } from "../../components/Topbar";
import { ConnectionBanner } from "../../components/ConnectionBanner";
import { useApiData } from "../../hooks/useApiData";
import { financeApi } from "../../api";
import type { FinanceAccountDto, FinanceTransactionDto, FinanceTxKind } from "../../api/types";
import { OverviewTab } from "./OverviewTab";
import { TransactionsTab } from "./TransactionsTab";
import { AccountModal, WealthTab } from "./WealthTab";
import { BudgetsTab } from "./BudgetsTab";
import { RecurringTab } from "./RecurringTab";
import { SimulateTab } from "./SimulateTab";
import { ImportTab } from "./ImportTab";
import { CategoriesTab } from "./CategoriesTab";
import { TransactionModal } from "./TransactionModal";

const TABS = [
  { id: "resumen", label: "Resumen" },
  { id: "movimientos", label: "Movimientos" },
  { id: "patrimonio", label: "Patrimonio" },
  { id: "presupuestos", label: "Presupuestos" },
  { id: "recurrentes", label: "Recurrentes" },
  { id: "simular", label: "Simular" },
  { id: "importar", label: "Importar" },
  { id: "categorias", label: "Categorías" },
] as const;
export type FinTab = (typeof TABS)[number]["id"];

const INFO = (
  <>
    <div className="info-section">
      <h3>Tu dinero, en un vistazo</h3>
      <p>
        Apunta tus cuentas con el saldo de hoy y, a partir de ahí, cada gasto, ingreso o transferencia las mantiene al día. Las inversiones y las
        deudas se suman o restan para darte tu patrimonio neto.
      </p>
    </div>
    <div className="info-section">
      <h3>¿Me lo puedo permitir?</h3>
      <p>
        Compara el precio con tu dinero disponible (efectivo, banco y ahorro), con un colchón de varios meses de gastos y con lo que ahorras de
        media en los últimos meses completos (de nómina a nómina si tienes la nómina como recurrente), y si eliges una cuenta, que en ella haya
        bastante. A plazos, mira la cuota frente a tu ahorro mensual y cuánto de tus ingresos se va en deudas.
      </p>
    </div>
    <div className="info-section">
      <h3>Recurrentes e importación</h3>
      <p>
        Los recurrentes se apuntan solos el día que toca. Para no teclear, importa el CSV de tu banco: lo ya importado no se duplica. Los precios de
        las inversiones se actualizan a mano.
      </p>
    </div>
  </>
);

/** Finanzas personales: resumen, movimientos, patrimonio, presupuestos, recurrentes y simuladores. */
export function FinancePage() {
  const [params, setParams] = useSearchParams();
  const tab: FinTab = TABS.find((t) => t.id === params.get("tab"))?.id ?? "resumen";
  const [version, setVersion] = useState(0);
  const accounts = useApiData(() => financeApi.accounts(), [version]);
  const categories = useApiData(() => financeApi.categories(), [version]);
  // El resumen también alimenta Patrimonio (totales) y el veredicto (si hay datos).
  const overview = useApiData(() => financeApi.overview(), [version]);
  const [txModal, setTxModal] = useState<{ tx: FinanceTransactionDto | null; kind: FinanceTxKind } | null>(null);
  const [accountModal, setAccountModal] = useState<FinanceAccountDto | "new" | null>(null);

  const accs = accounts.data ?? [];
  const cats = categories.data ?? [];
  const changed = () => setVersion((v) => v + 1);
  const go = (t: FinTab) => {
    setParams(t === "resumen" ? {} : { tab: t });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  // En móvil la barra de pestañas se desplaza: la activa se mantiene a la vista.
  const tabsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    tabsRef.current?.querySelector<HTMLElement>(".profile-tab.active")?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [tab]);
  const canAddTx = accs.some((a) => !a.isArchived);
  // Ojo: tapa los importes (útil en público). Se recuerda en este dispositivo.
  const [hidden, setHidden] = useState(() => readHidden());
  setMoneyHidden(hidden);
  useEffect(() => {
    setMoneyHidden(hidden);
    return () => setMoneyHidden(false);
  }, [hidden]);
  function toggleHidden() {
    const next = !hidden;
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, next ? "1" : "0");
    } catch {
      /* sin almacenamiento: dura hasta salir */
    }
  }
  const eye = (
    <button
      className="icon-btn"
      title={hidden ? "Mostrar importes" : "Ocultar importes"}
      aria-label={hidden ? "Mostrar importes" : "Ocultar importes"}
      aria-pressed={hidden}
      onClick={toggleHidden}
    >
      {hidden ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 3l18 18" />
          <path d="M10.6 5.1A10 10 0 0112 5c6 0 9.5 7 9.5 7a17 17 0 01-3.1 4M6.6 6.6A17 17 0 002.5 12S6 19 12 19a9.6 9.6 0 005.4-1.6" />
          <path d="M9.9 9.9a3 3 0 004.2 4.2" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      )}
    </button>
  );

  return (
    <main className="main fin-page">
      <Topbar title="Finanzas" subtitle="Tu dinero, tu patrimonio y si te lo puedes permitir" status={overview.status} onRefresh={changed} info={INFO} leading={eye} />

      <div className="fin-toolbar">
        <nav ref={tabsRef} className="profile-tabs segmented fin-tabs" aria-label="Secciones de finanzas">
          {TABS.map((t) => (
            <button key={t.id} className={"profile-tab" + (tab === t.id ? " active" : "")} aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <button
          className="btn-primary fin-add"
          onClick={() => (canAddTx ? setTxModal({ tx: null, kind: "expense" }) : setAccountModal("new"))}
          title={canAddTx ? "Añadir movimiento" : "Crea primero una cuenta"}
        >
          <span aria-hidden="true">＋</span> <span className="fin-add-label">{canAddTx ? "Movimiento" : "Cuenta"}</span>
        </button>
      </div>

      {overview.status === "error" && <ConnectionBanner message={overview.error || ""} />}

      {tab === "resumen" && (
        <OverviewTab
          data={overview.data}
          onGo={go}
          onAddAccount={() => setAccountModal("new")}
          onAddTx={() => (canAddTx ? setTxModal({ tx: null, kind: "expense" }) : setAccountModal("new"))}
          onChanged={changed}
        />
      )}
      {tab === "movimientos" && (
        <TransactionsTab
          accounts={accs}
          categories={cats}
          version={version}
          onEdit={(tx) => setTxModal({ tx, kind: tx.kind })}
          onAdd={() => setTxModal({ tx: null, kind: "expense" })}
        />
      )}
      {tab === "patrimonio" && (
        <WealthTab overview={overview.data} accounts={accs} version={version} onChanged={changed} onEditAccount={setAccountModal} />
      )}
      {tab === "presupuestos" && <BudgetsTab categories={cats} version={version} onChanged={changed} />}
      {tab === "recurrentes" && <RecurringTab accounts={accs} categories={cats} version={version} onChanged={changed} />}
      {tab === "simular" && <SimulateTab hasData={(overview.data?.monthsOfData ?? 0) > 0} accounts={accs} />}
      {tab === "importar" && <ImportTab accounts={accs} onImported={changed} />}
      {tab === "categorias" && <CategoriesTab categories={cats} onChanged={changed} />}

      {txModal && (
        <TransactionModal
          tx={txModal.tx}
          defaultKind={txModal.kind}
          accounts={accs}
          categories={cats}
          onClose={() => setTxModal(null)}
          onSaved={changed}
        />
      )}
      {accountModal && (
        <AccountModal account={accountModal === "new" ? null : accountModal} onClose={() => setAccountModal(null)} onSaved={changed} />
      )}
    </main>
  );
}

const HIDDEN_KEY = "compas:fin:hidden";
function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === "1";
  } catch {
    return false;
  }
}
