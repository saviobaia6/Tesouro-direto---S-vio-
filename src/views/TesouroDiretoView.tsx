import { Download, Search, TrendingDown, TrendingUp } from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useMemo, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import type { MtmAnalysisResult, TesouroHistoryPoint, TesouroTitleOffer } from "../types/finance.ts";
import { brl, downloadCsv, fmtDate, num, pct, signedPct } from "../utils/formatters.ts";

interface TesouroDiretoViewProps {
  offers: TesouroTitleOffer[];
  offersMeta: { latestDate: string | null; fetchedAt: string; source: string } | null;
}

type TabKey = "ofertas" | "historico" | "mtm";

export function TesouroDiretoView({ offers, offersMeta }: TesouroDiretoViewProps) {
  const [tab, setTab] = useState<TabKey>("ofertas");
  const [familyFilter, setFamilyFilter] = useState<string>("Todos");
  const [searchTerm, setSearchTerm] = useState("");

  // Estado da aba de histórico do título
  const [selectedTitleKey, setSelectedTitleKey] = useState<string>("");
  const [histInicio, setHistInicio] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 2);
    return d.toISOString().slice(0, 10);
  });
  const [historyPoints, setHistoryPoints] = useState<TesouroHistoryPoint[]>([]);
  const [historyMeta, setHistoryMeta] = useState<{ source: string; fetchedAt: string } | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Estado da aba Marcação a Mercado (MtM)
  const [mtmTitleKey, setMtmTitleKey] = useState<string>("");
  const [mtmAppDate, setMtmAppDate] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 1);
    return d.toISOString().slice(0, 10);
  });
  const [mtmAmount, setMtmAmount] = useState<number>(10000);
  const [mtmResult, setMtmResult] = useState<(MtmAnalysisResult & { source?: string; fetchedAt?: string }) | null>(null);
  const [mtmError, setMtmError] = useState<string | null>(null);
  const [mtmLoading, setMtmLoading] = useState(false);

  const families = useMemo(() => {
    const set = new Set(offers.map((o) => o.tipoTitulo));
    return ["Todos", ...Array.from(set)];
  }, [offers]);

  const filteredOffers = useMemo(() => {
    return offers.filter((o) => {
      if (familyFilter !== "Todos" && o.tipoTitulo !== familyFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          o.tipoTitulo.toLowerCase().includes(q) ||
          o.indexador.toLowerCase().includes(q) ||
          o.dataVencimento.includes(q)
        );
      }
      return true;
    });
  }, [offers, familyFilter, searchTerm]);

  useEffect(() => {
    if (offers.length > 0 && !selectedTitleKey) {
      const pref = offers.find((o) => o.tipoTitulo === "Tesouro IPCA+") ?? offers[0];
      setSelectedTitleKey(`${pref.tipoTitulo}||${pref.dataVencimento}`);
    }
    if (offers.length > 0 && !mtmTitleKey) {
      const prefMtm =
        offers.find((o) => o.tipoTitulo === "Tesouro IPCA+" && o.prazoAnos >= 4) ??
        offers.find((o) => o.tipoTitulo === "Tesouro Prefixado") ??
        offers[0];
      setMtmTitleKey(`${prefMtm.tipoTitulo}||${prefMtm.dataVencimento}`);
    }
  }, [offers, selectedTitleKey, mtmTitleKey]);

  useEffect(() => {
    if (tab !== "historico" || !selectedTitleKey) return;
    const [tipo, vencimento] = selectedTitleKey.split("||");
    setLoadingHistory(true);
    fetch(
      `/api/tesouro/history?tipo=${encodeURIComponent(tipo)}&vencimento=${encodeURIComponent(vencimento)}&inicio=${histInicio}`
    )
      .then((r) => r.json())
      .then((d) => {
        if (d.points) {
          setHistoryPoints(d.points);
          setHistoryMeta({ source: d.source, fetchedAt: d.fetchedAt });
        }
      })
      .finally(() => setLoadingHistory(false));
  }, [tab, selectedTitleKey, histInicio]);

  const runMtm = async () => {
    if (!mtmTitleKey) return;
    const [tipoTitulo, dataVencimento] = mtmTitleKey.split("||");
    setMtmLoading(true);
    setMtmError(null);
    try {
      const res = await fetch("/api/tesouro/mtm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipoTitulo,
          dataVencimento,
          dataAplicacao: mtmAppDate,
          valorAplicado: mtmAmount,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Erro ao calcular marcação a mercado");
      setMtmResult(json);
    } catch (err) {
      setMtmError(err instanceof Error ? err.message : "Erro ao processar MtM");
    } finally {
      setMtmLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "mtm" && mtmTitleKey && !mtmResult && !mtmLoading) {
      void runMtm();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, mtmTitleKey]);

  const rateChartData: Data[] = [
    {
      type: "scatter",
      mode: "lines",
      name: "Taxa Compra (% a.a.)",
      x: historyPoints.map((p) => p.dataBase),
      y: historyPoints.map((p) => p.taxaCompraManha),
      line: { color: "#3B82F6", width: 2 },
    },
    {
      type: "scatter",
      mode: "lines",
      name: "Taxa Venda (% a.a.)",
      x: historyPoints.map((p) => p.dataBase),
      y: historyPoints.map((p) => p.taxaVendaManha),
      line: { color: "#F59E0B", width: 1.8, dash: "dot" },
    },
  ];

  const puChartData: Data[] = [
    {
      type: "scatter",
      mode: "lines",
      name: "PU Compra (R$)",
      x: historyPoints.map((p) => p.dataBase),
      y: historyPoints.map((p) => p.puCompraManha),
      line: { color: "#10B981", width: 2.2 },
    },
    {
      type: "scatter",
      mode: "lines",
      name: "PU Venda (R$)",
      x: historyPoints.map((p) => p.dataBase),
      y: historyPoints.map((p) => p.puVendaManha),
      line: { color: "#94A3B8", width: 1.8 },
    },
  ];

  const mtmCurveData: Data[] = mtmResult
    ? [
        {
          type: "scatter",
          mode: "lines",
          name: "Valor de Mercado (Resgate Antecipado)",
          x: mtmResult.serieHistorica.map((s) => s.dataBase),
          y: mtmResult.serieHistorica.map((s) => s.valorPosicaoMercado),
          line: { color: "#3B82F6", width: 2.2 },
        },
        {
          type: "scatter",
          mode: "lines",
          name: "Curva Contratada na Aplicação",
          x: mtmResult.serieHistorica.map((s) => s.dataBase),
          y: mtmResult.serieHistorica.map((s) => s.valorCurvaContratada),
          line: { color: "#10B981", width: 2, dash: "dash" },
        },
      ]
    : [];

  const mtmShockData: Data[] = mtmResult
    ? [
        {
          type: "bar",
          name: "PU Estimado (R$)",
          x: mtmResult.cenarios.map((c) => `${c.choqueBps > 0 ? "+" : ""}${c.choqueBps} bps (${pct(c.novaTaxaMercadoPct)})`),
          y: mtmResult.cenarios.map((c) => c.puEstimado),
          marker: {
            color: mtmResult.cenarios.map((c) =>
              c.choqueBps < 0 ? "#10B981" : c.choqueBps > 0 ? "#EF4444" : "#3B82F6"
            ),
          },
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Tesouro Direto — Análise Completa
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Todos os títulos públicos federais (Selic, Prefixado, IPCA+, RendA+, Educa+ e Juros Semestrais) e Marcação a Mercado.
          </p>
        </div>

        <div className="flex rounded-lg border border-[#1E2E4A] bg-[#0D1628] p-1">
          {[
            { id: "ofertas", label: "Títulos Ofertados" },
            { id: "historico", label: "Histórico Taxas & PU" },
            { id: "mtm", label: "Marcação a Mercado" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as TabKey)}
              className={`min-h-[44px] rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                tab === item.id ? "bg-[#D6A84B] text-[#0A111F]" : "text-[#CBD5E1] hover:text-white"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === "ofertas" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={familyFilter}
                onChange={(e) => setFamilyFilter(e.target.value)}
                className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9] focus:border-[#2563EB] focus:outline-none"
              >
                {families.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="absolute top-3 left-3 h-3.5 w-3.5 text-[#94A3B8]" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrar por nome, indexador ou ano..."
                  className="min-h-[44px] w-64 rounded-lg border border-[#1E2E4A] bg-[#0A111F] py-2 pr-3 pl-8 text-xs text-[#F1F5F9] placeholder-[#94A3B8] focus:border-[#D6A84B] focus:outline-none"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  "tesouro_direto_ofertas.csv",
                  [
                    "Tipo Titulo",
                    "Indexador",
                    "Data Base",
                    "Vencimento",
                    "Taxa Compra (%)",
                    "Taxa Venda (%)",
                    "PU Compra (R$)",
                    "PU Venda (R$)",
                    "Prazo Restante (Anos)",
                    "Dias Uteis",
                  ],
                  filteredOffers.map((o) => [
                    o.tipoTitulo,
                    o.indexador,
                    o.dataBase,
                    o.dataVencimento,
                    o.taxaCompraManha,
                    o.taxaVendaManha,
                    o.puCompraManha,
                    o.puVendaManha,
                    o.prazoAnos,
                    o.prazoDiasUteis,
                  ])
                )
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3.5 py-2 text-xs font-medium text-[#CBD5E1] hover:border-[#D6A84B] hover:text-white"
            >
              <Download className="h-3.5 w-3.5 text-[#D6A84B]" />
              Exportar Tabela CSV
            </button>
          </div>

          <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#1E2E4A] bg-[#0D1628] text-xs font-semibold tracking-wider text-[#94A3B8] uppercase">
                    <th className="px-4 py-3">Título</th>
                    <th className="px-4 py-3">Indexador</th>
                    <th className="px-4 py-3 text-right">Rentabilidade Contratada</th>
                    <th className="px-4 py-3 text-right">Taxa Venda</th>
                    <th className="px-4 py-3 text-right">PU Compra</th>
                    <th className="px-4 py-3 text-right">PU Venda</th>
                    <th className="px-4 py-3">Vencimento</th>
                    <th className="px-4 py-3 text-right">Prazo Restante</th>
                    <th className="px-4 py-3 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E2E4A]/60">
                  {filteredOffers.map((o) => (
                    <tr key={`${o.tipoTitulo}-${o.dataVencimento}`} className="hover:bg-[#17243E]/60">
                      <td className="px-4 py-3 font-medium text-[#F1F5F9]">{o.tipoTitulo}</td>
                      <td className="px-4 py-3 font-semibold text-[#3B82F6]">{o.indexador}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#10B981]">
                        {o.taxaFormatada}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#CBD5E1]">
                        {pct(o.taxaVendaManha)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F1F5F9]">
                        {brl(o.puCompraManha)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                        {brl(o.puVendaManha)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#CBD5E1]">
                        {fmtDate(o.dataVencimento)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                        {num(o.prazoAnos, 1)}a ({o.prazoDiasUteis} d.u.)
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTitleKey(`${o.tipoTitulo}||${o.dataVencimento}`);
                            setTab("historico");
                          }}
                          className="text-xs font-semibold text-[#3B82F6] hover:underline"
                        >
                          Histórico
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredOffers.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center text-[#94A3B8]">
                        Nenhum título encontrado para os filtros aplicados.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="border-t border-[#1E2E4A] px-4 py-2.5 text-xs tabular-nums text-[#94A3B8]">
              Fonte: {offersMeta?.source ?? "Tesouro Transparente (CKAN)"} · Data-base:{" "}
              {fmtDate(offersMeta?.latestDate)}
            </div>
          </div>
        </div>
      )}

      {tab === "historico" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end gap-4 rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
            <div className="min-w-[260px] flex-1">
              <label className="mb-1.5 block text-xs font-semibold text-[#94A3B8]">
                Título e Vencimento
              </label>
              <select
                value={selectedTitleKey}
                onChange={(e) => setSelectedTitleKey(e.target.value)}
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9] focus:border-[#2563EB] focus:outline-none"
              >
                {offers.map((o) => (
                  <option key={`${o.tipoTitulo}||${o.dataVencimento}`} value={`${o.tipoTitulo}||${o.dataVencimento}`}>
                    {o.tipoTitulo} · Venc. {fmtDate(o.dataVencimento)} ({o.taxaFormatada})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#94A3B8]">Data Inicial</label>
              <input
                type="date"
                value={histInicio}
                onChange={(e) => setHistInicio(e.target.value)}
                className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9] focus:border-[#2563EB] focus:outline-none"
              />
            </div>
          </div>

          {loadingHistory ? (
            <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-10 text-center text-sm text-[#94A3B8]">
              Carregando série histórica oficial...
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <PlotlyChart
                title="Evolução das Taxas por Título"
                subtitle={selectedTitleKey.replace("||", " — Venc. ")}
                data={rateChartData}
                layout={{ yaxis: { title: { text: "Taxa (% a.a.)" }, gridcolor: "#1E2E4A" } }}
                source={historyMeta?.source}
                updatedAt={historyMeta?.fetchedAt}
                csvExport={{
                  filename: "historico_taxas_tesouro.csv",
                  headers: ["Data Base", "Taxa Compra", "Taxa Venda", "PU Compra", "PU Venda"],
                  rows: historyPoints.map((p) => [
                    p.dataBase,
                    p.taxaCompraManha,
                    p.taxaVendaManha,
                    p.puCompraManha,
                    p.puVendaManha,
                  ]),
                }}
              />

              <PlotlyChart
                title="Evolução dos Preços Unitários (PU)"
                subtitle="PU de compra e resgate antecipado (PU Venda) ao longo do tempo"
                data={puChartData}
                layout={{ yaxis: { title: { text: "Preço Unitário (R$)" }, gridcolor: "#1E2E4A" } }}
                source={historyMeta?.source}
                updatedAt={historyMeta?.fetchedAt}
                csvExport={{
                  filename: "historico_pu_tesouro.csv",
                  headers: ["Data Base", "PU Compra", "PU Venda", "PU Base"],
                  rows: historyPoints.map((p) => [p.dataBase, p.puCompraManha, p.puVendaManha, p.puBaseManha]),
                }}
              />
            </div>
          )}
        </div>
      )}

      {tab === "mtm" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 md:grid-cols-4">
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-[#94A3B8]">
                Título Público
              </label>
              <select
                value={mtmTitleKey}
                onChange={(e) => setMtmTitleKey(e.target.value)}
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
              >
                {offers.map((o) => (
                  <option key={`${o.tipoTitulo}||${o.dataVencimento}`} value={`${o.tipoTitulo}||${o.dataVencimento}`}>
                    {o.tipoTitulo} · Venc. {fmtDate(o.dataVencimento)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#94A3B8]">
                Data da Aplicação
              </label>
              <input
                type="date"
                value={mtmAppDate}
                onChange={(e) => setMtmAppDate(e.target.value)}
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#94A3B8]">
                Valor Aplicado (R$)
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={100}
                  step={500}
                  value={mtmAmount}
                  onChange={(e) => setMtmAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
                />
                <button
                  type="button"
                  onClick={runMtm}
                  disabled={mtmLoading}
                  className="shrink-0 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                >
                  {mtmLoading ? "Calculando..." : "Analisar MtM"}
                </button>
              </div>
            </div>
          </div>

          {mtmError && (
            <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]">
              {mtmError}
            </div>
          )}

          {mtmResult && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
                  <div className="text-xs font-semibold text-[#94A3B8] uppercase">
                    Valor a Mercado Hoje (Bruto)
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#F1F5F9]">
                    {brl(mtmResult.valorMercadoBruto)}
                  </div>
                  <div
                    className={`mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                      mtmResult.retornoAcumuladoMercadoPct >= 0 ? "text-[#4ADE80]" : "text-[#F87171]"
                    }`}
                  >
                    {mtmResult.retornoAcumuladoMercadoPct >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {signedPct(mtmResult.retornoAcumuladoMercadoPct)} desde {fmtDate(mtmResult.dataAplicacao)}
                  </div>
                </div>

                <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
                  <div className="text-xs font-semibold text-[#94A3B8] uppercase">
                    Resgate Antecipado Líquido
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#7DD3FC]">
                    {brl(mtmResult.valorLiquidoResgateAntecipado)}
                  </div>
                  <div className="mt-1 text-xs text-[#94A3B8]">
                    Já descontando IR, IOF e custódia B3
                  </div>
                </div>

                <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
                  <div className="text-xs font-semibold text-[#94A3B8] uppercase">
                    Taxa Contratada × Atual
                  </div>
                  <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#F1F5F9]">
                    {pct(mtmResult.taxaContratadaPct)} → {pct(mtmResult.taxaMercadoAtualPct)}
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-[#94A3B8]">
                    PU: {brl(mtmResult.puCompra)} → {brl(mtmResult.puAtualMercado)}
                  </div>
                </div>

                <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
                  <div className="text-xs font-semibold text-[#94A3B8] uppercase">
                    Duration Modificada
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#F0D48A]">
                    {num(mtmResult.durationModificadaAnos, 2)} anos
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-[#94A3B8]">
                    Macaulay: {num(mtmResult.durationMacaulayAnos, 2)}a · Projetado venc.:{" "}
                    {brl(mtmResult.valorProjetadoVencimentoBruto)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <PlotlyChart
                  title="Valor a Mercado × Curva Contratada"
                  subtitle="Comparação entre marcação a mercado real e a taxa contratada até o vencimento"
                  data={mtmCurveData}
                  layout={{ yaxis: { title: { text: "Valor da Posição (R$)" }, gridcolor: "#1E2E4A" } }}
                  source={mtmResult.source ?? "Tesouro Transparente + Motor MtM"}
                  updatedAt={mtmResult.fetchedAt}
                  csvExport={{
                    filename: "marcacao_mercado_serie.csv",
                    headers: ["Data", "Taxa Venda", "PU Venda", "Valor Mercado", "Valor Curva Contratada"],
                    rows: mtmResult.serieHistorica.map((s) => [
                      s.dataBase,
                      s.taxaVenda,
                      s.puVenda,
                      s.valorPosicaoMercado,
                      s.valorCurvaContratada,
                    ]),
                  }}
                />

                <PlotlyChart
                  title="Sensibilidade do PU a Choques na Taxa de Juros"
                  subtitle="Relação inversa entre taxa de mercado e preço unitário (-300 bps a +300 bps)"
                  data={mtmShockData}
                  layout={{ yaxis: { title: { text: "PU Estimado (R$)" }, gridcolor: "#1E2E4A" } }}
                  source="Modelo de Duration e Desconto Exato (252 d.u.)"
                  csvExport={{
                    filename: "cenarios_marcacao_mercado.csv",
                    headers: ["Cenario", "Choque bps", "Nova Taxa (%)", "PU Estimado", "Valor Bruto", "Valor Liquido"],
                    rows: mtmResult.cenarios.map((c) => [
                      c.cenario,
                      c.choqueBps,
                      c.novaTaxaMercadoPct,
                      c.puEstimado,
                      c.valorBrutoResgate,
                      c.valorLiquidoResgate,
                    ]),
                  }}
                />
              </div>

              <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] overflow-hidden">
                <div className="border-b border-[#1E2E4A] px-5 py-3.5">
                  <h3 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F1F5F9]">
                    Tabela de Cenários de Taxa (Subindo, Estável e Caindo)
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#1E2E4A] bg-[#0D1628] text-xs font-semibold text-[#94A3B8] uppercase">
                        <th className="px-4 py-2.5">Cenário</th>
                        <th className="px-4 py-2.5 text-right">Choque</th>
                        <th className="px-4 py-2.5 text-right">Nova Taxa</th>
                        <th className="px-4 py-2.5 text-right">PU Estimado</th>
                        <th className="px-4 py-2.5 text-right">Var. PU</th>
                        <th className="px-4 py-2.5 text-right">Resgate Bruto</th>
                        <th className="px-4 py-2.5 text-right">IR + IOF + B3</th>
                        <th className="px-4 py-2.5 text-right">Resgate Líquido</th>
                        <th className="px-4 py-2.5 text-right">Retorno Líq.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2E4A]/60">
                      {mtmResult.cenarios.map((c) => (
                        <tr
                          key={c.choqueBps}
                          className={c.choqueBps === 0 ? "bg-[#2563EB]/10" : "hover:bg-[#17243E]/60"}
                        >
                          <td className="px-4 py-2.5 font-medium text-[#F1F5F9]">
                            <span className="inline-flex items-center gap-1.5">
                              {c.choqueBps < 0 && <TrendingDown className="h-3.5 w-3.5 text-[#10B981]" />}
                              {c.choqueBps > 0 && <TrendingUp className="h-3.5 w-3.5 text-[#EF4444]" />}
                              {c.cenario}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#CBD5E1]">
                            {c.choqueBps > 0 ? `+${c.choqueBps}` : c.choqueBps} bps
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F1F5F9]">
                            {pct(c.novaTaxaMercadoPct)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F1F5F9]">
                            {brl(c.puEstimado)}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-mono tabular-nums ${
                              c.variacaoPuPct >= 0 ? "text-[#10B981]" : "text-[#EF4444]"
                            }`}
                          >
                            {signedPct(c.variacaoPuPct)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#CBD5E1]">
                            {brl(c.valorBrutoResgate)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#94A3B8]">
                            {brl(c.irEstimado + c.iofEstimado + c.custodiaB3)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#F1F5F9]">
                            {brl(c.valorLiquidoResgate)}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                              c.retornoLiquidoPct >= 0 ? "text-[#10B981]" : "text-[#EF4444]"
                            }`}
                          >
                            {signedPct(c.retornoLiquidoPct)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-[#1E2E4A] bg-[#0D1628]/50 p-4 text-xs text-[#94A3B8]">
                  <div className="font-semibold text-[#CBD5E1] mb-1">Premissas de Marcação a Mercado:</div>
                  <ul className="list-disc pl-4 space-y-1">
                    {mtmResult.premissas.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
