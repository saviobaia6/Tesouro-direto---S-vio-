import type { Data } from "plotly.js-dist-min";
import { useMemo, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import type { MacroIndicators } from "../types/finance.ts";
import { fmtDate, num, pct } from "../utils/formatters.ts";

interface HistoricoMercadoViewProps {
  macro: MacroIndicators | null;
}

export function HistoricoMercadoView({ macro }: HistoricoMercadoViewProps) {
  const [windowDays, setWindowDays] = useState<number>(365);

  const cutoffIso = useMemo(() => {
    if (windowDays >= 9999) return "1900-01-01";
    const d = new Date();
    d.setDate(d.getDate() - windowDays);
    return d.toISOString().slice(0, 10);
  }, [windowDays]);

  const cdiFiltered = useMemo(
    () => (macro?.cdiSeries ?? []).filter((p) => p.date >= cutoffIso),
    [macro, cutoffIso]
  );
  const selicFiltered = useMemo(
    () => (macro?.selicSeries ?? []).filter((p) => p.date >= cutoffIso),
    [macro, cutoffIso]
  );
  const ipcaFiltered = useMemo(
    () => (macro?.ipcaSeries ?? []).filter((p) => p.date >= cutoffIso),
    [macro, cutoffIso]
  );
  const ptaxFiltered = useMemo(
    () => (macro?.ptaxSeries ?? []).filter((p) => p.date >= cutoffIso),
    [macro, cutoffIso]
  );

  const ratesTraces: Data[] = [
    {
      type: "scatter",
      mode: "lines",
      name: "CDI Anualizado (% a.a.)",
      x: cdiFiltered.map((p) => p.date),
      y: cdiFiltered.map((p) => p.annualPct),
      line: { color: "#3B82F6", width: 2.2 },
    },
    {
      type: "scatter",
      mode: "lines",
      name: "Selic Diária Anualizada (% a.a.)",
      x: selicFiltered.map((p) => p.date),
      y: selicFiltered.map((p) => p.annualPct),
      line: { color: "#10B981", width: 1.8, dash: "dot" },
    },
  ];

  const ipcaTraces: Data[] = [
    {
      type: "bar",
      name: "IPCA Mensal (%)",
      x: ipcaFiltered.map((p) => p.date),
      y: ipcaFiltered.map((p) => p.monthlyPct),
      marker: { color: "#F59E0B" },
    },
    {
      type: "scatter",
      mode: "lines+markers",
      name: "IPCA Acumulado 12m (%)",
      x: ipcaFiltered.map((p) => p.date),
      y: ipcaFiltered.map((p) => p.accum12mPct),
      yaxis: "y2",
      line: { color: "#EF4444", width: 2.2 },
    },
  ];

  const ptaxTraces: Data[] = [
    {
      type: "scatter",
      mode: "lines",
      name: "Dólar PTAX Venda (R$)",
      x: ptaxFiltered.map((p) => p.date),
      y: ptaxFiltered.map((p) => p.value),
      line: { color: "#38BDF8", width: 2.2 },
      fill: "tozeroy",
      fillcolor: "rgba(56, 189, 248, 0.08)",
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Histórico de Mercado (Banco Central SGS)
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Séries oficiais de Selic, CDI, IPCA e câmbio PTAX para análise macroeconômica.
          </p>
        </div>

        <div className="flex rounded-lg border border-[#1E2E4A] bg-[#0D1628] p-1">
          {[
            { label: "90D", days: 90 },
            { label: "180D", days: 180 },
            { label: "1 Ano", days: 365 },
            { label: "Máximo", days: 9999 },
          ].map((opt) => (
            <button
              key={opt.days}
              type="button"
              onClick={() => setWindowDays(opt.days)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                windowDays === opt.days
                  ? "bg-[#2563EB] text-white"
                  : "text-[#94A3B8] hover:text-[#F1F5F9]"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">Selic Meta Vigente</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#F1F5F9]">{pct(macro?.selicMeta)}</div>
          <div className="mt-1 text-[11px] text-[#64748B]">Data: {fmtDate(macro?.selicMetaDate)}</div>
        </div>
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">CDI Anualizado</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#3B82F6]">
            {pct(macro?.cdiAnualizado)}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">Data: {fmtDate(macro?.cdiDate)}</div>
        </div>
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">IPCA Acumulado 12m</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#F59E0B]">{pct(macro?.ipca12m)}</div>
          <div className="mt-1 text-[11px] text-[#64748B]">Ref.: {fmtDate(macro?.ipcaDate)}</div>
        </div>
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">PTAX Venda</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#10B981]">
            R$ {num(macro?.ptaxVenda, 4)}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">Ref.: {fmtDate(macro?.ptaxDate)}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <PlotlyChart
          title="Histórico CDI × Selic Diária Anualizada"
          subtitle="Taxas anuais equivalentes em base 252 dias úteis"
          data={ratesTraces}
          layout={{ yaxis: { title: { text: "Taxa (% a.a.)" }, gridcolor: "#1E2E4A" } }}
          source={macro?.source}
          updatedAt={macro?.fetchedAt}
          csvExport={{
            filename: "historico_cdi_selic_bcb.csv",
            headers: ["Data", "CDI Diario (%)", "CDI Anual (%)", "Fator Acumulado"],
            rows: cdiFiltered.map((p) => [p.date, p.dailyPct, p.annualPct, p.accumFactor]),
          }}
        />

        <PlotlyChart
          title="Inflação Oficial (IPCA Mensal e Acumulado 12m)"
          subtitle="Variação mensal (barras) e acumulado em 12 meses (linha)"
          data={ipcaTraces}
          layout={{
            yaxis: { title: { text: "IPCA Mensal (%)" }, gridcolor: "#1E2E4A" },
            yaxis2: {
              title: { text: "Acumulado 12m (%)" },
              overlaying: "y",
              side: "right",
              gridcolor: "transparent",
              tickfont: { color: "#EF4444", family: "JetBrains Mono, monospace", size: 11 },
            },
          }}
          source={macro?.source}
          updatedAt={macro?.fetchedAt}
          csvExport={{
            filename: "historico_ipca_bcb.csv",
            headers: ["Data", "IPCA Mensal (%)", "IPCA 12m (%)"],
            rows: ipcaFiltered.map((p) => [p.date, p.monthlyPct, p.accum12mPct]),
          }}
        />

        <div className="xl:col-span-2">
          <PlotlyChart
            title="Câmbio Dólar PTAX Venda (R$/USD)"
            subtitle="Cotação oficial de fechamento PTAX do Banco Central"
            data={ptaxTraces}
            height={320}
            layout={{ yaxis: { title: { text: "Cotação (R$)" }, gridcolor: "#1E2E4A" } }}
            source={macro?.source}
            updatedAt={macro?.fetchedAt}
            csvExport={{
              filename: "historico_ptax_bcb.csv",
              headers: ["Data", "PTAX Venda (R$)"],
              rows: ptaxFiltered.map((p) => [p.date, p.value]),
            }}
          />
        </div>
      </div>
    </div>
  );
}
