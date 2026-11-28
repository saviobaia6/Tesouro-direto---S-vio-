import { ArrowRight, Globe, RefreshCw } from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import { RealtimeVerifyPanel } from "../components/RealtimeVerifyPanel.tsx";
import type { ModuleId } from "../components/Sidebar.tsx";
import type { MacroIndicators, TesouroTitleOffer } from "../types/finance.ts";
import { brl, fmtDate, num, pct, signedPct } from "../utils/formatters.ts";

interface IndexSeriesItem {
  label: string;
  tipoTitulo: string;
  dataVencimento: string;
  indexador: string;
  points: Array<{ dataBase: string; indiceBase100: number; retornoPct: number; taxa: number | null; pu: number }>;
}

interface DashboardViewProps {
  offers: TesouroTitleOffer[];
  offersMeta: { latestDate: string | null; fetchedAt: string; source: string; usingStaleCache: boolean } | null;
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
  const [indexSeries, setIndexSeries] = useState<IndexSeriesItem[]>([]);
  const [indexMeta, setIndexMeta] = useState<{ source: string; fetchedAt: string } | null>(null);
  const [portfolioSummary, setPortfolioSummary] = useState<{
    totalInvested: number;
    totalEstimatedGross: number;
    totalEstimatedGainPct: number;
    assets: Array<unknown>;
  } | null>(null);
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

    fetch("/api/portfolio/summary")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setPortfolioSummary(d);
      })
      .catch(() => {});
  }, []);

  const colors = ["#3B82F6", "#10B981", "#F59E0B", "#A855F7"];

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

  // Agrupamento por indexador para curva de vencimentos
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Visão Geral do Mercado
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Indicadores oficiais do Banco Central e títulos vigentes do Tesouro Direto em tempo real.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowRealtimePanel((v) => !v)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-4 py-2 text-xs font-semibold text-[#CBD5E1] transition-colors hover:border-[#2563EB] hover:text-white"
          >
            <Globe className="h-3.5 w-3.5 text-[#10B981]" />
            {showRealtimePanel ? "Ocultar Verificação Tempo Real" : "Verificar Tempo Real (Internet)"}
          </button>

          <button
            type="button"
            onClick={onRefreshAll}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-4 py-2 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#2563EB] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#3B82F6] ${loading ? "animate-spin" : ""}`} />
            Atualizar Dados Oficiais
          </button>
        </div>
      </div>

      {showRealtimePanel && <RealtimeVerifyPanel autoLoad />}

      {error && (
        <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]">
          {error}
        </div>
      )}

      {offersMeta?.usingStaleCache && (
        <div className="rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-3 text-xs text-[#FCD34D]">
          Aviso: falha temporária na conexão ao Tesouro Transparente; exibindo dados do cache local mais recente.
        </div>
      )}

      {/* 4 KPI Cards Principais */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
            Taxa Selic Meta
          </div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-[#F1F5F9]">
            {pct(macro?.selicMeta)}
          </div>
          <div className="mt-2 text-xs text-[#64748B]">
            BCB SGS 432 · Ref. {fmtDate(macro?.selicMetaDate)}
          </div>
        </div>

        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
            CDI Anualizado
          </div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-[#3B82F6]">
            {pct(macro?.cdiAnualizado)}
          </div>
          <div className="mt-2 text-xs text-[#64748B]">
            BCB SGS 12 · Ref. {fmtDate(macro?.cdiDate)}
          </div>
        </div>

        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
            IPCA Acumulado 12m
          </div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-[#F59E0B]">
            {pct(macro?.ipca12m)}
          </div>
          <div className="mt-2 text-xs text-[#64748B]">
            BCB SGS 433 · Ref. {fmtDate(macro?.ipcaDate)}
          </div>
        </div>

        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
            Títulos Tesouro Vigentes
          </div>
          <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-[#10B981]">
            {offers.length}
          </div>
          <div className="mt-2 text-xs text-[#64748B]">
            Cotação base {fmtDate(offersMeta?.latestDate)} · Dólar {brl(macro?.ptaxVenda)}
          </div>
        </div>
      </div>

      {/* Destaques de Taxas do Dia */}
      {highlightOffers.length > 0 && (
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-['Plus_Jakarta_Sans'] text-base font-semibold text-[#F1F5F9]">
                Taxas Indicativas do Dia no Tesouro Direto
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Amostra dos principais indexadores com negociação ativa na data-base {fmtDate(offersMeta?.latestDate)}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("tesouro")}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3B82F6] hover:text-[#60A5FA]"
            >
              Ver todos os títulos
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#1E2E4A] text-[11px] font-semibold tracking-wider text-[#94A3B8] uppercase">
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
                  <tr key={`${item.tipoTitulo}-${item.dataVencimento}`} className="hover:bg-[#17243E]/60">
                    <td className="py-3 pr-4 font-medium text-[#F1F5F9]">{item.tipoTitulo}</td>
                    <td className="py-3 pr-4 text-xs font-semibold text-[#3B82F6]">{item.indexador}</td>
                    <td className="py-3 pr-4 font-mono text-xs tabular-nums text-[#CBD5E1]">
                      {fmtDate(item.dataVencimento)}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-xs font-semibold tabular-nums text-[#10B981]">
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

      {/* Gráficos principais do Dashboard */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <PlotlyChart
          title="Tesouro Selic × IPCA+ × Prefixado (Retorno Acumulado)"
          subtitle="Variação percentual acumulada no PU de venda oficial nos últimos 2 anos"
          data={indexChartData}
          layout={{ yaxis: { title: { text: "Retorno Acumulado (%)" }, gridcolor: "#1E2E4A" } }}
          source={indexMeta?.source ?? "Tesouro Transparente (CKAN)"}
          updatedAt={indexMeta?.fetchedAt ?? offersMeta?.fetchedAt}
          csvExport={{
            filename: "comparacao_indexadores_tesouro.csv",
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
            filename: "curva_vencimentos_tesouro.csv",
            headers: ["Titulo", "Indexador", "Vencimento", "Prazo (Anos)", "Taxa Compra (%)", "PU Compra", "PU Venda"],
            rows: curveCsvRows,
          }}
        />
      </div>

      {/* Resumo rápido da Carteira & Acessos */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
            Minha Carteira (SQLite)
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#F1F5F9]">
            {portfolioSummary ? brl(portfolioSummary.totalEstimatedGross) : "R$ 0,00"}
          </div>
          <div className="mt-1 flex items-center justify-between text-xs text-[#94A3B8]">
            <span>{portfolioSummary?.assets.length ?? 0} ativos cadastrados</span>
            {portfolioSummary && portfolioSummary.assets.length > 0 && (
              <span
                className={`font-mono font-semibold ${
                  portfolioSummary.totalEstimatedGainPct >= 0 ? "text-[#10B981]" : "text-[#EF4444]"
                }`}
              >
                {signedPct(portfolioSummary.totalEstimatedGainPct)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate("carteira")}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#3B82F6] hover:text-[#60A5FA]"
          >
            Gerenciar carteira
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
            Simulador de Investimentos
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">
            Simule aportes de R$ 1 mil a R$ 50 mil com IOF, IR regressivo, custódia B3 e ganho real acima da inflação.
          </p>
          <button
            type="button"
            onClick={() => onNavigate("simulador")}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#3B82F6] hover:text-[#60A5FA]"
          >
            Abrir simulador completo
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5">
          <div className="text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
            Fundos de Investimento CVM
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">
            Pesquise fundos pelo CNPJ ou classe CVM e analise volatilidade, Sharpe, drawdown e retorno contra o CDI.
          </p>
          <button
            type="button"
            onClick={() => onNavigate("fundos")}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#3B82F6] hover:text-[#60A5FA]"
          >
            Analisar fundos CVM
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
