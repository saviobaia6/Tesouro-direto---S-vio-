import { ArrowDownRight, ArrowUpRight, Info } from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import type { MacroIndicators, SimulationResult, TesouroTitleOffer } from "../types/finance.ts";
import { brl, fmtDate, pct, signedBrl, signedPct } from "../utils/formatters.ts";

interface SimuladorViewProps {
  offers: TesouroTitleOffer[];
  macro: MacroIndicators | null;
}

const PRESET_AMOUNTS = [1000, 5000, 10000, 20000, 50000];

export function SimuladorView({ offers, macro }: SimuladorViewProps) {
  const [mode, setMode] = useState<"projecao" | "backtest">("projecao");

  // Inputs Simulação Hipotética
  const [valorInicial, setValorInicial] = useState<number>(10000);
  const [aporteMensal, setAporteMensal] = useState<number>(500);
  const [frequenciaAporte, setFrequenciaAporte] = useState<
    "mensal" | "trimestral" | "semestral" | "anual" | "unico"
  >("mensal");
  const [selectedOfferKey, setSelectedOfferKey] = useState<string>("");
  const [tipoTitulo, setTipoTitulo] = useState<string>("Tesouro IPCA+");
  const [taxaContratadaPct, setTaxaContratadaPct] = useState<number>(6.5);
  const [dataAplicacao, setDataAplicacao] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [dataVencimento, setDataVencimento] = useState<string>("2030-08-15");
  const [selicAnualPct, setSelicAnualPct] = useState<number>(11.25);
  const [inflacaoAnualPct, setInflacaoAnualPct] = useState<number>(4.5);
  const [taxaAdicionalAnualPct, setTaxaAdicionalAnualPct] = useState<number>(0);
  const [resgateAntecipado, setResgateAntecipado] = useState<boolean>(false);

  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);

  // Inputs Backtest Histórico Real
  const [btOfferKey, setBtOfferKey] = useState<string>("");
  const [btDataInicio, setBtDataInicio] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 2);
    return d.toISOString().slice(0, 10);
  });
  const [btValorInicial, setBtValorInicial] = useState<number>(10000);
  const [btAporteMensal, setBtAporteMensal] = useState<number>(300);
  const [btResult, setBtResult] = useState<{
    tipoTitulo: string;
    dataVencimento: string;
    dataInicioReal: string;
    dataFimReal: string;
    totalInvestido: number;
    valorBrutoFinal: number;
    retornoBrutoPct: number;
    quantidadeFinal: number;
    puInicial: number;
    puFinal: number;
    serie: Array<{
      data: string;
      totalInvestido: number;
      valorMercadoBruto: number;
      puVenda: number;
      taxaVenda: number | null;
    }>;
    source: string;
    fetchedAt: string;
  } | null>(null);
  const [btLoading, setBtLoading] = useState(false);
  const [btError, setBtError] = useState<string | null>(null);

  useEffect(() => {
    if (macro?.selicMeta) setSelicAnualPct(macro.selicMeta);
    if (macro?.ipca12m) setInflacaoAnualPct(macro.ipca12m);
  }, [macro]);

  useEffect(() => {
    if (offers.length > 0 && !selectedOfferKey) {
      const def = offers.find((o) => o.tipoTitulo === "Tesouro IPCA+") ?? offers[0];
      setSelectedOfferKey(`${def.tipoTitulo}||${def.dataVencimento}`);
      setTipoTitulo(def.tipoTitulo);
      setDataVencimento(def.dataVencimento);
      if (def.taxaCompraManha !== null) setTaxaContratadaPct(def.taxaCompraManha);
      setBtOfferKey(`${def.tipoTitulo}||${def.dataVencimento}`);
    }
  }, [offers, selectedOfferKey]);

  const applyOfferPreset = (key: string) => {
    setSelectedOfferKey(key);
    const [tipo, venc] = key.split("||");
    const found = offers.find((o) => o.tipoTitulo === tipo && o.dataVencimento === venc);
    if (found) {
      setTipoTitulo(found.tipoTitulo);
      setDataVencimento(found.dataVencimento);
      if (found.taxaCompraManha !== null) {
        setTaxaContratadaPct(found.taxaCompraManha);
      }
    }
  };

  const runSimulation = async () => {
    setSimLoading(true);
    setSimError(null);
    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          valorInicial,
          aporteMensal,
          frequenciaAporte,
          tipoTitulo,
          taxaContratadaPct,
          dataAplicacao,
          dataVencimento,
          inflacaoAnualPct,
          selicAnualPct,
          taxaAdicionalAnualPct,
          resgateAntecipado,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha na simulação");
      setSimResult(json);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : "Erro ao simular investimento");
    } finally {
      setSimLoading(false);
    }
  };

  useEffect(() => {
    void runSimulation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runBacktest = async () => {
    if (!btOfferKey) return;
    const [tipoTituloBt, dataVencimentoBt] = btOfferKey.split("||");
    setBtLoading(true);
    setBtError(null);
    try {
      const res = await fetch("/api/tesouro/backtest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipoTitulo: tipoTituloBt,
          dataVencimento: dataVencimentoBt,
          dataInicio: btDataInicio,
          valorInicial: btValorInicial,
          aporteMensal: btAporteMensal,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha no backtest histórico");
      setBtResult(json);
    } catch (err) {
      setBtError(err instanceof Error ? err.message : "Erro no backtest");
    } finally {
      setBtLoading(false);
    }
  };

  const simChartData: Data[] = simResult
    ? [
        {
          type: "scatter",
          mode: "lines",
          name: "Saldo Líquido (Pós-IR/IOF/B3)",
          x: simResult.serie.map((s) => s.data),
          y: simResult.serie.map((s) => s.saldoLiquido),
          line: { color: "#10B981", width: 2.5 },
        },
        {
          type: "scatter",
          mode: "lines",
          name: "Saldo Bruto",
          x: simResult.serie.map((s) => s.data),
          y: simResult.serie.map((s) => s.saldoBruto),
          line: { color: "#3B82F6", width: 2, dash: "dot" },
        },
        {
          type: "scatter",
          mode: "lines",
          name: "Total Investido",
          x: simResult.serie.map((s) => s.data),
          y: simResult.serie.map((s) => s.totalInvestido),
          line: { color: "#94A3B8", width: 1.8, dash: "dash" },
        },
      ]
    : [];

  const btChartData: Data[] = btResult
    ? [
        {
          type: "scatter",
          mode: "lines",
          name: "Valor de Mercado (PU Venda Oficial)",
          x: btResult.serie.map((s) => s.data),
          y: btResult.serie.map((s) => s.valorMercadoBruto),
          line: { color: "#3B82F6", width: 2.3 },
        },
        {
          type: "scatter",
          mode: "lines",
          name: "Total Aportado",
          x: btResult.serie.map((s) => s.data),
          y: btResult.serie.map((s) => s.totalInvestido),
          line: { color: "#94A3B8", width: 1.8, dash: "dash" },
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Simulador de Investimentos
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Projeção líquida completa (IOF, IR regressivo, B3 e ganho real) e backtest com PUs oficiais históricos.
          </p>
        </div>

        <div className="flex rounded-lg border border-[#334155] bg-[#0B1120] p-1">
          <button
            type="button"
            onClick={() => setMode("projecao")}
            className={`min-h-[44px] rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              mode === "projecao" ? "bg-[#10B981] text-[#0B1120]" : "text-[#CBD5E1] hover:text-white"
            }`}
          >
            Projeção Hipotética (Líquida)
          </button>
          <button
            type="button"
            onClick={() => setMode("backtest")}
            className={`min-h-[44px] rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              mode === "backtest" ? "bg-[#10B981] text-[#0B1120]" : "text-[#CBD5E1] hover:text-white"
            }`}
          >
            Backtest Histórico Real
          </button>
        </div>
      </div>

      {mode === "projecao" ? (
        <>
          <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[#CBD5E1]">
                Valores iniciais rápidos:
              </span>
              <div className="flex flex-wrap gap-2">
                {PRESET_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setValorInicial(amt)}
                    className={`min-h-[44px] rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                      valorInicial === amt
                        ? "border-[#10B981] bg-[#10B981]/15 text-[#10B981]"
                        : "border-[#334155] bg-[#0B1120] text-[#CBD5E1] hover:border-[#10B981]/60"
                    }`}
                  >
                    {brl(amt)}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Valor Inicial (R$)
                </label>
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
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Aporte Recorrente (R$)
                </label>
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
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Frequência dos Aportes
                </label>
                <select
                  value={frequenciaAporte}
                  onChange={(e) =>
                    setFrequenciaAporte(
                      e.target.value as "mensal" | "trimestral" | "semestral" | "anual" | "unico"
                    )
                  }
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F1F5F9]"
                >
                  <option value="mensal">Mensal</option>
                  <option value="trimestral">Trimestral</option>
                  <option value="semestral">Semestral</option>
                  <option value="anual">Anual</option>
                  <option value="unico">Aporte único (sem recorrência)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Puxar Título Vigente (Opcional)
                </label>
                <select
                  value={selectedOfferKey}
                  onChange={(e) => applyOfferPreset(e.target.value)}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F1F5F9]"
                >
                  {offers.map((o) => (
                    <option key={`${o.tipoTitulo}||${o.dataVencimento}`} value={`${o.tipoTitulo}||${o.dataVencimento}`}>
                      {o.tipoTitulo} · {fmtDate(o.dataVencimento)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Tipo de Título
                </label>
                <select
                  value={tipoTitulo}
                  onChange={(e) => setTipoTitulo(e.target.value)}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F1F5F9]"
                >
                  <option value="Tesouro Selic">Tesouro Selic</option>
                  <option value="Tesouro Prefixado">Tesouro Prefixado</option>
                  <option value="Tesouro Prefixado com Juros Semestrais">
                    Tesouro Prefixado c/ Juros Semestrais
                  </option>
                  <option value="Tesouro IPCA+">Tesouro IPCA+</option>
                  <option value="Tesouro IPCA+ com Juros Semestrais">
                    Tesouro IPCA+ c/ Juros Semestrais
                  </option>
                  <option value="Tesouro Renda+ Aposentadoria Extra">Tesouro RendA+</option>
                  <option value="Tesouro Educa+">Tesouro Educa+</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Taxa Contratada (% a.a.)
                </label>
                <input
                  type="number"
                  step={0.05}
                  value={taxaContratadaPct}
                  onChange={(e) => setTaxaContratadaPct(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Data de Aplicação
                </label>
                <input
                  type="date"
                  value={dataAplicacao}
                  onChange={(e) => setDataAplicacao(e.target.value)}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Data de Vencimento / Resgate
                </label>
                <input
                  type="date"
                  value={dataVencimento}
                  onChange={(e) => setDataVencimento(e.target.value)}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Premissa Selic (% a.a.)
                </label>
                <input
                  type="number"
                  step={0.25}
                  value={selicAnualPct}
                  onChange={(e) => setSelicAnualPct(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Premissa Inflação IPCA (% a.a.)
                </label>
                <input
                  type="number"
                  step={0.1}
                  value={inflacaoAnualPct}
                  onChange={(e) => setInflacaoAnualPct(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">
                  Taxa Adicional Instituição (% a.a.)
                </label>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={taxaAdicionalAnualPct}
                  onChange={(e) => setTaxaAdicionalAnualPct(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
                />
              </div>

              <div className="flex flex-col justify-end">
                <label className="mb-2 flex items-center gap-2 text-xs text-[#CBD5E1]">
                  <input
                    type="checkbox"
                    checked={resgateAntecipado}
                    onChange={(e) => setResgateAntecipado(e.target.checked)}
                    className="rounded border-[#334155] bg-[#0B1120]"
                  />
                  Simular resgate antecipado
                </label>
                <button
                  type="button"
                  onClick={runSimulation}
                  disabled={simLoading}
                  className="w-full rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                >
                  {simLoading ? "Calculando..." : "Simular Investimento"}
                </button>
              </div>
            </div>
          </div>

          {simError && (
            <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]">
              {simError}
            </div>
          )}

          {simResult && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs font-semibold text-[#94A3B8] uppercase">
                    Valor Líquido Final
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#22C55E]">
                    {brl(simResult.valorLiquidoFinal)}
                  </div>
                  <div className="mt-1 inline-flex items-center gap-1 font-mono text-xs tabular-nums text-[#4ADE80]">
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    {signedBrl(simResult.rentabilidadeLiquidaReais)} ({signedPct(simResult.rentabilidadeLiquidaPct)})
                  </div>
                </div>

                <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs font-semibold text-[#94A3B8] uppercase">
                    Total Investido / Bruto
                  </div>
                  <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#F1F5F9]">
                    {brl(simResult.totalInvestido)}
                  </div>
                  <div className="mt-1 font-mono text-xs tabular-nums text-[#7DD3FC]">
                    Bruto: {brl(simResult.valorBrutoFinal)} ({signedPct(simResult.rentabilidadeBrutaPct)})
                  </div>
                </div>

                <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs font-semibold text-[#94A3B8] uppercase">
                    Impostos e Custódia B3
                  </div>
                  <div className="mt-1.5 inline-flex items-center gap-1 font-mono text-xl font-bold tabular-nums text-[#F87171]">
                    <ArrowDownRight className="h-4 w-4" />
                    -{brl(simResult.valorIR + simResult.valorIOF + simResult.taxaCustodiaB3 + simResult.taxasAdicionais)}
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-[#CBD5E1]">
                    IR ({pct(simResult.aliquotaIR, 1)}): {brl(simResult.valorIR)} · IOF: {brl(simResult.valorIOF)} · B3:{" "}
                    {brl(simResult.taxaCustodiaB3)}
                  </div>
                </div>

                <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs font-semibold text-[#94A3B8] uppercase">
                    Ganho Real (Acima do IPCA)
                  </div>
                  <div
                    className={`mt-1.5 inline-flex items-center gap-1 font-mono text-2xl font-bold tabular-nums ${
                      simResult.ganhoRealReais >= 0 ? "text-[#4ADE80]" : "text-[#F87171]"
                    }`}
                  >
                    {simResult.ganhoRealReais >= 0 ? (
                      <ArrowUpRight className="h-5 w-5" />
                    ) : (
                      <ArrowDownRight className="h-5 w-5" />
                    )}
                    {signedPct(simResult.ganhoRealPct)}
                  </div>
                  <div className="mt-1 font-mono text-xs tabular-nums text-[#CBD5E1]">
                    Poder de compra: {signedBrl(simResult.ganhoRealReais)}
                  </div>
                </div>
              </div>

              <PlotlyChart
                title="Evolução da Aplicação ao Longo do Tempo"
                subtitle={`${simResult.input.tipoTitulo} · Prazo: ${simResult.prazoDiasCorridos} dias corridos (${simResult.prazoDiasUteis} d.u.)`}
                data={simChartData}
                layout={{ yaxis: { title: { text: "Patrimônio (R$)" }, gridcolor: "#334155" } }}
                source="Motor Quantitativo Radar de Investimentos (Projeção Hipotética)"
                csvExport={{
                  filename: "simulacao_investimento.csv",
                  headers: [
                    "Mes",
                    "Data",
                    "Total Investido",
                    "Saldo Bruto",
                    "IOF",
                    "IR",
                    "Custodia B3",
                    "Saldo Liquido",
                    "Ganho Real Liquido",
                  ],
                  rows: simResult.serie.map((s) => [
                    s.mes,
                    s.data,
                    s.totalInvestido,
                    s.saldoBruto,
                    s.iofEstimado,
                    s.irEstimado,
                    s.custodiaAcumulada,
                    s.saldoLiquido,
                    s.ganhoRealLiquido,
                  ]),
                }}
              />

              <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4 text-xs text-[#CBD5E1] space-y-1.5">
                <div className="flex items-center gap-2 font-semibold text-white">
                  <Info className="h-4 w-4 text-[#F59E0B]" />
                  Detalhamento Tributário e Metodológico
                </div>
                <p>• Tributação: {simResult.regraTributariaAplicada}</p>
                <p>• Custódia B3: {simResult.regraCustodiaAplicada}</p>
                <p>• Aviso: {simResult.avisoMetodologico}</p>
              </div>

              {simResult.lotsBreakdown && simResult.lotsBreakdown.length > 1 && (
                <div className="rounded-xl border border-[#334155] bg-[#1E293B] overflow-hidden">
                  <div className="border-b border-[#334155] px-5 py-3">
                    <h3 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-white">
                      Detalhamento de Tributação por Lote de Aporte ({simResult.lotsBreakdown.length} lotes)
                    </h3>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold text-[#94A3B8] uppercase">
                          <th className="px-4 py-2.5">Lote</th>
                          <th className="px-4 py-2.5">Aplicação</th>
                          <th className="px-4 py-2.5 text-right">Dias</th>
                          <th className="px-4 py-2.5 text-right">Principal</th>
                          <th className="px-4 py-2.5 text-right">Bruto</th>
                          <th className="px-4 py-2.5 text-right">IOF</th>
                          <th className="px-4 py-2.5 text-right">Alíquota IR</th>
                          <th className="px-4 py-2.5 text-right">IR</th>
                          <th className="px-4 py-2.5 text-right">Líquido</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#334155]/60">
                        {simResult.lotsBreakdown.slice(0, 24).map((lot) => (
                          <tr key={lot.id} className="hover:bg-[#0B1120]/50">
                            <td className="px-4 py-2 font-mono text-[#CBD5E1]">{lot.id}</td>
                            <td className="px-4 py-2 font-mono tabular-nums text-[#CBD5E1]">
                              {fmtDate(lot.applicationDate)}
                            </td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-[#94A3B8]">
                              {lot.calendarDays}d
                            </td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-white">
                              {brl(lot.principal)}
                            </td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-[#CBD5E1]">
                              {brl(lot.currentGrossValue)}
                            </td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-[#F87171]">
                              {brl(lot.iofAmount)}
                            </td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-[#F59E0B]">
                              {pct(lot.irRate * 100, 1)}
                            </td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-[#F87171]">
                              {brl(lot.irAmount)}
                            </td>
                            <td className="px-4 py-2 text-right font-mono font-bold tabular-nums text-[#4ADE80]">
                              {brl(lot.netValue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#334155] bg-[#1E293B] p-5 md:grid-cols-5">
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">Título Público Real</label>
              <select
                value={btOfferKey}
                onChange={(e) => setBtOfferKey(e.target.value)}
                className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F1F5F9]"
              >
                {offers.map((o) => (
                  <option key={`${o.tipoTitulo}||${o.dataVencimento}`} value={`${o.tipoTitulo}||${o.dataVencimento}`}>
                    {o.tipoTitulo} · Venc. {fmtDate(o.dataVencimento)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">Data Inicial</label>
              <input
                type="date"
                value={btDataInicio}
                onChange={(e) => setBtDataInicio(e.target.value)}
                className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">Valor Inicial (R$)</label>
              <input
                type="number"
                min={100}
                step={500}
                value={btValorInicial}
                onChange={(e) => setBtValorInicial(Number(e.target.value))}
                className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#94A3B8]">Aporte Mensal (R$)</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={btAporteMensal}
                  onChange={(e) => setBtAporteMensal(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
                />
                <button
                  type="button"
                  onClick={runBacktest}
                  disabled={btLoading}
                  className="shrink-0 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
                >
                  {btLoading ? "..." : "Rodar"}
                </button>
              </div>
            </div>
          </div>

          {btError && (
            <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]">
              {btError}
            </div>
          )}

          {btResult && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs text-[#94A3B8]">Total Aportado</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#F1F5F9]">
                    {brl(btResult.totalInvestido)}
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-[#94A3B8]">
                    {fmtDate(btResult.dataInicioReal)} até {fmtDate(btResult.dataFimReal)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs text-[#94A3B8]">Patrimônio Real a Mercado</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#4ADE80]">
                    {brl(btResult.valorBrutoFinal)}
                  </div>
                  <div className="mt-1 font-mono text-xs tabular-nums text-[#4ADE80]">
                    {signedPct(btResult.retornoBrutoPct)} bruto no período
                  </div>
                </div>
                <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs text-[#94A3B8]">PU Entrada → PU Atual</div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#F1F5F9]">
                    {brl(btResult.puInicial)} → {brl(btResult.puFinal)}
                  </div>
                  <div className="mt-1 text-xs text-[#94A3B8]">
                    Preços unitários oficiais do Tesouro
                  </div>
                </div>
                <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs text-[#94A3B8]">Quantidade Acumulada</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#7DD3FC]">
                    {btResult.quantidadeFinal.toFixed(4)} un.
                  </div>
                  <div className="mt-1 text-xs text-[#94A3B8]">
                    Compras mensais pelo PU Compra Manhã
                  </div>
                </div>
              </div>

              <PlotlyChart
                title="Backtest Histórico Real (PU Oficial Tesouro Transparente)"
                subtitle={`${btResult.tipoTitulo} (${fmtDate(btResult.dataVencimento)}) · Sem dados simulados`}
                data={btChartData}
                layout={{ yaxis: { title: { text: "Valor (R$)" }, gridcolor: "#334155" } }}
                source={btResult.source}
                updatedAt={btResult.fetchedAt}
                csvExport={{
                  filename: "backtest_real_tesouro.csv",
                  headers: ["Data", "Total Investido", "Valor Mercado Bruto", "PU Venda", "Taxa Venda"],
                  rows: btResult.serie.map((s) => [
                    s.data,
                    s.totalInvestido,
                    s.valorMercadoBruto,
                    s.puVenda,
                    s.taxaVenda,
                  ]),
                }}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
