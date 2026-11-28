import { Eye, EyeOff } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AuthGate } from "./components/AuthGate.tsx";
import { BrandLogo } from "./components/BrandLogo.tsx";
import { PWAInstallButton } from "./components/PWAInstallButton.tsx";
import { NotificationBell } from "./components/NotificationBell.tsx";
import { MobileBottomNav, NAV_ITEMS, Sidebar, type ModuleId } from "./components/Sidebar.tsx";
import { AuthProvider } from "./context/AuthContext.tsx";
import { FintechUiProvider, useFintechUi } from "./context/FintechUiContext.tsx";
import type { MacroIndicators, TesouroTitleOffer } from "./types/finance.ts";
import { fmtDate } from "./utils/formatters.ts";
import { CentralMercadoView } from "./views/CentralMercadoView.tsx";
import { ComparacaoRentabilidadeView } from "./views/ComparacaoRentabilidadeView.tsx";
import { ComparadorTitulosView } from "./views/ComparadorTitulosView.tsx";
import { ConfiguracoesView } from "./views/ConfiguracoesView.tsx";
import { DashboardView } from "./views/DashboardView.tsx";
import { FundosInvestimentoView } from "./views/FundosInvestimentoView.tsx";
import { HistoricoMercadoView } from "./views/HistoricoMercadoView.tsx";
import { MinhaCarteiraView } from "./views/MinhaCarteiraView.tsx";
import { RelatoriosView } from "./views/RelatoriosView.tsx";
import { SimuladorView } from "./views/SimuladorView.tsx";
import { TesouroDiretoView } from "./views/TesouroDiretoView.tsx";

function AppShell() {
  const [activeModule, setActiveModule] = useState<ModuleId>("dashboard");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [comparatorPreselect, setComparatorPreselect] = useState<string[] | undefined>(undefined);
  const { hideBalances, toggleHideBalances } = useFintechUi();

  const [offers, setOffers] = useState<TesouroTitleOffer[]>([]);
  const [offersMeta, setOffersMeta] = useState<{
    latestDate: string | null;
    fetchedAt: string;
    source: string;
    usingStaleCache: boolean;
  } | null>(null);
  const [macro, setMacro] = useState<MacroIndicators | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMarketData = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    const qs = forceRefresh ? "?refresh=true" : "";
    try {
      const [tdRes, bcbRes] = await Promise.all([
        fetch(`/api/tesouro/offers${qs}`),
        fetch(`/api/bcb/macro${qs}`),
      ]);

      const tdJson = tdRes.ok ? await tdRes.json() : null;
      const bcbJson = bcbRes.ok ? await bcbRes.json() : null;

      if (tdJson?.offers) {
        setOffers(tdJson.offers);
        setOffersMeta({
          latestDate: tdJson.latestDate,
          fetchedAt: tdJson.fetchedAt,
          source: tdJson.source,
          usingStaleCache: Boolean(tdJson.usingStaleCache),
        });
      } else if (!tdRes.ok) {
        const errBody = await tdRes.json().catch(() => ({}));
        setError(errBody.error || "Falha ao carregar Tesouro Direto");
      }

      if (bcbJson && !bcbJson.error) {
        setMacro(bcbJson);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro de comunicação com o servidor local");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchMarketData(false);
  }, [fetchMarketData]);

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeModule)?.label ?? "Dashboard";

  return (
    <div className="flex min-h-screen bg-[#0B1120] text-[#F8FAFC]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#10B981] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-[#0B1120]"
      >
        Ir para o conteúdo principal
      </a>

      <Sidebar
        active={activeModule}
        onSelect={setActiveModule}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        latestTesouroDate={offersMeta?.latestDate}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header Mobile Fixo (< 768px) */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#334155] bg-[#0B1120]/95 px-4 backdrop-blur-md md:hidden print:hidden">
          <BrandLogo variant="compact" />
          <div className="flex items-center gap-2">
            <PWAInstallButton variant="compact" />
            <button
              type="button"
              onClick={toggleHideBalances}
              aria-label={hideBalances ? "Mostrar saldos" : "Ocultar saldos"}
              aria-pressed={hideBalances}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#334155] bg-[#1E293B] text-[#F8FAFC] transition-colors hover:border-[#10B981]"
            >
              {hideBalances ? (
                <EyeOff className="h-5 w-5 text-[#94A3B8]" />
              ) : (
                <Eye className="h-5 w-5 text-[#10B981]" />
              )}
            </button>
            <NotificationBell onOpenAlertsConfig={() => setActiveModule("central_mercado")} />
          </div>
        </header>

        {/* Barra Utilitária Desktop (>= 768px) */}
        <header className="hidden h-14 items-center justify-between gap-6 border-b border-[#334155] bg-[#0B1120]/90 px-6 md:flex print:hidden">
          <div className="flex items-center gap-3 text-xs text-[#94A3B8]">
            <span className="font-['Plus_Jakarta_Sans'] text-sm font-bold text-[#F8FAFC] whitespace-nowrap">
              {activeNavLabel}
            </span>
            {offersMeta?.latestDate && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums whitespace-nowrap">
                  Tesouro Base {fmtDate(offersMeta.latestDate)}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton variant="default" />
            <button
              type="button"
              onClick={toggleHideBalances}
              aria-label={hideBalances ? "Mostrar saldos" : "Ocultar saldos"}
              aria-pressed={hideBalances}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] whitespace-nowrap transition-colors hover:border-[#10B981]"
            >
              {hideBalances ? (
                <EyeOff className="h-4 w-4 text-[#94A3B8]" />
              ) : (
                <Eye className="h-4 w-4 text-[#10B981]" />
              )}
              {hideBalances ? "Saldos Ocultos" : "Ocultar Saldos"}
            </button>
            <NotificationBell onOpenAlertsConfig={() => setActiveModule("central_mercado")} />
          </div>
        </header>

        <main
          id="main-content"
          className="mx-auto w-full max-w-[1440px] flex-1 p-4 pb-24 sm:p-6 md:pb-7 lg:p-7"
        >
          {activeModule === "dashboard" && (
            <DashboardView
              offers={offers}
              offersMeta={offersMeta}
              macro={macro}
              loading={loading}
              error={error}
              onRefreshAll={() => void fetchMarketData(true)}
              onNavigate={setActiveModule}
            />
          )}

          {activeModule === "central_mercado" && (
            <CentralMercadoView offers={offers} macro={macro} onNavigate={setActiveModule} />
          )}

          {activeModule === "tesouro" && (
            <TesouroDiretoView
              offers={offers}
              offersMeta={offersMeta}
              macro={macro}
              onOpenComparator={(keys) => {
                setComparatorPreselect(keys);
                setActiveModule("comparador_titulos");
              }}
            />
          )}

          {activeModule === "comparador_titulos" && (
            <ComparadorTitulosView
              offers={offers}
              offersMeta={offersMeta}
              macro={macro}
              initialSelectedKeys={comparatorPreselect}
            />
          )}

          {activeModule === "historico" && <HistoricoMercadoView macro={macro} />}

          {activeModule === "simulador" && <SimuladorView offers={offers} macro={macro} />}

          {activeModule === "comparacao_rentabilidade" && (
            <ComparacaoRentabilidadeView offers={offers} macro={macro} />
          )}

          {activeModule === "fundos" && <FundosInvestimentoView macro={macro} />}

          {activeModule === "carteira" && (
            <AuthGate
              title="Minha Carteira — Sávio CDI"
              subtitle="Entre com sua conta para consultar ativos, lotes individuais, IR/IOF estimado e backups criptografados."
            >
              <MinhaCarteiraView offers={offers} onRefreshAll={() => fetchMarketData(true)} />
            </AuthGate>
          )}

          {activeModule === "relatorios" && <RelatoriosView offers={offers} macro={macro} />}

          {activeModule === "configuracoes" && (
            <AuthGate
              title="Configurações — Sávio CDI"
              subtitle="Autentique-se para gerenciar parâmetros padrão de mercado e diagnósticos."
            >
              <ConfiguracoesView onRefreshAll={() => fetchMarketData(true)} />
            </AuthGate>
          )}
        </main>
      </div>

      <MobileBottomNav
        active={activeModule}
        menuOpen={mobileMenuOpen}
        onSelect={(id) => {
          setMobileMenuOpen(false);
          setActiveModule(id);
        }}
        onOpenMenu={() => setMobileMenuOpen(true)}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <FintechUiProvider>
        <AppShell />
      </FintechUiProvider>
    </AuthProvider>
  );
}
