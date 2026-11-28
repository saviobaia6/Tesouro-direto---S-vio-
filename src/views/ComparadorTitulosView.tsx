import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Plus,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useMemo, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import type { MacroIndicators, TesouroHistoryPoint, TesouroTitleOffer } from "../types/finance.ts";
import { brl, fmtDate, num, pct, signedBrl, signedPct } from "../utils/formatters.ts";
import {
  getOfferKey,
  REDEMPTION_HORIZONS,
  resolveOfferSemaphore,
  simulateOfferAtHorizon,
  type RedemptionHorizon,
  type SemaphoreTone,
} from "../utils/tesouroSimulator.ts";

interface ComparadorTitulosViewProps {
  offers: TesouroTitleOffer[];
  offersMeta: { source: string; fetchedAt: string } | null;
  macro?: MacroIndicators | null;
  initialSelectedKeys?: string[];
}

const PALETTE = ["#10B981", "#3B82F6", "#F59E0B", "#8B5CF6", "#EC4899"];

const SEMAPHORE_CARD_STYLE: Record<SemaphoreTone, string> = {
  emerald: "border-[#10B981]/60 text-[#10B981]",
  amber: "border-[#F59E0B]/60 text-[#F59E0B]",
  blue: "border-[#3B82F6]/60 text-[#60A5FA]",
  purple: "border-[#8B5CF6]/60 text-[#A78BFA]",
};

export function ComparadorTitulosView({
  offers,
  offersMeta,
  macro,
  initialSelectedKeys,
}: ComparadorTitulosViewProps) {
  const [selectedKeys, setSelectedKeys] = useState<string[]>(initialSelectedKeys ?? []);
  const [simAmount, setSimAmount] = useState<number>(1000);
  const [horizon, setHorizon] = useState<RedemptionHorizon>("vencimento");
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [basketWeights, setBasketWeights] = useState<Record<string, number>>({});

  const [inicio, setInicio] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 2);
    return d.toISOString().slice(0, 10);
  });
  const [fim, setFim] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [seriesByKey, setSeriesByKey] = useState<Record<string, TesouroHistoryPoint[]>>({});
  const [loading, setLoading] = useState(false);

  const selicRef = macro?.selicMeta ?? 11.25;
  const ipcaRef = macro?.ipca12m ?? 4.5;

  useEffect(() => {
    if (initialSelectedKeys && initialSelectedKeys.length > 0) {
      setSelectedKeys(initialSelectedKeys);
    }
  }, [initialSelectedKeys]);

  useEffect(() => {
    if (offers.length > 0 && selectedKeys.length === 0) {
      const defaults = [
        offers.find((o) => o.tipoTitulo === "Tesouro Selic"),
        offers.find((o) => o.tipoTitulo === "Tesouro Prefixado"),
        offers.find((o) => o.tipoTitulo === "Tesouro IPCA+"),
      ]
        .filter((o): o is TesouroTitleOffer => Boolean(o))
        .map((o) => getOfferKey(o));
      setSelectedKeys(defaults.length > 0 ? defaults : [getOfferKey(offers[0])]);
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

  const selectedOffers = useMemo(
    () =>
      selectedKeys
        .map((k) => {
          const [tipo, venc] = k.split("||");
          return offers.find((o) => o.tipoTitulo === tipo && o.dataVencimento === venc);
        })
        .filter((o): o is TesouroTitleOffer => Boolean(o)),
    [selectedKeys, offers]
  );

  // Sincroniza pesos padrão da cesta mista quando os selecionados mudam
  useEffect(() => {
    if (selectedOffers.length === 0) return;
    setBasketWeights((prev) => {
      const next: Record<string, number> = {};
      const missing = selectedOffers.some((o) => prev[getOfferKey(o)] === undefined);
      if (!missing && Object.keys(prev).length === selectedOffers.length) return prev;
      const even = Math.floor(100 / selectedOffers.length);
      const rem = 100 - even * selectedOffers.length;
      selectedOffers.forEach((o, idx) => {
        next[getOfferKey(o)] = idx === 0 ? even + rem : even;
      });
      return next;
    });
  }, [selectedOffers]);

  const simulations = useMemo(() => {
    return selectedOffers.map((offer) => {
      const key = getOfferKey(offer);
      const sim = simulateOfferAtHorizon({
        offer,
        amount: simAmount,
        horizon,
        selicAnnualPct: selicRef,
        ipcaAnnualPct: ipcaRef,
      });
      return { key, offer, sim };
    });
  }, [selectedOffers, simAmount, horizon, selicRef, ipcaRef]);

  const topNetKey = useMemo(() => {
    if (simulations.length === 0) return "";
    return [...simulations].sort((a, b) => b.sim.netValue - a.sim.netValue)[0]?.key ?? "";
  }, [simulations]);

  const topRealKey = useMemo(() => {
    if (simulations.length === 0) return "";
    return [...simulations].sort((a, b) => b.sim.realAnnualizedPct - a.sim.realAnnualizedPct)[0]?.key ?? "";
  }, [simulations]);

  const totalBasketWeight = selectedOffers.reduce(
    (acc, o) => acc + (basketWeights[getOfferKey(o)] ?? 0),
    0
  );

  const basketConsolidated = useMemo(() => {
    if (selectedOffers.length === 0 || totalBasketWeight <= 0) return [];
    return REDEMPTION_HORIZONS.map((h) => {
      let applied = 0;
      let net = 0;
      for (const offer of selectedOffers) {
        const w = basketWeights[getOfferKey(offer)] ?? 0;
        const alloc = (simAmount * w) / 100;
        const sim = simulateOfferAtHorizon({
          offer,
          amount: alloc,
          horizon: h.id,
          selicAnnualPct: selicRef,
          ipcaAnnualPct: ipcaRef,
        });
        applied += alloc;
        net += sim.netValue;
      }
      return {
        horizon: h.id,
        label: h.label,
        applied,
        net,
        profit: net - applied,
      };
    });
  }, [selectedOffers, basketWeights, totalBasketWeight, simAmount, selicRef, ipcaRef]);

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
      name: "Valor Líquido Estimado (R$)",
      x: simulations.map((s) => `${s.offer.tipoTitulo}\n${fmtDate(s.offer.dataVencimento)}`),
      y: simulations.map((s) => s.sim.netValue),
      marker: { color: simulations.map((_, i) => PALETTE[i % PALETTE.length]) },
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
        <h1 className="heading-page">Comparador de Títulos & Linha do Tempo de Resgate</h1>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Compare até 5 títulos do Tesouro Direto e simule exatamente quanto você retira líquido em 1 Dia, 3 Meses, 6 Meses, 1 Ano ou no Vencimento.
        </p>
      </div>

      {/* Simulador de Aporte + Seletor de Prazo de Resgate */}
      <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="comp-amount" className="text-xs font-semibold text-[#94A3B8]">
              Valor Aplicado Hoje (R$)
            </label>
            <input
              id="comp-amount"
              type="number"
              min={0}
              step={100}
              value={simAmount}
              onChange={(e) => setSimAmount(Math.max(0, Number(e.target.value)))}
              className="min-h-[44px] w-36 rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-sm font-bold tabular-nums text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
            />
            {[
              { label: "+R$ 100", fn: () => setSimAmount((v) => v + 100) },
              { label: "+R$ 500", fn: () => setSimAmount((v) => v + 500) },
              { label: "R$ 1.000", fn: () => setSimAmount(1000) },
              { label: "Limpar", fn: () => setSimAmount(0) },
            ].map((b) => (
              <button
                key={b.label}
                type="button"
                onClick={b.fn}
                className="min-h-[40px] rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-1.5 font-mono text-xs font-semibold tabular-nums text-[#F8FAFC] hover:border-[#10B981]"
              >
                {b.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {REDEMPTION_HORIZONS.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setHorizon(h.id)}
                className={`min-h-[40px] rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  horizon === h.id
                    ? "bg-[#10B981] text-[#0B1120]"
                    : "border border-[#334155] bg-[#0B1120] text-[#F8FAFC] hover:border-[#10B981]"
                }`}
              >
                {h.label}
              </button>
            ))}
          </div>
        </div>

        {/* Seleção de Títulos */}
        <div className="space-y-2 border-t border-[#334155] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#94A3B8]">
              Títulos em comparação ({selectedKeys.length}/5):
            </span>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-[#94A3B8]">
                Início
                <input
                  type="date"
                  value={inicio}
                  onChange={(e) => setInicio(e.target.value)}
                  className="rounded-xl border border-[#334155] bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-[#F8FAFC]"
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-[#94A3B8]">
                Fim
                <input
                  type="date"
                  value={fim}
                  onChange={(e) => setFim(e.target.value)}
                  className="rounded-xl border border-[#334155] bg-[#0B1120] px-2.5 py-1.5 font-mono text-xs text-[#F8FAFC]"
                />
              </label>
            </div>
          </div>

          <div className="grid max-h-52 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {offers.map((o) => {
              const k = getOfferKey(o);
              const active = selectedKeys.includes(k);
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => toggleKey(k)}
                  className={`flex min-h-[44px] items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                    active
                      ? "border-[#10B981] bg-[#0B1120] text-[#F8FAFC]"
                      : "border-[#334155] bg-[#0B1120]/60 text-[#94A3B8] hover:border-[#10B981]/50 hover:text-[#F8FAFC]"
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="truncate font-semibold text-[#F8FAFC]">{o.tipoTitulo}</div>
                    <div className="font-mono text-xs tabular-nums text-[#94A3B8]">
                      {fmtDate(o.dataVencimento)} · {o.taxaFormatada}
                    </div>
                  </div>
                  {active ? (
                    <Check className="h-4 w-4 shrink-0 text-[#10B981]" />
                  ) : (
                    <Plus className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Cards de Semáforo e Resgate Líquido Comparativo */}
      {simulations.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {simulations.map(({ key, offer, sim }) => {
            const sem = resolveOfferSemaphore({
              offer,
              horizon,
              isLongTermFilter: offer.prazoAnos > 5,
              isTopNetAbsolute: key === topNetKey,
              isTopRealReturn: key === topRealKey,
            });
            const isExpanded = Boolean(expandedKeys[key]);
            const toneClass = SEMAPHORE_CARD_STYLE[sem.tone];

            return (
              <div
                key={key}
                className={`rounded-2xl border ${toneClass.split(" ")[0]} bg-[#1E293B] p-4 space-y-3`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-['Plus_Jakarta_Sans'] text-base font-bold text-[#F8FAFC]">
                      {offer.tipoTitulo}
                    </h3>
                    <div className="font-mono text-xs tabular-nums text-[#94A3B8]">
                      Venc. {fmtDate(offer.dataVencimento)} · {offer.taxaFormatada}
                    </div>
                  </div>
                  {sem.tone === "emerald" ? (
                    <ShieldCheck className="h-5 w-5 shrink-0 text-[#10B981]" />
                  ) : sem.tone === "amber" ? (
                    <AlertTriangle className="h-5 w-5 shrink-0 text-[#F59E0B]" />
                  ) : sem.tone === "purple" ? (
                    <Award className="h-5 w-5 shrink-0 text-[#A78BFA]" />
                  ) : (
                    <TrendingUp className="h-5 w-5 shrink-0 text-[#60A5FA]" />
                  )}
                </div>

                <div className={`flex items-start gap-2 rounded-xl border border-current/25 bg-[#0B1120] px-3 py-2 text-xs font-semibold ${toneClass.split(" ")[1]}`}>
                  {sem.tone === "emerald" ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : sem.tone === "amber" ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <TrendingUp className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <span>{sem.badgeText}</span>
                </div>

                <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-3">
                  <div className="text-xs text-[#94A3B8]">
                    Resgate Líquido em{" "}
                    <span className="font-semibold text-[#F8FAFC]">
                      {REDEMPTION_HORIZONS.find((h) => h.id === horizon)?.label}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className="font-mono text-2xl font-extrabold tabular-nums text-[#10B981]">
                      {brl(sim.netValue)}
                    </span>
                    <span className="font-mono text-xs font-bold tabular-nums text-[#10B981]">
                      {signedBrl(sim.netProfit)}
                    </span>
                  </div>
                  {sim.iofAlert && (
                    <div className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-[#F59E0B]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>{sim.iofAlert}</span>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[#334155] bg-[#0B1120]/70">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => setExpandedKeys((p) => ({ ...p, [key]: !p[key] }))}
                    className="flex min-h-[40px] w-full items-center justify-between px-3 py-2 text-xs font-semibold text-[#F8FAFC]"
                  >
                    <span>Impostos (IOF / IR / B3)</span>
                    {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                  {isExpanded && (
                    <div className="space-y-1 border-t border-[#334155] px-3 py-2 font-mono text-xs tabular-nums">
                      <div className="flex justify-between">
                        <span className="font-sans text-[#94A3B8]">Bruto</span>
                        <span className="text-[#F8FAFC]">{brl(sim.grossValue)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-[#94A3B8]">IOF ({pct(sim.iofRatePct, 0)})</span>
                        <span className="text-[#F59E0B]">-{brl(sim.iofAmount)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-[#94A3B8]">IR ({pct(sim.irRatePct, 1)})</span>
                        <span className="text-[#F8FAFC]">-{brl(sim.irAmount)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-[#94A3B8]">Custódia B3</span>
                        <span className="text-[#F8FAFC]">-{brl(sim.custodyFee)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-[#94A3B8]">Ganho Real vs IPCA</span>
                        <span className="text-[#60A5FA]">{signedPct(sim.realReturnPct)}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Cesta Mista Rápida com os Títulos Selecionados */}
      {selectedOffers.length > 0 && (
        <section
          aria-label="Simulador de Cesta Mista"
          className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="heading-section text-[#F8FAFC]">
                Simulação de Cesta Mista ({brl(simAmount)} divididos entre os selecionados)
              </h2>
              <p className="text-xs text-[#94A3B8]">
                Soma atual dos pesos:{" "}
                <span
                  className={`font-mono font-bold tabular-nums ${
                    totalBasketWeight === 100 ? "text-[#10B981]" : "text-[#F59E0B]"
                  }`}
                >
                  {totalBasketWeight}%
                </span>
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {selectedOffers.map((o) => {
              const k = getOfferKey(o);
              const w = basketWeights[k] ?? 0;
              return (
                <div key={k} className="rounded-xl border border-[#334155] bg-[#0B1120] p-3 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-[#F8FAFC] truncate pr-2">
                      {o.tipoTitulo} ({o.dataVencimento.slice(0, 4)})
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#10B981]">
                      {w}% · {brl((simAmount * w) / 100)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={w}
                    onChange={(e) =>
                      setBasketWeights((prev) => ({ ...prev, [k]: Number(e.target.value) }))
                    }
                    className="w-full accent-[#10B981]"
                  />
                </div>
              );
            })}
          </div>

          {basketConsolidated.length > 0 && (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              {basketConsolidated.map((row) => (
                <div key={row.horizon} className="rounded-xl border border-[#334155] bg-[#0B1120] p-3">
                  <div className="text-xs text-[#94A3B8]">{row.label}</div>
                  <div className="mt-1 font-mono text-base font-bold tabular-nums text-[#10B981]">
                    {brl(row.net)}
                  </div>
                  <div className="font-mono text-xs tabular-nums text-[#F8FAFC]">
                    {signedBrl(row.profit)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Gráficos Históricos */}
      {loading ? (
        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-8 text-center text-sm text-[#94A3B8]">
          Atualizando comparação histórica...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <PlotlyChart
            title="Comparação Histórica de Taxas"
            subtitle="Taxas anuais contratadas na compra ao longo do período selecionado"
            data={rateTraces}
            layout={{ yaxis: { title: { text: "Taxa (% a.a.)" }, gridcolor: "#334155" } }}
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
            layout={{ yaxis: { title: { text: "Rentabilidade (%)" }, gridcolor: "#334155" } }}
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
              title={`Resgate Líquido Simulado por Título (${REDEMPTION_HORIZONS.find((h) => h.id === horizon)?.label})`}
              subtitle={`Comparativo líquido para aporte de ${brl(simAmount)} descontando IOF, IR e custódia B3`}
              data={maturityBars}
              height={310}
              layout={{ yaxis: { title: { text: "Valor Líquido (R$)" }, gridcolor: "#334155" } }}
              source={offersMeta?.source}
              updatedAt={offersMeta?.fetchedAt}
              csvExport={{
                filename: "comparacao_liquida_titulos.csv",
                headers: ["Titulo", "Vencimento", "Bruto", "IOF", "IR", "Custodia", "Liquido"],
                rows: simulations.map((s) => [
                  s.offer.tipoTitulo,
                  s.offer.dataVencimento,
                  s.sim.grossValue,
                  s.sim.iofAmount,
                  s.sim.irAmount,
                  s.sim.custodyFee,
                  s.sim.netValue,
                ]),
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
