import { Check } from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import type { TesouroHistoryPoint, TesouroTitleOffer } from "../types/finance.ts";
import { brl, fmtDate, num, pct } from "../utils/formatters.ts";

interface ComparadorTitulosViewProps {
  offers: TesouroTitleOffer[];
  offersMeta: { source: string; fetchedAt: string } | null;
}

const PALETTE = ["#3B82F6", "#10B981", "#F59E0B", "#A855F7", "#EC4899"];

export function ComparadorTitulosView({ offers, offersMeta }: ComparadorTitulosViewProps) {
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [inicio, setInicio] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 2);
    return d.toISOString().slice(0, 10);
  });
  const [fim, setFim] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [seriesByKey, setSeriesByKey] = useState<Record<string, TesouroHistoryPoint[]>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (offers.length > 0 && selectedKeys.length === 0) {
      const defaults = [
        offers.find((o) => o.tipoTitulo === "Tesouro Selic"),
        offers.find((o) => o.tipoTitulo === "Tesouro Prefixado"),
        offers.find((o) => o.tipoTitulo === "Tesouro IPCA+"),
      ]
        .filter((o): o is TesouroTitleOffer => Boolean(o))
        .map((o) => `${o.tipoTitulo}||${o.dataVencimento}`);
      setSelectedKeys(defaults.length > 0 ? defaults : [`${offers[0].tipoTitulo}||${offers[0].dataVencimento}`]);
    }
  }, [offers, selectedKeys.length]);

  useEffect(() => {
    if (selectedKeys.length === 0) return;
    setLoading(true);
    Promise.all(
      selectedKeys.map(async (k) => {
        const [tipo, vencimento] = k.split("||");
        const res = await fetch(
          `/api/tesouro/history?tipo=${encodeURIComponent(tipo)}&vencimento=${encodeURIComponent(
            vencimento
          )}&inicio=${inicio}&fim=${fim}`
        );
        const json = await res.json();
        return { key: k, points: (json.points ?? []) as TesouroHistoryPoint[] };
      })
    )
      .then((results) => {
        const map: Record<string, TesouroHistoryPoint[]> = {};
        for (const r of results) map[r.key] = r.points;
        setSeriesByKey(map);
      })
      .finally(() => setLoading(false));
  }, [selectedKeys, inicio, fim]);

  const toggleKey = (k: string) => {
    setSelectedKeys((prev) => {
      if (prev.includes(k)) {
        return prev.length > 1 ? prev.filter((x) => x !== k) : prev;
      }
      if (prev.length >= 5) return [...prev.slice(1), k];
      return [...prev, k];
    });
  };

  const selectedOffers = selectedKeys
    .map((k) => {
      const [tipo, venc] = k.split("||");
      return offers.find((o) => o.tipoTitulo === tipo && o.dataVencimento === venc);
    })
    .filter((o): o is TesouroTitleOffer => Boolean(o));

  const rateTraces: Data[] = selectedKeys.map((k, idx) => {
    const pts = seriesByKey[k] ?? [];
    const label = k.replace("||", " ");
    return {
      type: "scatter",
      mode: "lines",
      name: label,
      x: pts.map((p) => p.dataBase),
      y: pts.map((p) => p.taxaCompraManha),
      line: { color: PALETTE[idx % PALETTE.length], width: 2.2 },
    };
  });

  const accumTraces: Data[] = selectedKeys.map((k, idx) => {
    const pts = (seriesByKey[k] ?? []).filter((p) => (p.puVendaManha ?? p.puBaseManha) !== null);
    const firstPu = pts[0] ? (pts[0].puVendaManha ?? pts[0].puBaseManha ?? 1) : 1;
    const label = k.replace("||", " ");
    return {
      type: "scatter",
      mode: "lines",
      name: label,
      x: pts.map((p) => p.dataBase),
      y: pts.map((p) => {
        const pu = p.puVendaManha ?? p.puBaseManha ?? firstPu;
        return Number((((pu / firstPu) - 1) * 100).toFixed(2));
      }),
      line: { color: PALETTE[idx % PALETTE.length], width: 2.2 },
    };
  });

  const maturityBars: Data[] = [
    {
      type: "bar",
      name: "Taxa Compra (% a.a.)",
      x: selectedOffers.map((o) => `${o.tipoTitulo}\n${fmtDate(o.dataVencimento)}`),
      y: selectedOffers.map((o) => o.taxaCompraManha ?? 0),
      marker: { color: selectedOffers.map((_, i) => PALETTE[i % PALETTE.length]) },
    },
  ];

  const csvRows = selectedKeys.flatMap((k) =>
    (seriesByKey[k] ?? []).map((p) => [
      p.tipoTitulo,
      p.dataVencimento,
      p.dataBase,
      p.taxaCompraManha,
      p.taxaVendaManha,
      p.puCompraManha,
      p.puVendaManha,
    ])
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F1F5F9]">
          Comparador de Títulos Públicos
        </h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Selecione de 2 a 5 títulos do Tesouro Direto para comparar taxas, preços unitários e rentabilidade acumulada real.
        </p>
      </div>

      {/* Controles */}
      <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs font-semibold text-[#CBD5E1]">
            Selecione os títulos ({selectedKeys.length}/5 ativos):
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-[#94A3B8]">
              Início
              <input
                type="date"
                value={inicio}
                onChange={(e) => setInicio(e.target.value)}
                className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-2.5 py-1.5 font-mono text-xs text-[#F1F5F9]"
              />
            </label>
            <label className="flex items-center gap-2 text-xs text-[#94A3B8]">
              Fim
              <input
                type="date"
                value={fim}
                onChange={(e) => setFim(e.target.value)}
                className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-2.5 py-1.5 font-mono text-xs text-[#F1F5F9]"
              />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 max-h-56 overflow-y-auto pr-1">
          {offers.map((o) => {
            const k = `${o.tipoTitulo}||${o.dataVencimento}`;
            const active = selectedKeys.includes(k);
            return (
              <button
                key={k}
                type="button"
                onClick={() => toggleKey(k)}
                className={`flex min-h-[44px] items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                  active
                    ? "border-[#D6A84B] bg-[#14243D] text-white"
                    : "border-[#1E2E4A] bg-[#0A111F] text-[#CBD5E1] hover:border-[#D6A84B]/50"
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate font-medium">{o.tipoTitulo}</div>
                  <div className="font-mono text-xs tabular-nums text-[#94A3B8]">
                    {fmtDate(o.dataVencimento)} · {o.taxaFormatada}
                  </div>
                </div>
                {active && <Check className="h-4 w-4 shrink-0 text-[#D6A84B]" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tabela Lado a Lado */}
      {selectedOffers.length > 0 && (
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1E2E4A] bg-[#0D1628] text-xs font-semibold text-[#94A3B8] uppercase">
                  <th className="px-4 py-3">Título</th>
                  <th className="px-4 py-3">Indexador</th>
                  <th className="px-4 py-3">Vencimento</th>
                  <th className="px-4 py-3 text-right">Taxa Compra</th>
                  <th className="px-4 py-3 text-right">PU Compra</th>
                  <th className="px-4 py-3 text-right">PU Venda</th>
                  <th className="px-4 py-3 text-right">Prazo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2E4A]/60">
                {selectedOffers.map((o) => (
                  <tr key={`${o.tipoTitulo}-${o.dataVencimento}`}>
                    <td className="px-4 py-3 font-medium text-[#F1F5F9]">{o.tipoTitulo}</td>
                    <td className="px-4 py-3 font-semibold text-[#3B82F6]">{o.indexador}</td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[#CBD5E1]">
                      {fmtDate(o.dataVencimento)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#10B981]">
                      {o.taxaFormatada}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F1F5F9]">
                      {brl(o.puCompraManha)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                      {brl(o.puVendaManha)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                      {num(o.prazoAnos, 1)} anos
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-8 text-center text-sm text-[#94A3B8]">
          Atualizando comparação histórica...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <PlotlyChart
            title="Comparação Histórica de Taxas"
            subtitle="Taxas anuais contratadas na compra ao longo do período selecionado"
            data={rateTraces}
            layout={{ yaxis: { title: { text: "Taxa (% a.a.)" }, gridcolor: "#1E2E4A" } }}
            source={offersMeta?.source}
            updatedAt={offersMeta?.fetchedAt}
            csvExport={{
              filename: "comparacao_taxas_titulos.csv",
              headers: ["Titulo", "Vencimento", "Data Base", "Taxa Compra", "Taxa Venda", "PU Compra", "PU Venda"],
              rows: csvRows,
            }}
          />

          <PlotlyChart
            title="Rentabilidade Acumulada Comparada (%)"
            subtitle="Desempenho real no PU de venda considerando marcação a mercado"
            data={accumTraces}
            layout={{ yaxis: { title: { text: "Rentabilidade (%)" }, gridcolor: "#1E2E4A" } }}
            source={offersMeta?.source}
            updatedAt={offersMeta?.fetchedAt}
            csvExport={{
              filename: "rentabilidade_acumulada_titulos.csv",
              headers: ["Titulo", "Vencimento", "Data Base", "Taxa Compra", "Taxa Venda", "PU Compra", "PU Venda"],
              rows: csvRows,
            }}
          />

          <div className="xl:col-span-2">
            <PlotlyChart
              title="Comparação entre Vencimentos e Taxas Atuais"
              subtitle="Taxas nominais ou reais contratadas por vencimento dos ativos selecionados"
              data={maturityBars}
              height={310}
              layout={{ yaxis: { title: { text: "Taxa (% a.a.)" }, gridcolor: "#1E2E4A" } }}
              source={offersMeta?.source}
              updatedAt={offersMeta?.fetchedAt}
              csvExport={{
                filename: "comparacao_vencimentos.csv",
                headers: ["Titulo", "Indexador", "Vencimento", "Taxa Compra", "PU Compra"],
                rows: selectedOffers.map((o) => [
                  o.tipoTitulo,
                  o.indexador,
                  o.dataVencimento,
                  o.taxaCompraManha,
                  o.puCompraManha,
                ]),
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
