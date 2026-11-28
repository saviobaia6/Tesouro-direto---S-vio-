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

        <div className="flex rounded-lg border border-[#334155] bg-[#0B1120] p-1">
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
              className={`min-h-[44px] rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
                  windowDays === opt.days
                    ? "bg-[#10B981] text-[#0B1120]"
                    : "text-[#CBD5E1] hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
          <div className="text-xs text-[#94A3B8]">Selic Meta Vigente</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F1F5F9]">{pct(macro?.selicMeta)}</div>
          <div className="mt-1 text-xs tabular-nums text-[#94A3B8]">Data: {fmtDate(macro?.selicMetaDate)}</div>
        </div>
        <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
          <div className="text-xs text-[#94A3B8]">CDI Anualizado</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#7DD3FC]">
            {pct(macro?.cdiAnualizado)}
          </div>
          <div className="mt-1 text-xs tabular-nums text-[#94A3B8]">Data: {fmtDate(macro?.cdiDate)}</div>
        </div>
        <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
          <div className="text-xs text-[#94A3B8]">IPCA Acumulado 12m</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F59E0B]">{pct(macro?.ipca12m)}</div>
          <div className="mt-1 text-xs tabular-nums text-[#94A3B8]">Ref.: {fmtDate(macro?.ipcaDate)}</div>
        </div>
        <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4">
          <div className="text-xs text-[#94A3B8]">PTAX Venda</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#4ADE80]">
            R$ {num(macro?.ptaxVenda, 4)}
          </div>
          <div className="mt-1 text-xs tabular-nums text-[#94A3B8]">Ref.: {fmtDate(macro?.ptaxDate)}</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <PlotlyChart
          title="Histórico CDI × Selic Diária Anualizada"
          subtitle="Taxas anuais equivalentes em base 252 dias úteis"
          data={ratesTraces}
          layout={{ yaxis: { title: { text: "Taxa (% a.a.)" }, gridcolor: "#334155" } }}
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
            yaxis: { title: { text: "IPCA Mensal (%)" }, gridcolor: "#334155" },
            yaxis2: {
              title: { text: "Acumulado 12m (%)" },
              overlaying: "y",
              side: "right",
              gridcolor: "transparent",
              tickfont: { color: "#F87171", family: "JetBrains Mono, monospace", size: 12 },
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
            layout={{ yaxis: { title: { text: "Cotação (R$)" }, gridcolor: "#334155" } }}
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
