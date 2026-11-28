import {
  ArrowRight,
  CalendarClock,
  Globe,
  Lock,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useState } from "react";
import { BrandLogo } from "../components/BrandLogo.tsx";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import { RealtimeVerifyPanel } from "../components/RealtimeVerifyPanel.tsx";
import type { ModuleId } from "../components/Sidebar.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import type { MacroIndicators, TesouroTitleOffer } from "../types/finance.ts";
import { brl, fmtDate, num, pct, signedBrl, signedPct } from "../utils/formatters.ts";

interface IndexSeriesItem {
  label: string;
  tipoTitulo: string;
  dataVencimento: string;
  indexador: string;
  points: Array<{
    dataBase: string;
    indiceBase100: number;
    retornoPct: number;
    taxa: number | null;
    pu: number;
  }>;
}

interface DashboardPortfolioSummary {
  totalInvested: number;
  totalEstimatedGross: number;
  totalEstimatedNet: number;
  totalEstimatedTaxAndCustody: number;
  totalEstimatedGainReais: number;
  totalEstimatedGainPct: number;
  weightedAnnualPct: number;
  monthlyEquivalentPct: number;
  cdiReferencePct: number;
  distribution: Array<{ category: string; invested: number; estimated: number; sharePct: number }>;
  byInstitution: Array<{ institution: string; invested: number; estimated: number; sharePct: number }>;
  upcomingMaturities: Array<{
    id: number;
    name: string;
    institution: string;
    maturityDate: string;
    daysRemaining: number;
    estimatedGrossValue: number;
  }>;
  assets: Array<unknown>;
  projectionSeries: Array<{
    mes: number;
    carteiraEstimada: number;
    cdiBenchmark: number;
    capitalAplicado: number;
  }>;
}

interface DashboardViewProps {
  offers: TesouroTitleOffer[];
  offersMeta: {
    latestDate: string | null;
    fetchedAt: string;
    source: string;
    usingStaleCache: boolean;
  } | null;
  macro: MacroIndicators | null;
  loading: boolean;
  error: string | null;
  onRefreshAll: () => void;
  onNavigate: (mod: ModuleId) => void;
}

export function DashboardView({
  offers,
  offersMeta,
  macro,
  loading,
  error,
  onRefreshAll,
  onNavigate,
}: DashboardViewProps) {
  const { authenticated, authFetch } = useAuth();
  const [indexSeries, setIndexSeries] = useState<IndexSeriesItem[]>([]);
  const [indexMeta, setIndexMeta] = useState<{ source: string; fetchedAt: string } | null>(null);
  const [portfolioSummary, setPortfolioSummary] = useState<DashboardPortfolioSummary | null>(null);
  const [showRealtimePanel, setShowRealtimePanel] = useState(false);

  useEffect(() => {
    fetch("/api/tesouro/indexes")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.series) {
          setIndexSeries(d.series);
          setIndexMeta({ source: d.source, fetchedAt: d.fetchedAt });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!authenticated) {
      setPortfolioSummary(null);
      return;
    }
    authFetch("/api/portfolio/summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setPortfolioSummary(d);
      })
      .catch(() => {});
  }, [authenticated, authFetch]);

  const colors = ["#D6A84B", "#22C55E", "#38BDF8", "#F0D48A"];

  const indexChartData: Data[] = indexSeries.map((s, idx) => ({
    type: "scatter",
    mode: "lines",
    name: s.label,
    x: s.points.map((p) => p.dataBase),
    y: s.points.map((p) => p.retornoPct),
    line: { color: colors[idx % colors.length], width: 2.2 },
    hovertemplate: "%{x}<br>" + s.label + ": %{y:.2f}%<extra></extra>",
  }));

  const indexCsvRows = indexSeries.flatMap((s) =>
    s.points.map((p) => [s.label, s.indexador, p.dataBase, p.pu, p.taxa, p.retornoPct])
  );

  const indexerGroups = ["SELIC", "IPCA", "PREFIXADO"];
  const curveTraces: Data[] = indexerGroups
    .map((idxName, idx) => {
      const subset = offers
        .filter((o) => o.indexador === idxName && o.taxaCompraManha !== null)
        .sort((a, b) => a.prazoAnos - b.prazoAnos);
      if (subset.length === 0) return null;
      return {
        type: "scatter",
        mode: "lines+markers",
        name: idxName === "IPCA" ? "IPCA+ (Juro Real)" : idxName,
        x: subset.map((o) => o.prazoAnos),
        y: subset.map((o) => o.taxaCompraManha),
        text: subset.map((o) => `${o.tipoTitulo} (${fmtDate(o.dataVencimento)})`),
        marker: { size: 7, color: colors[idx] },
        line: { width: 2, color: colors[idx] },
        hovertemplate: "%{text}<br>Prazo: %{x:.1f} anos<br>Taxa: %{y:.2f}%<extra></extra>",
      } as Data;
    })
    .filter((t): t is Data => t !== null);

  const curveCsvRows = offers.map((o) => [
    o.tipoTitulo,
    o.indexador,
    o.dataVencimento,
    o.prazoAnos,
    o.taxaCompraManha,
    o.puCompraManha,
    o.puVendaManha,
  ]);

  const highlightOffers = [
    offers.find((o) => o.tipoTitulo === "Tesouro Selic"),
    offers.find((o) => o.tipoTitulo === "Tesouro Prefixado"),
    offers.find((o) => o.tipoTitulo === "Tesouro IPCA+"),
    offers.find((o) => o.tipoTitulo.startsWith("Tesouro Renda+")),
  ].filter((o): o is TesouroTitleOffer => Boolean(o));

  const instChartData: Data[] =
    portfolioSummary && portfolioSummary.byInstitution.length > 0
      ? [
          {
            type: "bar",
            name: "Valor Estimado (R$)",
            x: portfolioSummary.byInstitution.map((i) => i.institution),
            y: portfolioSummary.byInstitution.map((i) => i.estimated),
            marker: { color: "#D6A84B" },
          },
        ]
      : [];

  const titleDistChartData: Data[] =
    portfolioSummary && portfolioSummary.distribution.length > 0
      ? [
          {
            type: "pie",
            hole: 0.55,
            labels: portfolioSummary.distribution.map((d) => d.category),
            values: portfolioSummary.distribution.map((d) => d.invested),
            marker: {
              colors: ["#D6A84B", "#22C55E", "#38BDF8", "#F0D48A", "#A855F7", "#94A3B8"],
            },
            textinfo: "label+percent",
            textfont: { color: "#FFFFFF", size: 12 },
          },
        ]
      : [];

  const portEvoChartData: Data[] =
    portfolioSummary && portfolioSummary.projectionSeries.length > 0
      ? [
          {
            type: "scatter",
            mode: "lines",
            name: "Carteira Estimada",
            x: portfolioSummary.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: portfolioSummary.projectionSeries.map((p) => p.carteiraEstimada),
            line: { color: "#22C55E", width: 2.5 },
          },
          {
            type: "scatter",
            mode: "lines",
            name: `Benchmark CDI (${pct(portfolioSummary.cdiReferencePct)})`,
            x: portfolioSummary.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: portfolioSummary.projectionSeries.map((p) => p.cdiBenchmark),
            line: { color: "#D6A84B", width: 2, dash: "dash" },
          },
          {
            type: "scatter",
            mode: "lines",
            name: "Total Investido",
            x: portfolioSummary.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: portfolioSummary.projectionSeries.map((p) => p.capitalAplicado),
            line: { color: "#94A3B8", width: 1.5, dash: "dot" },
          },
        ]
      : [];

  const isPositiveGain = (portfolioSummary?.totalEstimatedGainReais ?? 0) >= 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#1E2E4A] bg-[#14243D]/70 p-5">
        <div className="space-y-2">
          <BrandLogo variant="horizontal" showSubtitle />
          <div>
            <h1 className="heading-page">Visão Geral do Mercado e Patrimônio</h1>
            <p className="mt-1 text-sm text-[#CBD5E1]">
              Indicadores oficiais do Banco Central, Tesouro Direto em tempo real e inteligência patrimonial.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowRealtimePanel((v) => !v)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-4 py-2 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#D6A84B]"
          >
            <Globe className="h-4 w-4 text-[#22C55E]" />
            {showRealtimePanel ? "Ocultar Verificação Tempo Real" : "Verificar Tempo Real"}
          </button>

          <button
            type="button"
            onClick={onRefreshAll}
            disabled={loading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#D6A84B] px-4 py-2 text-xs font-bold text-[#0A111F] transition-colors hover:bg-[#F0D48A] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Atualizar Fontes Oficiais
          </button>
        </div>
      </div>

      {showRealtimePanel && <RealtimeVerifyPanel autoLoad />}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#F87171]/40 bg-[#DC2626]/15 p-4 text-sm text-[#FCA5A5]"
        >
          {error}
        </div>
      )}

      {offersMeta?.usingStaleCache && (
        <div
          role="status"
          className="rounded-xl border border-[#D6A84B]/50 bg-[#D6A84B]/10 px-4 py-3 text-xs text-[#F0D48A]"
        >
          Aviso: falha temporária na conexão ao Tesouro Transparente; exibindo dados do cache local mais recente.
        </div>
      )}

      {/* Indicadores Oficiais Macro */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="metric-label">Taxa Selic Meta</div>
          <div className="metric-value mt-2 text-3xl text-white">{pct(macro?.selicMeta)}</div>
          <div className="mt-2 font-mono text-xs tabular-nums text-[#94A3B8]">
            BCB SGS 432 · Ref. {fmtDate(macro?.selicMetaDate)}
          </div>
        </div>

        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="metric-label">CDI Anualizado</div>
          <div className="metric-value mt-2 text-3xl text-[#F0D48A]">{pct(macro?.cdiAnualizado)}</div>
          <div className="mt-2 font-mono text-xs tabular-nums text-[#94A3B8]">
            BCB SGS 12 · Ref. {fmtDate(macro?.cdiDate)}
          </div>
        </div>

        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="metric-label">IPCA Acumulado 12m</div>
          <div className="metric-value mt-2 text-3xl text-[#D6A84B]">{pct(macro?.ipca12m)}</div>
          <div className="mt-2 font-mono text-xs tabular-nums text-[#94A3B8]">
            BCB SGS 433 · Ref. {fmtDate(macro?.ipcaDate)}
          </div>
        </div>

        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="metric-label">Títulos Tesouro Vigentes</div>
          <div className="metric-value mt-2 text-3xl text-[#22C55E]">{offers.length}</div>
          <div className="mt-2 font-mono text-xs tabular-nums text-[#94A3B8]">
            Base {fmtDate(offersMeta?.latestDate)} · PTAX {brl(macro?.ptaxVenda)}
          </div>
        </div>
      </div>

      {/* 10 Métricas Reais de Patrimônio da Carteira (sem dados simulados/falsos) */}
      <section aria-label="Indicadores da Carteira" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="heading-section">Painel Patrimonial SAVIO CDI (10 Indicadores Reais)</h2>
          <button
            type="button"
            onClick={() => onNavigate("carteira")}
            className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#F0D48A] hover:underline"
          >
            {authenticated ? "Gerenciar Minha Carteira" : "Entrar para acessar carteira"}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {!authenticated ? (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#D6A84B]/40 bg-[#14243D]/60 p-5">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#D6A84B]" />
              <div>
                <div className="text-sm font-bold text-white">
                  Painel Patrimonial Privado Protegido
                </div>
                <p className="mt-1 text-xs text-[#CBD5E1]">
                  Faça login em sua conta SAVIO CDI para visualizar patrimônio total, rentabilidade mensal/anual, distribuição por instituição e próximos vencimentos reais.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("carteira")}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#D6A84B] px-4 py-2 text-xs font-bold text-[#0A111F] hover:bg-[#F0D48A]"
            >
              Acessar Conta
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
                <div className="metric-label">1. Patrimônio Total</div>
                <div className="metric-value mt-1.5 text-xl text-white">
                  {brl(portfolioSummary?.totalEstimatedGross ?? 0)}
                </div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
                  Líquido: {brl(portfolioSummary?.totalEstimatedNet ?? 0)}
                </div>
              </div>

              <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
                <div className="metric-label">2. Total Investido</div>
                <div className="metric-value mt-1.5 text-xl text-[#F1F5F9]">
                  {brl(portfolioSummary?.totalInvested ?? 0)}
                </div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
                  {portfolioSummary?.assets.length ?? 0} posições ativas
                </div>
              </div>

              <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
                <div className="metric-label">3. Rentab. Acumulada</div>
                <div
                  className={`metric-value mt-1.5 flex items-center gap-1 text-xl ${
                    isPositiveGain ? "text-[#22C55E]" : "text-[#F87171]"
                  }`}
                >
                  {isPositiveGain ? (
                    <TrendingUp className="h-4 w-4 shrink-0" />
                  ) : (
                    <TrendingDown className="h-4 w-4 shrink-0" />
                  )}
                  {signedPct(portfolioSummary?.totalEstimatedGainPct ?? 0)}
                </div>
                <div className="mt-1 text-xs text-[#94A3B8]">
                  {isPositiveGain ? "Variação positiva" : "Variação negativa"}
                </div>
              </div>

              <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
                <div className="metric-label">4. Rentab. Mensal</div>
                <div className="metric-value mt-1.5 text-xl text-[#F0D48A]">
                  {pct(portfolioSummary?.monthlyEquivalentPct ?? 0)} a.m.
                </div>
                <div className="mt-1 text-xs text-[#94A3B8]">Equivalente composta</div>
              </div>

              <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
                <div className="metric-label">5. Rentab. Anual</div>
                <div className="metric-value mt-1.5 text-xl text-[#D6A84B]">
                  {pct(portfolioSummary?.weightedAnnualPct ?? 0)} a.a.
                </div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
                  Ref. CDI: {pct(portfolioSummary?.cdiReferencePct)}
                </div>
              </div>

              <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
                <div className="metric-label">6. Ganhos e Perdas</div>
                <div
                  className={`metric-value mt-1.5 flex items-center gap-1 text-xl ${
                    isPositiveGain ? "text-[#22C55E]" : "text-[#F87171]"
                  }`}
                >
                  {isPositiveGain ? (
                    <TrendingUp className="h-4 w-4 shrink-0" />
                  ) : (
                    <TrendingDown className="h-4 w-4 shrink-0" />
                  )}
                  {signedBrl(portfolioSummary?.totalEstimatedGainReais ?? 0)}
                </div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
                  Tributos est.: {brl(portfolioSummary?.totalEstimatedTaxAndCustody ?? 0)}
                </div>
              </div>
            </div>

            {portfolioSummary && portfolioSummary.assets.length > 0 && (
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <PlotlyChart
                  title="7. Distribuição por Instituição"
                  subtitle="Concentração do patrimônio estimado por corretora ou banco"
                  data={instChartData}
                  height={300}
                  layout={{ yaxis: { title: { text: "Saldo (R$)" }, gridcolor: "#1E2E4A" } }}
                  source="Carteira Privada SQLite"
                />
                <PlotlyChart
                  title="8. Distribuição por Título / Classe"
                  subtitle="Participação proporcional sobre o capital investido"
                  data={titleDistChartData}
                  height={300}
                  layout={{ hovermode: "closest", showlegend: true }}
                  source="Carteira Privada SQLite"
                />
                <PlotlyChart
                  title="9. Evolução Patrimonial (36 Meses × CDI)"
                  subtitle="Projeção baseada nas taxas reais contratadas na carteira"
                  data={portEvoChartData}
                  height={300}
                  layout={{ yaxis: { title: { text: "Patrimônio (R$)" }, gridcolor: "#1E2E4A" } }}
                  source="Carteira Privada SQLite + BCB"
                />

                <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
                  <div className="mb-3 flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-[#D6A84B]" />
                    <h3 className="heading-section text-base font-bold text-[#F1F5F9]">
                      10. Próximos Vencimentos
                    </h3>
                  </div>
                  {portfolioSummary.upcomingMaturities.length === 0 ? (
                    <p className="text-xs text-[#94A3B8]">
                      Nenhum título com data de vencimento futura cadastrada na carteira.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#1E2E4A] text-xs font-semibold text-[#94A3B8] uppercase">
                            <th className="py-2 pr-3">Título</th>
                            <th className="py-2 pr-3">Instituição</th>
                            <th className="py-2 pr-3">Vencimento</th>
                            <th className="py-2 pr-3 text-right">Dias</th>
                            <th className="py-2 text-right">Valor Est.</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E2E4A]/60">
                          {portfolioSummary.upcomingMaturities.map((m) => (
                            <tr key={m.id}>
                              <td className="py-2.5 pr-3 font-medium text-white">{m.name}</td>
                              <td className="py-2.5 pr-3 text-[#CBD5E1]">{m.institution}</td>
                              <td className="py-2.5 pr-3 font-mono tabular-nums text-[#F0D48A]">
                                {fmtDate(m.maturityDate)}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-[#94A3B8]">
                                {m.daysRemaining}d
                              </td>
                              <td className="py-2.5 text-right font-mono font-semibold tabular-nums text-[#22C55E]">
                                {brl(m.estimatedGrossValue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Destaques de Taxas do Dia */}
      {highlightOffers.length > 0 && (
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="heading-section">Taxas Indicativas do Dia no Tesouro Direto</h2>
              <p className="text-xs text-[#94A3B8]">
                Amostra dos principais indexadores com negociação ativa na data-base {fmtDate(offersMeta?.latestDate)}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("tesouro")}
              className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#F0D48A] hover:underline"
            >
              Ver todos os títulos
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1E2E4A] text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
                  <th className="py-2.5 pr-4">Título</th>
                  <th className="py-2.5 pr-4">Indexador</th>
                  <th className="py-2.5 pr-4">Vencimento</th>
                  <th className="py-2.5 pr-4 text-right">Taxa Compra</th>
                  <th className="py-2.5 pr-4 text-right">PU Compra</th>
                  <th className="py-2.5 text-right">Prazo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2E4A]/60">
                {highlightOffers.map((item) => (
                  <tr key={`${item.tipoTitulo}-${item.dataVencimento}`} className="hover:bg-[#14243D]/60">
                    <td className="py-3 pr-4 font-medium text-[#F1F5F9]">{item.tipoTitulo}</td>
                    <td className="py-3 pr-4 text-xs font-semibold text-[#F0D48A]">{item.indexador}</td>
                    <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#CBD5E1]">
                      {fmtDate(item.dataVencimento)}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-xs font-semibold tabular-nums text-[#22C55E]">
                      {item.taxaFormatada}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums text-[#F1F5F9]">
                      {brl(item.puCompraManha)}
                    </td>
                    <td className="py-3 text-right font-mono text-xs tabular-nums text-[#94A3B8]">
                      {num(item.prazoAnos, 1)} anos
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Gráficos de Mercado */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <PlotlyChart
          title="Tesouro Selic × IPCA+ × Prefixado (Retorno Acumulado)"
          subtitle="Variação percentual acumulada no PU de venda oficial nos últimos 2 anos"
          data={indexChartData}
          layout={{ yaxis: { title: { text: "Retorno Acumulado (%)" }, gridcolor: "#1E2E4A" } }}
          source={indexMeta?.source ?? "Tesouro Transparente (CKAN)"}
          updatedAt={indexMeta?.fetchedAt ?? offersMeta?.fetchedAt}
          csvExport={{
            filename: "savio_cdi_comparacao_indexadores_tesouro.csv",
            headers: ["Titulo", "Indexador", "Data Base", "PU Venda", "Taxa (%)", "Retorno Acumulado (%)"],
            rows: indexCsvRows,
          }}
        />

        <PlotlyChart
          title="Estrutura a Termo por Prazo e Indexador"
          subtitle="Relação entre prazo restante (anos) e taxa anual contratada na compra"
          data={curveTraces}
          layout={{
            xaxis: { title: { text: "Prazo Restante (Anos)" }, gridcolor: "#1E2E4A" },
            yaxis: { title: { text: "Taxa Contratada (% a.a.)" }, gridcolor: "#1E2E4A" },
          }}
          source={offersMeta?.source ?? "Tesouro Transparente (CKAN)"}
          updatedAt={offersMeta?.fetchedAt}
          csvExport={{
            filename: "savio_cdi_curva_vencimentos_tesouro.csv",
            headers: ["Titulo", "Indexador", "Vencimento", "Prazo (Anos)", "Taxa Compra (%)", "PU Compra", "PU Venda"],
            rows: curveCsvRows,
          }}
        />
      </div>

      {/* Acessos Rápidos */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="metric-label">Simulador Tributário Completo</div>
          <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">
            Simule aportes com precisão Decimal por lote individual: IOF, IR regressivo, custódia B3, cupons semestrais e ganho real acima do IPCA.
          </p>
          <button
            type="button"
            onClick={() => onNavigate("simulador")}
            className="mt-4 inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#F0D48A] hover:underline"
          >
            Abrir simulador completo
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="metric-label">Fundos de Investimento CVM</div>
          <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">
            Pesquise fundos pelo CNPJ ou classe CVM e analise volatilidade, Sharpe, drawdown e retorno contra o CDI.
          </p>
          <button
            type="button"
            onClick={() => onNavigate("fundos")}
            className="mt-4 inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#F0D48A] hover:underline"
          >
            Analisar fundos CVM
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
