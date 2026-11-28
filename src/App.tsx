import { Menu } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AuthGate } from "./components/AuthGate.tsx";
import { BrandLogo } from "./components/BrandLogo.tsx";
import { Sidebar, type ModuleId } from "./components/Sidebar.tsx";
import { AuthProvider } from "./context/AuthContext.tsx";
import type { MacroIndicators, TesouroTitleOffer } from "./types/finance.ts";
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

  return (
    <div className="flex min-h-screen bg-[#0A111F] text-[#F1F5F9]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-[#D6A84B] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-[#0A111F]"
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
        {/* Barra mobile */}
        <header className="flex items-center justify-between border-b border-[#1E2E4A] bg-[#0D1628] px-4 py-2.5 lg:hidden print:hidden">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-3.5 py-2 text-xs font-semibold text-[#F1F5F9] hover:border-[#D6A84B]"
            aria-label="Abrir menu de navegação"
          >
            <Menu className="h-4 w-4 text-[#D6A84B]" />
            Menu
          </button>
          <BrandLogo variant="compact" />
        </header>

        <main id="main-content" className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-7">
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
            <TesouroDiretoView offers={offers} offersMeta={offersMeta} />
          )}

          {activeModule === "comparador_titulos" && (
            <ComparadorTitulosView offers={offers} offersMeta={offersMeta} />
          )}

          {activeModule === "historico" && <HistoricoMercadoView macro={macro} />}

          {activeModule === "simulador" && <SimuladorView offers={offers} macro={macro} />}

          {activeModule === "comparacao_rentabilidade" && (
            <ComparacaoRentabilidadeView offers={offers} macro={macro} />
          )}

          {activeModule === "fundos" && <FundosInvestimentoView macro={macro} />}

          {activeModule === "carteira" && (
            <AuthGate
              title="Minha Carteira — SAVIO CDI"
              subtitle="Entre com sua conta para consultar ativos, lotes individuais, IR/IOF estimado e backups criptografados."
            >
              <MinhaCarteiraView offers={offers} />
            </AuthGate>
          )}

          {activeModule === "relatorios" && <RelatoriosView offers={offers} macro={macro} />}

          {activeModule === "configuracoes" && (
            <AuthGate
              title="Configurações — SAVIO CDI"
              subtitle="Autentique-se para gerenciar parâmetros padrão de mercado e diagnósticos."
            >
              <ConfiguracoesView onRefreshAll={() => fetchMarketData(true)} />
            </AuthGate>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
