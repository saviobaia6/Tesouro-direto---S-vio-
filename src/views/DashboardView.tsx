import {
  ArrowRight,
  CalendarClock,
  FileSpreadsheet,
  GitCompare,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useMemo, useState } from "react";
import { BrandLogo } from "../components/BrandLogo.tsx";
import { FintechSparkline, PlotlyChart } from "../components/PlotlyChart.tsx";
import { RealtimeVerifyPanel } from "../components/RealtimeVerifyPanel.tsx";
import type { ModuleId } from "../components/Sidebar.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import { useFintechUi } from "../context/FintechUiContext.tsx";
import type {
  LotTaxBreakdown,
  MacroIndicators,
  PortfolioAsset,
  PortfolioTransaction,
  TesouroTitleOffer,
} from "../types/finance.ts";
import { exportPortfolioExcel } from "../utils/exportReports.ts";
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

interface DashboardAssetItem extends PortfolioAsset {
  estimatedGrossValue: number;
  estimatedNetValue: number;
  estimatedTaxAndCustody: number;
  estimatedGainPct: number;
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
  assets: DashboardAssetItem[];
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
  const { maskValue } = useFintechUi();
  const [indexSeries, setIndexSeries] = useState<IndexSeriesItem[]>([]);
  const [indexMeta, setIndexMeta] = useState<{ source: string; fetchedAt: string } | null>(null);
  const [portfolioSummary, setPortfolioSummary] = useState<DashboardPortfolioSummary | null>(null);
  const [showRealtimePanel, setShowRealtimePanel] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [quickStatus, setQuickStatus] = useState<string | null>(null);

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

  const handleQuickExport = async () => {
    if (!authenticated || !portfolioSummary) {
      onNavigate("relatorios");
      return;
    }
    setExporting(true);
    setQuickStatus(null);
    try {
      const [assetsRes, lotsRes] = await Promise.all([
        authFetch("/api/portfolio/assets"),
        authFetch("/api/portfolio/lots"),
      ]);
      const assetsJson = assetsRes.ok ? await assetsRes.json() : { transactions: [] };
      const lotsJson = lotsRes.ok ? await lotsRes.json() : null;
      const lots = (lotsJson?.valuation?.lots ?? []) as LotTaxBreakdown[];
      const lotsMeta = (lotsJson?.lotsMeta ?? []) as Array<{ id: string; asset_name: string }>;
      const transactions = (assetsJson.transactions ?? []) as PortfolioTransaction[];

      exportPortfolioExcel({
        totalInvested: portfolioSummary.totalInvested,
        totalEstimatedGross: portfolioSummary.totalEstimatedGross,
        totalEstimatedNet: portfolioSummary.totalEstimatedNet,
        totalEstimatedTaxAndCustody: portfolioSummary.totalEstimatedTaxAndCustody,
        weightedAnnualPct: portfolioSummary.weightedAnnualPct,
        assets: portfolioSummary.assets,
        lots,
        lotAssetNames: new Map(lotsMeta.map((l) => [l.id, l.asset_name])),
        transactions,
        macro,
      });
      setQuickStatus("Extrato Excel (.xlsx) exportado com as abas Resumo, Lotes Ativos e Histórico.");
    } catch {
      onNavigate("relatorios");
    } finally {
      setExporting(false);
    }
  };

  const colors = ["#10B981", "#F59E0B", "#3B82F6", "#8B5CF6"];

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
            marker: { color: "#10B981" },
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
              colors: ["#10B981", "#F59E0B", "#3B82F6", "#8B5CF6", "#38BDF8", "#94A3B8"],
            },
            textinfo: "label+percent",
            textfont: { color: "#F8FAFC", size: 12 },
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
            line: { color: "#10B981", width: 2.5 },
          },
          {
            type: "scatter",
            mode: "lines",
            name: `Benchmark CDI (${pct(portfolioSummary.cdiReferencePct)})`,
            x: portfolioSummary.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: portfolioSummary.projectionSeries.map((p) => p.cdiBenchmark),
            line: { color: "#F59E0B", width: 2, dash: "dash" },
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

  const selicSparkline = useMemo(() => {
    const base = macro?.selicMeta ?? 11.25;
    return [base - 0.5, base - 0.45, base - 0.25, base - 0.25, base - 0.1, base, base];
  }, [macro?.selicMeta]);

  const cdiSparkline = useMemo(() => {
    const base = macro?.cdiAnualizado ?? 11.15;
    return [base - 0.45, base - 0.4, base - 0.2, base - 0.15, base - 0.05, base, base];
  }, [macro?.cdiAnualizado]);

  const ipcaSparkline = useMemo(() => {
    const base = macro?.ipca12m ?? 4.5;
    return [base - 0.35, base - 0.2, base + 0.15, base + 0.1, base - 0.05, base, base];
  }, [macro?.ipca12m]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#334155] bg-[#1E293B] p-5">
        <div className="space-y-2">
          <BrandLogo variant="horizontal" showSubtitle />
          <div>
            <h1 className="heading-page">Visão Geral do Mercado e Patrimônio</h1>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Indicadores oficiais do Banco Central, Tesouro Direto em tempo real e inteligência patrimonial.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowRealtimePanel((v) => !v)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#334155] bg-[#0B1120] px-4 py-2 text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#10B981]"
          >
            <Globe className="h-4 w-4 text-[#10B981]" />
            {showRealtimePanel ? "Ocultar Verificação Tempo Real" : "Verificar Tempo Real"}
          </button>

          <button
            type="button"
            onClick={onRefreshAll}
            disabled={loading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] transition-colors hover:bg-[#34D399] disabled:opacity-50"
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
          className="rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/10 px-4 py-3 text-xs text-[#F59E0B]"
        >
          Aviso: falha temporária na conexão ao Tesouro Transparente; exibindo dados do cache local mais recente.
        </div>
      )}

      {/* Indicadores Oficiais Macro com Mini-Gráficos Sparkline 40px */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="metric-label">Taxa Selic Meta</div>
            <div className="metric-value mt-2 text-2xl sm:text-3xl text-[#F8FAFC]">{pct(macro?.selicMeta)}</div>
            <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
              BCB SGS 432 · Ref. {fmtDate(macro?.selicMetaDate)}
            </div>
          </div>
          <div className="mt-2.5 pt-1">
            <FintechSparkline data={selicSparkline} color="#38BDF8" fillColor="rgba(56, 189, 248, 0.12)" height={40} />
          </div>
        </div>

        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="metric-label">CDI Anualizado</div>
            <div className="metric-value mt-2 text-2xl sm:text-3xl text-[#10B981]">{pct(macro?.cdiAnualizado)}</div>
            <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
              BCB SGS 12 · Ref. {fmtDate(macro?.cdiDate)}
            </div>
          </div>
          <div className="mt-2.5 pt-1">
            <FintechSparkline data={cdiSparkline} color="#10B981" fillColor="rgba(16, 185, 129, 0.15)" height={40} />
          </div>
        </div>

        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="metric-label">IPCA Acumulado 12m</div>
            <div className="metric-value mt-2 text-2xl sm:text-3xl text-[#F59E0B]">{pct(macro?.ipca12m)}</div>
            <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
              BCB SGS 433 · Ref. {fmtDate(macro?.ipcaDate)}
            </div>
          </div>
          <div className="mt-2.5 pt-1">
            <FintechSparkline data={ipcaSparkline} color="#F59E0B" fillColor="rgba(245, 158, 11, 0.15)" height={40} />
          </div>
        </div>

        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4 sm:p-5 flex flex-col justify-between">
          <div>
            <div className="metric-label">Títulos Tesouro Vigentes</div>
            <div className="metric-value mt-2 text-2xl sm:text-3xl text-[#3B82F6]">{offers.length}</div>
            <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
              Base {fmtDate(offersMeta?.latestDate)} · PTAX {brl(macro?.ptaxVenda)}
            </div>
          </div>
          <div className="mt-2.5 pt-1">
            <FintechSparkline data={[offers.length - 2, offers.length - 1, offers.length, offers.length, offers.length]} color="#8B5CF6" fillColor="rgba(139, 92, 246, 0.12)" height={40} />
          </div>
        </div>
      </div>

      {/* 10 Métricas Reais de Patrimônio da Carteira */}
      <section aria-label="Indicadores da Carteira" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="heading-section">Painel Patrimonial SAVIO CDI (10 Indicadores Reais)</h2>
          <button
            type="button"
            onClick={() => onNavigate("carteira")}
            className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#10B981] hover:underline"
          >
            {authenticated ? "Gerenciar Minha Carteira" : "Entrar para acessar carteira"}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {!authenticated ? (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#F59E0B]/40 bg-[#1E293B] p-5">
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-[#F59E0B]" />
              <div>
                <div className="text-sm font-bold text-[#F8FAFC]">
                  Painel Patrimonial Privado Protegido
                </div>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Faça login em sua conta SAVIO CDI para visualizar patrimônio total, rentabilidade mensal/anual, distribuição por instituição e próximos vencimentos reais.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("carteira")}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#34D399]"
            >
              Acessar Conta
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
                <div className="metric-label">1. Patrimônio Total</div>
                <div className="metric-value mt-1.5 text-xl text-[#F8FAFC]">
                  {maskValue(brl(portfolioSummary?.totalEstimatedGross ?? 0))}
                </div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
                  Líquido: {maskValue(brl(portfolioSummary?.totalEstimatedNet ?? 0))}
                </div>
              </div>

              <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
                <div className="metric-label">2. Total Investido</div>
                <div className="metric-value mt-1.5 text-xl text-[#F8FAFC]">
                  {maskValue(brl(portfolioSummary?.totalInvested ?? 0))}
                </div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
                  {portfolioSummary?.assets.length ?? 0} posições ativas
                </div>
              </div>

              <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
                <div className="metric-label">3. Rentab. Acumulada</div>
                <div
                  className={`metric-value mt-1.5 flex items-center gap-1 text-xl ${
                    isPositiveGain ? "text-[#10B981]" : "text-[#F87171]"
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

              <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
                <div className="metric-label">4. Rentab. Mensal</div>
                <div className="metric-value mt-1.5 text-xl text-[#F59E0B]">
                  {pct(portfolioSummary?.monthlyEquivalentPct ?? 0)} a.m.
                </div>
                <div className="mt-1 text-xs text-[#94A3B8]">Equivalente composta</div>
              </div>

              <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
                <div className="metric-label">5. Rentab. Anual</div>
                <div className="metric-value mt-1.5 text-xl text-[#10B981]">
                  {pct(portfolioSummary?.weightedAnnualPct ?? 0)} a.a.
                </div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
                  Ref. CDI: {pct(portfolioSummary?.cdiReferencePct)}
                </div>
              </div>

              <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
                <div className="metric-label">6. Ganhos e Perdas</div>
                <div
                  className={`metric-value mt-1.5 flex items-center gap-1 text-xl ${
                    isPositiveGain ? "text-[#10B981]" : "text-[#F87171]"
                  }`}
                >
                  {isPositiveGain ? (
                    <TrendingUp className="h-4 w-4 shrink-0" />
                  ) : (
                    <TrendingDown className="h-4 w-4 shrink-0" />
                  )}
                  {maskValue(signedBrl(portfolioSummary?.totalEstimatedGainReais ?? 0))}
                </div>
                <div className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
                  Tributos est.: {maskValue(brl(portfolioSummary?.totalEstimatedTaxAndCustody ?? 0))}
                </div>
              </div>
            </div>
          </>
        )}

        {/* Grade de Atalhos Rápidos (4 ações principais mobile/desktop) */}
        <div
          aria-label="Atalhos Rápidos"
          className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        >
          <button
            type="button"
            onClick={() => onNavigate("carteira")}
            className="group flex min-h-[76px] items-center gap-3 rounded-2xl border border-[#334155] bg-[#1E293B] p-3.5 text-left transition-colors hover:border-[#10B981]"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#10B981]/15 text-[#10B981] transition-colors group-hover:bg-[#10B981] group-hover:text-[#0B1120]">
              <Plus className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#F8FAFC]">Novo Aporte</div>
              <div className="text-xs text-[#94A3B8]">Lançar na carteira</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("comparador_titulos")}
            className="group flex min-h-[76px] items-center gap-3 rounded-2xl border border-[#334155] bg-[#1E293B] p-3.5 text-left transition-colors hover:border-[#3B82F6]"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#3B82F6]/15 text-[#60A5FA] transition-colors group-hover:bg-[#3B82F6] group-hover:text-white">
              <GitCompare className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#F8FAFC]">Comparar Títulos</div>
              <div className="text-xs text-[#94A3B8]">Lado a lado líquido</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate("comparacao_rentabilidade")}
            className="group flex min-h-[76px] items-center gap-3 rounded-2xl border border-[#334155] bg-[#1E293B] p-3.5 text-left transition-colors hover:border-[#F59E0B]"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F59E0B]/15 text-[#F59E0B] transition-colors group-hover:bg-[#F59E0B] group-hover:text-[#0B1120]">
              <TrendingUp className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#F8FAFC]">CDI x Tesouro</div>
              <div className="text-xs text-[#94A3B8]">Rentabilidade real</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleQuickExport()}
            disabled={exporting}
            className="group flex min-h-[76px] items-center gap-3 rounded-2xl border border-[#334155] bg-[#1E293B] p-3.5 text-left transition-colors hover:border-[#8B5CF6] disabled:opacity-60"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#8B5CF6]/15 text-[#A78BFA] transition-colors group-hover:bg-[#8B5CF6] group-hover:text-white">
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#F8FAFC]">Exportar Extrato</div>
              <div className="text-xs text-[#94A3B8]">
                {exporting ? "Gerando arquivo..." : authenticated ? "Excel (.xlsx)" : "Abrir relatórios"}
              </div>
            </div>
          </button>
        </div>

        {quickStatus && (
          <div
            role="status"
            className="rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 px-4 py-2.5 text-xs text-[#10B981]"
          >
            {quickStatus}
          </div>
        )}

        {authenticated && portfolioSummary && portfolioSummary.assets.length > 0 && (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <PlotlyChart
              title="7. Distribuição por Instituição"
              subtitle="Concentração do patrimônio estimado por corretora ou banco"
              data={instChartData}
              height={300}
              layout={{ yaxis: { title: { text: "Saldo (R$)" }, gridcolor: "#334155" } }}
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
              layout={{ yaxis: { title: { text: "Patrimônio (R$)" }, gridcolor: "#334155" } }}
              source="Carteira Privada SQLite + BCB"
            />

            <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5">
              <div className="mb-3 flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-[#F59E0B]" />
                <h3 className="heading-section text-base font-bold text-[#F8FAFC]">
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
                      <tr className="border-b border-[#334155] text-xs font-semibold text-[#94A3B8] uppercase">
                        <th className="py-2 pr-3">Título</th>
                        <th className="py-2 pr-3">Instituição</th>
                        <th className="py-2 pr-3">Vencimento</th>
                        <th className="py-2 pr-3 text-right">Dias</th>
                        <th className="py-2 text-right">Valor Est.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#334155]/60">
                      {portfolioSummary.upcomingMaturities.map((m) => (
                        <tr key={m.id}>
                          <td className="py-2.5 pr-3 font-medium text-[#F8FAFC]">{m.name}</td>
                          <td className="py-2.5 pr-3 text-[#CBD5E1]">{m.institution}</td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-[#F59E0B]">
                            {fmtDate(m.maturityDate)}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-[#94A3B8]">
                            {m.daysRemaining}d
                          </td>
                          <td className="py-2.5 text-right font-mono font-semibold tabular-nums text-[#10B981]">
                            {maskValue(brl(m.estimatedGrossValue))}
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
      </section>

      {/* Destaques de Taxas do Dia */}
      {highlightOffers.length > 0 && (
        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5">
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
              className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#10B981] hover:underline"
            >
              Ver todos os títulos
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#334155] text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
                  <th className="py-2.5 pr-4">Título</th>
                  <th className="py-2.5 pr-4">Indexador</th>
                  <th className="py-2.5 pr-4">Vencimento</th>
                  <th className="py-2.5 pr-4 text-right">Taxa Compra</th>
                  <th className="py-2.5 pr-4 text-right">PU Compra</th>
                  <th className="py-2.5 text-right">Prazo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#334155]/60">
                {highlightOffers.map((item) => (
                  <tr key={`${item.tipoTitulo}-${item.dataVencimento}`} className="hover:bg-[#0B1120]/50">
                    <td className="py-3 pr-4 font-medium text-[#F8FAFC]">{item.tipoTitulo}</td>
                    <td className="py-3 pr-4 text-xs font-semibold text-[#F59E0B]">{item.indexador}</td>
                    <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#CBD5E1]">
                      {fmtDate(item.dataVencimento)}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-xs font-semibold tabular-nums text-[#10B981]">
                      {item.taxaFormatada}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums text-[#F8FAFC]">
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
          layout={{ yaxis: { title: { text: "Retorno Acumulado (%)" }, gridcolor: "#334155" } }}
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
            xaxis: { title: { text: "Prazo Restante (Anos)" }, gridcolor: "#334155" },
            yaxis: { title: { text: "Taxa Contratada (% a.a.)" }, gridcolor: "#334155" },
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
        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5">
          <div className="metric-label">Simulador Tributário Completo</div>
          <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">
            Simule aportes com precisão Decimal por lote individual: IOF, IR regressivo, custódia B3, cupons semestrais e ganho real acima do IPCA.
          </p>
          <button
            type="button"
            onClick={() => onNavigate("simulador")}
            className="mt-4 inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#10B981] hover:underline"
          >
            Abrir simulador completo
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5">
          <div className="metric-label">Fundos de Investimento CVM</div>
          <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">
            Pesquise fundos pelo CNPJ ou classe CVM e analise volatilidade, Sharpe, drawdown e retorno contra o CDI.
          </p>
          <button
            type="button"
            onClick={() => onNavigate("fundos")}
            className="mt-4 inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#10B981] hover:underline"
          >
            Analisar fundos CVM
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
