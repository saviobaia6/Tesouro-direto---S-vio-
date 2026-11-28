import { Menu } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Sidebar, type ModuleId } from "./components/Sidebar.tsx";
import type { MacroIndicators, TesouroTitleOffer } from "./types/finance.ts";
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

export default function App() {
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
      <Sidebar
        active={activeModule}
        onSelect={setActiveModule}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        latestTesouroDate={offersMeta?.latestDate}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra mobile */}
        <header className="flex items-center justify-between border-b border-[#1E2E4A] bg-[#0D1628] px-4 py-3 lg:hidden print:hidden">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-3 py-1.5 text-xs font-semibold text-[#F1F5F9]"
          >
            <Menu className="h-4 w-4 text-[#3B82F6]" />
            Menu
          </button>
          <span className="font-['Plus_Jakarta_Sans'] text-xs font-bold tracking-wider uppercase text-[#F1F5F9]">
            Radar de Investimentos
          </span>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-5 sm:p-7">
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

          {activeModule === "carteira" && <MinhaCarteiraView offers={offers} />}

          {activeModule === "relatorios" && <RelatoriosView offers={offers} macro={macro} />}

          {activeModule === "configuracoes" && (
            <ConfiguracoesView onRefreshAll={() => fetchMarketData(true)} />
          )}
        </main>
      </div>
    </div>
  );
}
