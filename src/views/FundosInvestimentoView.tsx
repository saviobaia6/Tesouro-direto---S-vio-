import { Plus, Search, X } from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import type { CvmFundAnalytics, CvmFundCadastro, MacroIndicators } from "../types/finance.ts";
import { brlCompact, num, pct, signedPct } from "../utils/formatters.ts";

interface FundosInvestimentoViewProps {
  macro: MacroIndicators | null;
}

const COLORS = ["#3B82F6", "#10B981", "#F59E0B", "#A855F7", "#EC4899", "#06B6D4"];

export function FundosInvestimentoView({ macro }: FundosInvestimentoViewProps) {
  const [classes, setClasses] = useState<string[]>([]);
  const [selectedClass, setSelectedClass] = useState<string>("Todas");
  const [query, setQuery] = useState<string>("");
  const [searchResults, setSearchResults] = useState<CvmFundCadastro[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedCnpjs, setSelectedCnpjs] = useState<string[]>([]);
  const [meses, setMeses] = useState<number>(6);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [analysisData, setAnalysisData] = useState<{
    analytics: CvmFundAnalytics[];
    series: Array<{
      cnpj: string;
      nome: string;
      classe: string;
      points: Array<{ date: string; cota: number; base100: number; drawdownPct: number }>;
      monthlyReturns: Array<{ month: string; returnPct: number }>;
    }>;
    cdiComparison: Array<{ date: string; base100: number }>;
    source: string;
    fetchedAt: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/cvm/classes")
      .then((r) => r.json())
      .then((d) => {
        if (d.classes) setClasses(d.classes);
      })
      .catch(() => {});
  }, []);

  const handleSearch = async (initialLoad = false) => {
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(
        `/api/cvm/search?q=${encodeURIComponent(query)}&classe=${encodeURIComponent(
          selectedClass === "Todas" ? "" : selectedClass
        )}&limit=25`
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Erro ao consultar cadastro CVM");
      setSearchResults(json.funds ?? []);
      if (initialLoad && json.funds?.length >= 2 && selectedCnpjs.length === 0) {
        setSelectedCnpjs([json.funds[0].cnpj, json.funds[1].cnpj]);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Erro ao buscar fundos");
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    void handleSearch(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleCnpj = (cnpj: string) => {
    setSelectedCnpjs((prev) =>
      prev.includes(cnpj) ? prev.filter((c) => c !== cnpj) : prev.length < 6 ? [...prev, cnpj] : prev
    );
  };

  const runAnalysis = async (forceRefresh = false) => {
    if (selectedCnpjs.length === 0) return;
    setAnalyzing(true);
    setAnalyzeError(null);
    try {
      const res = await fetch("/api/cvm/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cnpjs: selectedCnpjs, meses, refresh: forceRefresh }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Erro ao analisar informes diários CVM");
      setAnalysisData(json);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : "Erro na análise CVM");
    } finally {
      setAnalyzing(false);
    }
  };

  const base100Traces: Data[] = analysisData
    ? [
        ...analysisData.series.map((s, idx) => ({
          type: "scatter" as const,
          mode: "lines" as const,
          name: s.nome.slice(0, 32),
          x: s.points.map((p) => p.date),
          y: s.points.map((p) => p.base100),
          line: { color: COLORS[idx % COLORS.length], width: 2.2 },
        })),
        ...(analysisData.cdiComparison.length > 0
          ? [
              {
                type: "scatter" as const,
                mode: "lines" as const,
                name: "Benchmark CDI (BCB)",
                x: analysisData.cdiComparison.map((c) => c.date),
                y: analysisData.cdiComparison.map((c) => c.base100),
                line: { color: "#94A3B8", width: 2, dash: "dash" as const },
              },
            ]
          : []),
      ]
    : [];

  const riskReturnData: Data[] = analysisData
    ? [
        {
          type: "scatter",
          mode: "text+markers",
          name: "Fundos CVM",
          x: analysisData.analytics.map((a) => a.volatilidadeAnualPct),
          y: analysisData.analytics.map((a) => a.retornoAnualizadoPct),
          text: analysisData.analytics.map((a) => a.nome.slice(0, 18)),
          textposition: "top center",
          textfont: { color: "#CBD5E1", size: 12 },
          marker: {
            size: 12,
            color: analysisData.analytics.map((_, i) => COLORS[i % COLORS.length]),
          },
        },
        ...(macro?.cdiAnualizado
          ? [
              {
                type: "scatter" as const,
                mode: "text+markers" as const,
                name: "CDI Referência",
                x: [0.1],
                y: [macro.cdiAnualizado],
                text: ["CDI"],
                textposition: "top right" as const,
                textfont: { color: "#4ADE80", size: 12 },
                marker: { size: 12, color: "#4ADE80", symbol: "diamond" as const },
              },
            ]
          : []),
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F1F5F9]">
          Fundos de Investimento (Dados Abertos CVM)
        </h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Pesquisa cadastral oficial (`cad_fi.csv`), análise de cotas diárias (`inf_diario_fi`), volatilidade, Sharpe e comparação com CDI.
        </p>
      </div>

      {/* Filtro e Busca CVM */}
      <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-5 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[200px]">
            <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">Classe CVM</label>
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F1F5F9]"
            >
              <option value="Todas">Todas as Classes</option>
              {classes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-[260px] flex-1">
            <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
              Buscar por Nome, CNPJ ou Gestor
            </label>
            <div className="relative">
              <Search className="absolute top-3 left-3 h-3.5 w-3.5 text-[#94A3B8]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void handleSearch(false)}
                placeholder="Ex.: Tesouro Selic, BTG, Itaú, 00.000.000/0001..."
                className="min-h-[44px] w-full rounded-lg border border-[#334155] bg-[#0B1120] py-2 pr-3 pl-8 text-xs text-[#F1F5F9] placeholder-[#94A3B8]"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleSearch(false)}
            disabled={searching}
            className="min-h-[44px] rounded-lg border border-[#334155] bg-[#0B1120] px-4 py-2 text-xs font-semibold text-[#F1F5F9] hover:border-[#10B981]"
          >
            {searching ? "Buscando..." : "Pesquisar Cadastro CVM"}
          </button>
        </div>

        {searchError && (
          <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
            {searchError}
          </div>
        )}

        {/* Fundos Selecionados + Botão Analisar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#334155] pt-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-[#94A3B8]">
              Selecionados ({selectedCnpjs.length}/6):
            </span>
            {selectedCnpjs.map((cnpj) => (
              <button
                key={cnpj}
                type="button"
                onClick={() => toggleCnpj(cnpj)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded border border-[#10B981]/50 bg-[#1E293B] px-2.5 py-1 font-mono text-xs text-[#10B981]"
              >
                {cnpj}
                <X className="h-3.5 w-3.5 text-[#CBD5E1]" />
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={meses}
              onChange={(e) => setMeses(Number(e.target.value))}
              className="min-h-[44px] rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-1.5 text-xs text-[#F1F5F9]"
            >
              <option value={3}>Últimos 3 meses</option>
              <option value={6}>Últimos 6 meses</option>
              <option value={12}>Últimos 12 meses</option>
            </select>
            <button
              type="button"
              onClick={() => void runAnalysis(false)}
              disabled={analyzing || selectedCnpjs.length === 0}
              className="min-h-[44px] rounded-lg bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0A111F] hover:bg-[#10B981] disabled:opacity-50"
            >
              {analyzing ? "Processando ZIPs CVM..." : "Analisar Cotas Diárias"}
            </button>
          </div>
        </div>

        {/* Lista de Resultados Cadastrais */}
        <div className="max-h-64 overflow-y-auto rounded-lg border border-[#334155]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold text-[#94A3B8] uppercase">
                <th className="px-3 py-2">CNPJ</th>
                <th className="px-3 py-2">Denominação Social</th>
                <th className="px-3 py-2">Classe</th>
                <th className="px-3 py-2 text-right">Patrimônio Líq.</th>
                <th className="px-3 py-2 text-right">Taxa Adm</th>
                <th className="px-3 py-2 text-right">Selecionar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#334155]/60">
              {searchResults.map((f) => {
                const isSel = selectedCnpjs.includes(f.cnpj);
                return (
                  <tr key={f.cnpj} className="hover:bg-[#0B1120]/50">
                    <td className="px-3 py-2 font-mono text-xs tabular-nums text-[#94A3B8]">{f.cnpj}</td>
                    <td className="px-3 py-2 font-medium text-[#F1F5F9]">{f.denominacaoSocial}</td>
                    <td className="px-3 py-2 text-[#CBD5E1]">{f.classe}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                      {brlCompact(f.patrimonioLiquido)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#94A3B8]">
                      {f.taxaAdm !== null ? pct(f.taxaAdm) : "—"}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => toggleCnpj(f.cnpj)}
                        className={`inline-flex min-h-[38px] items-center gap-1 rounded px-3 py-1.5 text-xs font-semibold ${
                          isSel
                            ? "bg-[#22C55E]/20 text-[#4ADE80]"
                            : "bg-[#1E293B] text-[#10B981] hover:bg-[#10B981] hover:text-[#0A111F]"
                        }`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {isSel ? "Incluído" : "Adicionar"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {analyzeError && (
        <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]">
          {analyzeError}
        </div>
      )}

      {analysisData && (
        <>
          <div className="rounded-xl border border-[#334155] bg-[#1E293B] overflow-hidden">
            <div className="border-b border-[#334155] px-5 py-3">
              <h2 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F1F5F9]">
                Métricas Quantitativas de Risco e Retorno
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold text-[#94A3B8] uppercase">
                    <th className="px-4 py-3">Fundo</th>
                    <th className="px-4 py-3">Classe</th>
                    <th className="px-4 py-3 text-right">Retorno Período</th>
                    <th className="px-4 py-3 text-right">Retorno Anual.</th>
                    <th className="px-4 py-3 text-right">Volatilidade Anual.</th>
                    <th className="px-4 py-3 text-right">Sharpe (CDI)</th>
                    <th className="px-4 py-3 text-right">Max Drawdown</th>
                    <th className="px-4 py-3 text-right">PL Atual</th>
                    <th className="px-4 py-3 text-right">Cotistas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#334155]/60">
                  {analysisData.analytics.map((a) => (
                    <tr key={a.cnpj} className="hover:bg-[#0B1120]/50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#F1F5F9]">{a.nome}</div>
                        <div className="font-mono text-xs text-[#94A3B8]">{a.cnpj}</div>
                      </td>
                      <td className="px-4 py-3 text-[#CBD5E1]">{a.classe}</td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          a.retornoPeriodoPct >= 0 ? "text-[#10B981]" : "text-[#EF4444]"
                        }`}
                      >
                        {signedPct(a.retornoPeriodoPct)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums ${
                          a.retornoAnualizadoPct >= 0 ? "text-[#10B981]" : "text-[#EF4444]"
                        }`}
                      >
                        {signedPct(a.retornoAnualizadoPct)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F59E0B]">
                        {pct(a.volatilidadeAnualPct)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#3B82F6]">
                        {a.sharpeCdi !== null ? num(a.sharpeCdi, 2) : "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#EF4444]">
                        {pct(a.maxDrawdownPct)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#CBD5E1]">
                        {brlCompact(a.patrimonioLiquido)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                        {a.cotistas !== null ? a.cotistas.toLocaleString("pt-BR") : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <PlotlyChart
              title="Evolução Normalizada das Cotas (Base 100) × CDI"
              subtitle="Comparação do desempenho acumulado real contra a taxa CDI oficial"
              data={base100Traces}
              layout={{ yaxis: { title: { text: "Índice Base 100" }, gridcolor: "#334155" } }}
              source={analysisData.source}
              updatedAt={analysisData.fetchedAt}
              csvExport={{
                filename: "fundos_cvm_evolucao.csv",
                headers: ["CNPJ", "Fundo", "Data", "Cota", "Indice Base 100", "Drawdown (%)"],
                rows: analysisData.series.flatMap((s) =>
                  s.points.map((p) => [s.cnpj, s.nome, p.date, p.cota, p.base100, p.drawdownPct])
                ),
              }}
            />

            <PlotlyChart
              title="Comparação de Risco e Retorno (Fundos × CDI)"
              subtitle="Eixo X: Volatilidade anualizada (%) · Eixo Y: Retorno anualizado (%)"
              data={riskReturnData}
              layout={{
                hovermode: "closest",
                xaxis: { title: { text: "Volatilidade Anualizada (% a.a.)" }, gridcolor: "#334155" },
                yaxis: { title: { text: "Retorno Anualizado (% a.a.)" }, gridcolor: "#334155" },
              }}
              source={analysisData.source}
              updatedAt={analysisData.fetchedAt}
              csvExport={{
                filename: "fundos_risco_retorno.csv",
                headers: [
                  "CNPJ",
                  "Fundo",
                  "Classe",
                  "Retorno Periodo (%)",
                  "Retorno Anualizado (%)",
                  "Volatilidade (%)",
                  "Sharpe CDI",
                  "Max Drawdown (%)",
                ],
                rows: analysisData.analytics.map((a) => [
                  a.cnpj,
                  a.nome,
                  a.classe,
                  a.retornoPeriodoPct,
                  a.retornoAnualizadoPct,
                  a.volatilidadeAnualPct,
                  a.sharpeCdi,
                  a.maxDrawdownPct,
                ]),
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}
