import { Plus, Trash2 } from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import type { ComparatorAssetInput, ComparatorResultItem, MacroIndicators, TesouroTitleOffer } from "../types/finance.ts";
import { brl, pct, signedBrl, signedPct } from "../utils/formatters.ts";

interface ComparacaoRentabilidadeViewProps {
  offers: TesouroTitleOffer[];
  macro: MacroIndicators | null;
}

const COLORS = ["#10B981", "#3B82F6", "#F59E0B", "#A855F7", "#EC4899", "#06B6D4", "#94A3B8"];

export function ComparacaoRentabilidadeView({ offers, macro }: ComparacaoRentabilidadeViewProps) {
  const [valorInicial, setValorInicial] = useState(10000);
  const [aporteMensal, setAporteMensal] = useState(500);
  const [prazoDias, setPrazoDias] = useState(730);
  const [cdiPct, setCdiPct] = useState(11.15);
  const [selicPct, setSelicPct] = useState(11.25);
  const [ipcaPct, setIpcaPct] = useState(4.5);
  const [ativos, setAtivos] = useState<ComparatorAssetInput[]>([]);
  const [results, setResults] = useState<ComparatorResultItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (macro?.cdiAnualizado) setCdiPct(macro.cdiAnualizado);
    if (macro?.selicMeta) setSelicPct(macro.selicMeta);
    if (macro?.ipca12m) setIpcaPct(macro.ipca12m);
  }, [macro]);

  useEffect(() => {
    if (ativos.length > 0) return;
    const selicOffer = offers.find((o) => o.tipoTitulo === "Tesouro Selic");
    const prefOffer = offers.find((o) => o.tipoTitulo === "Tesouro Prefixado");
    const ipcaOffer = offers.find((o) => o.tipoTitulo === "Tesouro IPCA+");

    setAtivos([
      {
        id: "tselic",
        nome: "Tesouro Selic",
        categoria: "tesouro_selic",
        taxaInformada: selicOffer?.taxaCompraManha ?? 0.08,
        modoTaxa: "selic_mais",
        origemTaxa: "mercado_oficial",
      },
      {
        id: "tpref",
        nome: "Tesouro Prefixado",
        categoria: "tesouro_prefixado",
        taxaInformada: prefOffer?.taxaCompraManha ?? 12.8,
        modoTaxa: "prefixado_aa",
        origemTaxa: "mercado_oficial",
      },
      {
        id: "tipca",
        nome: "Tesouro IPCA+",
        categoria: "tesouro_ipca",
        taxaInformada: ipcaOffer?.taxaCompraManha ?? 6.5,
        modoTaxa: "ipca_mais",
        origemTaxa: "mercado_oficial",
      },
      {
        id: "cdb110",
        nome: "CDB Bancário (110% CDI)",
        categoria: "cdb",
        taxaInformada: 110,
        modoTaxa: "pct_cdi",
        origemTaxa: "usuario",
      },
      {
        id: "lci92",
        nome: "LCI Isenta (92% CDI)",
        categoria: "lci",
        taxaInformada: 92,
        modoTaxa: "pct_cdi",
        isentoIR: true,
        origemTaxa: "usuario",
      },
      {
        id: "lca90",
        nome: "LCA Isenta (90% CDI)",
        categoria: "lca",
        taxaInformada: 90,
        modoTaxa: "pct_cdi",
        isentoIR: true,
        origemTaxa: "usuario",
      },
      {
        id: "fundorf",
        nome: "Fundo Renda Fixa (102% CDI, Tx 0,5%)",
        categoria: "fundo_rf",
        taxaInformada: 102,
        modoTaxa: "pct_cdi",
        taxaAdminAnualPct: 0.5,
        origemTaxa: "usuario",
      },
      {
        id: "poupanca",
        nome: "Poupança (Regra Oficial)",
        categoria: "poupanca",
        taxaInformada: 6.17,
        modoTaxa: "regra_oficial",
        isentoIR: true,
        origemTaxa: "mercado_oficial",
      },
      {
        id: "cdi",
        nome: "Benchmark CDI (100%)",
        categoria: "cdi",
        taxaInformada: 100,
        modoTaxa: "pct_cdi",
        origemTaxa: "mercado_oficial",
      },
    ]);
  }, [offers, ativos.length]);

  const runCompare = async (list = ativos) => {
    if (list.length === 0) return;
    setLoading(true);
    try {
      const res = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          valorInicial,
          aporteMensal,
          prazoDias,
          cdiAnualPct: cdiPct,
          selicAnualPct: selicPct,
          inflacaoAnualPct: ipcaPct,
          ativos: list,
        }),
      });
      const json = await res.json();
      if (json.results) setResults(json.results);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (ativos.length > 0 && results.length === 0) {
      void runCompare(ativos);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativos]);

  const updateAtivo = (id: string, patch: Partial<ComparatorAssetInput>) => {
    setAtivos((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const addCustomAsset = () => {
    const id = `custom_${Date.now()}`;
    setAtivos((prev) => [
      ...prev,
      {
        id,
        nome: "CDB Personalizado",
        categoria: "cdb",
        taxaInformada: 115,
        modoTaxa: "pct_cdi",
        origemTaxa: "usuario",
      },
    ]);
  };

  const barData: Data[] = [
    {
      type: "bar",
      name: "Resultado Líquido (R$)",
      x: results.map((r) => r.nome),
      y: results.map((r) => r.resultadoLiquido),
      marker: {
        color: results.map((r, i) => (r.categoria === "cdi" ? "#94A3B8" : COLORS[i % COLORS.length])),
      },
    },
  ];

  const lineData: Data[] = results.map((r, idx) => ({
    type: "scatter",
    mode: "lines",
    name: r.nome,
    x: r.evolucaoMensal.map((m) => `Mês ${m.mes}`),
    y: r.evolucaoMensal.map((m) => m.saldoLiquido),
    line: {
      color: COLORS[idx % COLORS.length],
      width: r.categoria === "cdi" ? 2 : 2.3,
      dash: r.categoria === "cdi" ? "dash" : "solid",
    },
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Comparação de Rentabilidade Líquida
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Compare Tesouro Direto, CDB, LCI, LCA, Poupança, Fundos RF e CDI com transparência de impostos e taxas.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runCompare(ativos)}
          disabled={loading}
          className="min-h-[44px] rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#34D399] disabled:opacity-50"
        >
          {loading ? "Calculando..." : "Recalcular Comparação"}
        </button>
      </div>

      {/* Premissas Globais */}
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-[#334155] bg-[#1E293B] p-5 sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">Inicial (R$)</label>
          <input
            type="number"
            min={0}
            step={500}
            value={valorInicial}
            onChange={(e) => setValorInicial(Number(e.target.value))}
            className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">Mensal (R$)</label>
          <input
            type="number"
            min={0}
            step={100}
            value={aporteMensal}
            onChange={(e) => setAporteMensal(Number(e.target.value))}
            className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">Prazo (Dias)</label>
          <input
            type="number"
            min={1}
            step={30}
            value={prazoDias}
            onChange={(e) => setPrazoDias(Number(e.target.value))}
            className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">CDI (% a.a.)</label>
          <input
            type="number"
            step={0.1}
            value={cdiPct}
            onChange={(e) => setCdiPct(Number(e.target.value))}
            className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">Selic (% a.a.)</label>
          <input
            type="number"
            step={0.1}
            value={selicPct}
            onChange={(e) => setSelicPct(Number(e.target.value))}
            className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">IPCA (% a.a.)</label>
          <input
            type="number"
            step={0.1}
            value={ipcaPct}
            onChange={(e) => setIpcaPct(Number(e.target.value))}
            className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
          />
        </div>
      </div>

      {/* Editor de Taxas dos Ativos */}
      <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F1F5F9]">
              Parâmetros de Rentabilidade por Modalidade
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Taxas privadas (CDB, LCI, LCA e Fundos RF) são editáveis e sinalizadas como informadas pelo usuário.
            </p>
          </div>
          <button
            type="button"
            onClick={addCustomAsset}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#334155] bg-[#0B1120] px-3.5 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#10B981]"
          >
            <Plus className="h-3.5 w-3.5 text-[#10B981]" />
            Adicionar CDB/LCI
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {ativos.map((a) => (
            <div
              key={a.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-[#334155] bg-[#0B1120] p-3"
            >
              <div className="min-w-0 flex-1">
                <input
                  type="text"
                  value={a.nome}
                  onChange={(e) => updateAtivo(a.id, { nome: e.target.value })}
                  className="w-full bg-transparent text-xs font-semibold text-[#F1F5F9] focus:outline-none"
                />
                <div className="mt-1 text-xs text-[#94A3B8]">
                  {a.origemTaxa === "usuario" ? "Taxa informada pelo usuário" : "Referência oficial de mercado"} ·{" "}
                  {a.modoTaxa === "pct_cdi"
                    ? "% do CDI"
                    : a.modoTaxa === "ipca_mais"
                      ? "IPCA +"
                      : a.modoTaxa === "selic_mais"
                        ? "Selic +"
                        : a.modoTaxa === "regra_oficial"
                          ? "Lei 12.703/2012"
                          : "% a.a."}
                </div>
              </div>

              {a.modoTaxa !== "regra_oficial" && (
                <input
                  type="number"
                  step={0.5}
                  value={a.taxaInformada}
                  onChange={(e) => updateAtivo(a.id, { taxaInformada: Number(e.target.value) })}
                  className="w-20 rounded border border-[#334155] bg-[#1E293B] px-2 py-1 text-right font-mono text-xs text-[#F1F5F9]"
                />
              )}

              {ativos.length > 2 && (
                <button
                  type="button"
                  onClick={() => setAtivos((prev) => prev.filter((x) => x.id !== a.id))}
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded text-[#94A3B8] hover:text-[#F87171]"
                  aria-label="Remover ativo"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Tabela Comparativa de Resultados */}
      <div className="rounded-xl border border-[#334155] bg-[#1E293B] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold text-[#94A3B8] uppercase">
                <th className="px-4 py-3">Investimento</th>
                <th className="px-4 py-3">Origem da Taxa</th>
                <th className="px-4 py-3 text-right">Taxa Efetiva</th>
                <th className="px-4 py-3 text-right">Resultado Bruto</th>
                <th className="px-4 py-3 text-right">IR + IOF + Taxas</th>
                <th className="px-4 py-3 text-right">Resultado Líquido</th>
                <th className="px-4 py-3 text-right">Retorno Líq.</th>
                <th className="px-4 py-3 text-right">Ganho Real</th>
                <th className="px-4 py-3 text-right">Dif. p/ CDI</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#334155]/60">
              {results.map((r, i) => (
                <tr key={r.id} className={i === 0 ? "bg-[#22C55E]/5" : "hover:bg-[#0B1120]/50"}>
                  <td className="px-4 py-3 font-medium text-[#F1F5F9]">{r.nome}</td>
                  <td className="px-4 py-3 text-xs text-[#94A3B8]">
                    {r.origemTaxa === "usuario" ? "Informada pelo usuário" : "Mercado oficial"}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#CBD5E1]">
                    {pct(r.taxaEfetivaAnualPct)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#CBD5E1]">
                    {brl(r.resultadoBruto)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#EF4444]">
                    -{brl(r.impostoRenda + r.iof + r.custodiaETaxas)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#F1F5F9]">
                    {brl(r.resultadoLiquido)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#10B981]">
                    {signedPct(r.rentabilidadeLiquidaPct)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono tabular-nums ${
                      r.ganhoRealPct >= 0 ? "text-[#10B981]" : "text-[#EF4444]"
                    }`}
                  >
                    {signedPct(r.ganhoRealPct)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono tabular-nums ${
                      r.diferencaParaCdiReais >= 0 ? "text-[#10B981]" : "text-[#EF4444]"
                    }`}
                  >
                    {signedBrl(r.diferencaParaCdiReais)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <PlotlyChart
          title="Ranking por Valor Líquido Final"
          subtitle={`Comparação pós-impostos para ${prazoDias} dias corridos`}
          data={barData}
          layout={{ yaxis: { title: { text: "Valor Líquido (R$)" }, gridcolor: "#334155" } }}
          source="Motor Tributário Brasileiro (IR Regressivo, IOF e Custódia B3)"
          csvExport={{
            filename: "comparacao_rentabilidade_liquida.csv",
            headers: [
              "Ativo",
              "Origem",
              "Taxa Efetiva (%)",
              "Resultado Bruto",
              "Impostos e Taxas",
              "Resultado Liquido",
              "Retorno Liquido (%)",
              "Ganho Real (%)",
            ],
            rows: results.map((r) => [
              r.nome,
              r.origemTaxa,
              r.taxaEfetivaAnualPct,
              r.resultadoBruto,
              r.impostoRenda + r.iof + r.custodiaETaxas,
              r.resultadoLiquido,
              r.rentabilidadeLiquidaPct,
              r.ganhoRealPct,
            ]),
          }}
        />

        <PlotlyChart
          title="Evolução Mensal Líquida Comparada"
          subtitle="Crescimento acumulado descontando IR, IOF e custódia ao longo do prazo"
          data={lineData}
          layout={{ yaxis: { title: { text: "Saldo Líquido (R$)" }, gridcolor: "#334155" } }}
          source="Motor Tributário Brasileiro + Taxas Informadas / BCB"
        />
      </div>
    </div>
  );
}
