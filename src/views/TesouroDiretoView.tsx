import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  GitCompare,
  GraduationCap,
  Layers,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useMemo, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import { classifyTesouroModality } from "../server/finance/taxAndCustody.ts";
import type {
  MacroIndicators,
  MtmAnalysisResult,
  TesouroHistoryPoint,
  TesouroTitleOffer,
} from "../types/finance.ts";
import { brl, downloadCsv, fmtDate, num, pct, signedBrl, signedPct } from "../utils/formatters.ts";
import {
  getOfferKey,
  REDEMPTION_HORIZONS,
  resolveOfferSemaphore,
  simulateOfferAtHorizon,
  type RedemptionHorizon,
  type SemaphoreTone,
} from "../utils/tesouroSimulator.ts";

interface TesouroDiretoViewProps {
  offers: TesouroTitleOffer[];
  offersMeta: { latestDate: string | null; fetchedAt: string; source: string } | null;
  macro?: MacroIndicators | null;
  onOpenComparator?: (keys: string[]) => void;
}

type TabKey = "ofertas" | "historico" | "mtm";
type HorizonBucket = "todos" | "curto" | "medio" | "longo";
type SortOption = "maior_liquido" | "menor_custo" | "vencimento_proximo" | "menor_risco";

interface BasketItem {
  key: string;
  weightPct: number;
}

const TONE_STYLES: Record<
  SemaphoreTone,
  {
    border: string;
    accentText: string;
    badgeBg: string;
    iconBg: string;
  }
> = {
  emerald: {
    border: "border-[#10B981]/60",
    accentText: "text-[#10B981]",
    badgeBg: "border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]",
    iconBg: "bg-[#10B981]/15 text-[#10B981]",
  },
  amber: {
    border: "border-[#F59E0B]/60",
    accentText: "text-[#F59E0B]",
    badgeBg: "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B]",
    iconBg: "bg-[#F59E0B]/15 text-[#F59E0B]",
  },
  blue: {
    border: "border-[#3B82F6]/60",
    accentText: "text-[#60A5FA]",
    badgeBg: "border-[#3B82F6]/35 bg-[#3B82F6]/10 text-[#60A5FA]",
    iconBg: "bg-[#3B82F6]/15 text-[#60A5FA]",
  },
  purple: {
    border: "border-[#8B5CF6]/60",
    accentText: "text-[#A78BFA]",
    badgeBg: "border-[#8B5CF6]/35 bg-[#8B5CF6]/10 text-[#A78BFA]",
    iconBg: "bg-[#8B5CF6]/15 text-[#A78BFA]",
  },
};

export function TesouroDiretoView({
  offers,
  offersMeta,
  macro,
  onOpenComparator,
}: TesouroDiretoViewProps) {
  const [tab, setTab] = useState<TabKey>("ofertas");

  // Simulador Rápido (Sticky Header)
  const [quickAmount, setQuickAmount] = useState<number>(1000);
  const [globalHorizon, setGlobalHorizon] = useState<RedemptionHorizon>("vencimento");
  const [cardHorizons, setCardHorizons] = useState<Record<string, RedemptionHorizon>>({});
  const [expandedTaxKeys, setExpandedTaxKeys] = useState<Record<string, boolean>>({});
  const [viewMode, setViewMode] = useState<"cards" | "tabela">("cards");

  // Barra de Filtros Inteligentes
  const [horizonBucket, setHorizonBucket] = useState<HorizonBucket>("todos");
  const [yearFilter, setYearFilter] = useState<string>("Todos");
  const [familyFilter, setFamilyFilter] = useState<string>("Todos");
  const [sortBy, setSortBy] = useState<SortOption>("maior_liquido");
  const [searchTerm, setSearchTerm] = useState("");

  // Comparar Selecionados (até 3)
  const [compareKeys, setCompareKeys] = useState<string[]>([]);
  const [showComparePanel, setShowComparePanel] = useState(false);

  // Modo Cesta (Carteira Mista)
  const [showBasketPanel, setShowBasketPanel] = useState(false);
  const [basket, setBasket] = useState<BasketItem[]>([]);

  // Aba Histórico
  const [selectedTitleKey, setSelectedTitleKey] = useState<string>("");
  const [histInicio, setHistInicio] = useState<string>(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 2);
    return d.toISOString().slice(0, 10);
  });
  const [historyPoints, setHistoryPoints] = useState<TesouroHistoryPoint[]>([]);
  const [historyMeta, setHistoryMeta] = useState<{ source: string; fetchedAt: string } | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Aba Marcação a Mercado (MtM)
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

  const selicRef = macro?.selicMeta ?? 11.25;
  const ipcaRef = macro?.ipca12m ?? 4.5;

  const families = useMemo(() => {
    const set = new Set(offers.map((o) => o.tipoTitulo));
    return ["Todos", ...Array.from(set)];
  }, [offers]);

  const maturityYears = useMemo(() => {
    const years = Array.from(new Set(offers.map((o) => o.dataVencimento.slice(0, 4)))).sort();
    return ["Todos", ...years];
  }, [offers]);

  const getEffectiveHorizon = (key: string): RedemptionHorizon => cardHorizons[key] ?? globalHorizon;

  const handleGlobalHorizonChange = (next: RedemptionHorizon) => {
    setGlobalHorizon(next);
    setCardHorizons({});
  };

  // Simulações individuais de todas as ofertas filtradas
  const filteredOffers = useMemo(() => {
    return offers.filter((o) => {
      if (familyFilter !== "Todos" && o.tipoTitulo !== familyFilter) return false;
      if (yearFilter !== "Todos" && !o.dataVencimento.startsWith(yearFilter)) return false;
      if (horizonBucket === "curto" && o.prazoAnos > 2) return false;
      if (horizonBucket === "medio" && (o.prazoAnos <= 2 || o.prazoAnos > 5)) return false;
      if (horizonBucket === "longo" && o.prazoAnos <= 5) return false;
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
  }, [offers, familyFilter, yearFilter, horizonBucket, searchTerm]);

  const simulatedList = useMemo(() => {
    const items = filteredOffers.map((offer) => {
      const key = getOfferKey(offer);
      const horizon = getEffectiveHorizon(key);
      const sim = simulateOfferAtHorizon({
        offer,
        amount: quickAmount,
        horizon,
        selicAnnualPct: selicRef,
        ipcaAnnualPct: ipcaRef,
      });
      return { offer, key, horizon, sim };
    });

    items.sort((a, b) => {
      if (sortBy === "maior_liquido") {
        return b.sim.netValue - a.sim.netValue;
      }
      if (sortBy === "menor_custo") {
        return a.sim.totalCosts - b.sim.totalCosts;
      }
      if (sortBy === "vencimento_proximo") {
        return a.offer.dataVencimento.localeCompare(b.offer.dataVencimento);
      }
      // menor_risco: prioriza Selic (liquidez diária sem MtM) depois menor prazo
      const aSelic = classifyTesouroModality(a.offer.tipoTitulo).modality === "SELIC" ? 0 : 1;
      const bSelic = classifyTesouroModality(b.offer.tipoTitulo).modality === "SELIC" ? 0 : 1;
      if (aSelic !== bSelic) return aSelic - bSelic;
      return a.offer.prazoAnos - b.offer.prazoAnos;
    });

    return items;
  }, [filteredOffers, cardHorizons, globalHorizon, quickAmount, selicRef, ipcaRef, sortBy]);

  // Destaques dinâmicos no conjunto filtrado atual
  const { topNetKey, topRealKey } = useMemo(() => {
    if (simulatedList.length === 0 || quickAmount <= 0) {
      return { topNetKey: "", topRealKey: "" };
    }
    const byNet = [...simulatedList].sort((a, b) => b.sim.netValue - a.sim.netValue);
    const byReal = [...simulatedList].sort(
      (a, b) => b.sim.realAnnualizedPct - a.sim.realAnnualizedPct
    );
    return {
      topNetKey: byNet[0]?.key ?? "",
      topRealKey: byReal[0]?.key ?? "",
    };
  }, [simulatedList, quickAmount]);

  // Pré-seleciona cesta padrão quando usuário abre Modo Cesta pela primeira vez
  const seedDefaultBasket = () => {
    const selic = offers.find((o) => o.tipoTitulo.toLowerCase().includes("selic"));
    const ipca = offers.find((o) => o.tipoTitulo === "Tesouro IPCA+");
    const pre = offers.find((o) => o.tipoTitulo === "Tesouro Prefixado");
    const chosen = [
      selic ? { key: getOfferKey(selic), weightPct: 40 } : null,
      ipca ? { key: getOfferKey(ipca), weightPct: 35 } : null,
      pre ? { key: getOfferKey(pre), weightPct: 25 } : null,
    ].filter((x): x is BasketItem => Boolean(x));

    if (chosen.length > 0) {
      const sum = chosen.reduce((acc, c) => acc + c.weightPct, 0);
      if (sum !== 100) {
        chosen[0].weightPct += 100 - sum;
      }
      setBasket(chosen);
    }
  };

  const toggleBasketItem = (key: string) => {
    setShowBasketPanel(true);
    setBasket((prev) => {
      const exists = prev.some((i) => i.key === key);
      if (exists) {
        return prev.filter((i) => i.key !== key);
      }
      const nextCount = prev.length + 1;
      const evenWeight = Math.floor(100 / nextCount);
      const remainder = 100 - evenWeight * nextCount;
      const next = [...prev.map((i) => ({ ...i })), { key, weightPct: evenWeight }];
      return next.map((item, idx) => ({
        ...item,
        weightPct: idx === 0 ? evenWeight + remainder : evenWeight,
      }));
    });
  };

  const normalizeBasketWeights = () => {
    setBasket((prev) => {
      if (prev.length === 0) return prev;
      const total = prev.reduce((acc, i) => acc + i.weightPct, 0);
      if (total <= 0) {
        const even = Math.floor(100 / prev.length);
        return prev.map((i, idx) => ({
          ...i,
          weightPct: idx === 0 ? even + (100 - even * prev.length) : even,
        }));
      }
      const scaled = prev.map((i) => ({
        ...i,
        weightPct: Math.round((i.weightPct / total) * 100),
      }));
      const diff = 100 - scaled.reduce((acc, i) => acc + i.weightPct, 0);
      scaled[0].weightPct = Math.max(0, scaled[0].weightPct + diff);
      return scaled;
    });
  };

  const basketTotalPct = basket.reduce((acc, i) => acc + i.weightPct, 0);

  const basketSummary = useMemo(() => {
    const resolvedItems = basket
      .map((item) => {
        const [tipo, venc] = item.key.split("||");
        const offer = offers.find((o) => o.tipoTitulo === tipo && o.dataVencimento === venc);
        return offer ? { ...item, offer } : null;
      })
      .filter((x): x is BasketItem & { offer: TesouroTitleOffer } => Boolean(x));

    if (resolvedItems.length === 0) return null;

    const horizonTotals = REDEMPTION_HORIZONS.map((h) => {
      let totalApplied = 0;
      let totalGross = 0;
      let totalNet = 0;
      let totalTax = 0;
      for (const item of resolvedItems) {
        const allocated = (quickAmount * item.weightPct) / 100;
        const sim = simulateOfferAtHorizon({
          offer: item.offer,
          amount: allocated,
          horizon: h.id,
          selicAnnualPct: selicRef,
          ipcaAnnualPct: ipcaRef,
        });
        totalApplied += allocated;
        totalGross += sim.grossValue;
        totalNet += sim.netValue;
        totalTax += sim.totalCosts;
      }
      return {
        horizon: h.id,
        label: h.label,
        totalApplied,
        totalGross,
        totalNet,
        totalTax,
        netProfit: totalNet - totalApplied,
        netPct: totalApplied > 0 ? ((totalNet - totalApplied) / totalApplied) * 100 : 0,
      };
    });

    const weightedAnnualGrossPct =
      basketTotalPct > 0
        ? resolvedItems.reduce((acc, item) => {
            const sim = simulateOfferAtHorizon({
              offer: item.offer,
              amount: 1000,
              horizon: "vencimento",
              selicAnnualPct: selicRef,
              ipcaAnnualPct: ipcaRef,
            });
            return acc + sim.effectiveAnnualRatePct * (item.weightPct / basketTotalPct);
          }, 0)
        : 0;

    const avgMaturityYears =
      basketTotalPct > 0
        ? resolvedItems.reduce(
            (acc, item) => acc + item.offer.prazoAnos * (item.weightPct / basketTotalPct),
            0
          )
        : 0;

    return {
      items: resolvedItems,
      horizonTotals,
      weightedAnnualGrossPct,
      avgMaturityYears,
    };
  }, [basket, offers, quickAmount, selicRef, ipcaRef, basketTotalPct]);

  const toggleCompareKey = (key: string) => {
    setCompareKeys((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= 3) return [...prev.slice(1), key];
      return [...prev, key];
    });
  };

  const comparedItems = useMemo(() => {
    return compareKeys
      .map((key) => {
        const [tipo, venc] = key.split("||");
        const offer = offers.find((o) => o.tipoTitulo === tipo && o.dataVencimento === venc);
        if (!offer) return null;
        return {
          key,
          offer,
          sim: simulateOfferAtHorizon({
            offer,
            amount: quickAmount,
            horizon: globalHorizon,
            selicAnnualPct: selicRef,
            ipcaAnnualPct: ipcaRef,
          }),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [compareKeys, offers, quickAmount, globalHorizon, selicRef, ipcaRef]);

  useEffect(() => {
    if (offers.length > 0 && !selectedTitleKey) {
      const pref = offers.find((o) => o.tipoTitulo === "Tesouro IPCA+") ?? offers[0];
      setSelectedTitleKey(getOfferKey(pref));
    }
    if (offers.length > 0 && !mtmTitleKey) {
      const prefMtm =
        offers.find((o) => o.tipoTitulo === "Tesouro IPCA+" && o.prazoAnos >= 4) ??
        offers.find((o) => o.tipoTitulo === "Tesouro Prefixado") ??
        offers[0];
      setMtmTitleKey(getOfferKey(prefMtm));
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
          x: mtmResult.cenarios.map(
            (c) => `${c.choqueBps > 0 ? "+" : ""}${c.choqueBps} bps (${pct(c.novaTaxaMercadoPct)})`
          ),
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="heading-page">Tesouro Direto — Simulador e Análise</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Simule quanto resgata líquido em cada prazo com cálculo oficial de IOF, IR regressivo e custódia B3.
          </p>
        </div>

        <div className="flex flex-wrap rounded-xl border border-[#334155] bg-[#1E293B] p-1">
          {[
            { id: "ofertas", label: "Títulos & Simulação" },
            { id: "historico", label: "Histórico Taxas & PU" },
            { id: "mtm", label: "Marcação a Mercado" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as TabKey)}
              className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                tab === item.id
                  ? "bg-[#10B981] text-[#0B1120]"
                  : "text-[#F8FAFC] hover:text-[#10B981]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === "ofertas" && (
        <div className="space-y-4">
          {/* Sticky Header de Simulação Rápida */}
          <div className="sticky top-14 md:top-0 z-20 rounded-2xl border border-[#334155] bg-[#0B1120]/95 p-3.5 shadow-xl backdrop-blur-md space-y-3">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                <label
                  htmlFor="td-quick-amount"
                  className="text-xs font-semibold text-[#94A3B8] whitespace-nowrap"
                >
                  Valor do Aporte (R$)
                </label>
                <input
                  id="td-quick-amount"
                  type="number"
                  min={0}
                  step={100}
                  value={quickAmount}
                  onChange={(e) => setQuickAmount(Math.max(0, Number(e.target.value)))}
                  className="min-h-[44px] w-36 rounded-xl border border-[#334155] bg-[#1E293B] px-3 py-2 font-mono text-sm font-bold tabular-nums text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: "+R$ 100", action: () => setQuickAmount((v) => v + 100) },
                    { label: "+R$ 500", action: () => setQuickAmount((v) => v + 500) },
                    { label: "R$ 1.000", action: () => setQuickAmount(1000) },
                    { label: "Limpar", action: () => setQuickAmount(0) },
                  ].map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      onClick={btn.action}
                      className="min-h-[40px] rounded-xl border border-[#334155] bg-[#1E293B] px-3 py-1.5 font-mono text-xs font-semibold tabular-nums text-[#F8FAFC] transition-colors hover:border-[#10B981] hover:text-[#10B981]"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!showBasketPanel && basket.length === 0) {
                      seedDefaultBasket();
                    }
                    setShowBasketPanel((v) => !v);
                  }}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                    showBasketPanel
                      ? "border-[#F59E0B] bg-[#F59E0B] text-[#0B1120]"
                      : "border-[#F59E0B]/60 bg-[#1E293B] text-[#F59E0B] hover:bg-[#F59E0B]/10"
                  }`}
                >
                  <Layers className="h-4 w-4" />
                  Dividir {brl(quickAmount || 1000)} (Montar Cesta · {basket.length})
                </button>

                <button
                  type="button"
                  onClick={() => setShowComparePanel((v) => !v)}
                  disabled={compareKeys.length === 0}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#10B981] disabled:opacity-50"
                >
                  <GitCompare className="h-4 w-4 text-[#10B981]" />
                  Comparar Selecionados ({compareKeys.length}/3)
                </button>
              </div>
            </div>

            {/* Seletor Global de Prazo de Resgate */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#334155]/70 pt-2.5">
              <span className="text-xs font-semibold text-[#94A3B8]">
                Se eu aplicar hoje, quanto retiro em:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {REDEMPTION_HORIZONS.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => handleGlobalHorizonChange(h.id)}
                    className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-semibold whitespace-nowrap transition-colors ${
                      globalHorizon === h.id
                        ? "bg-[#10B981] text-[#0B1120]"
                        : "border border-[#334155] bg-[#1E293B] text-[#F8FAFC] hover:border-[#10B981]"
                    }`}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Barra de Filtros Inteligentes e Compacta (Mobile-First) */}
          <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4 space-y-3">
            {/* Linha 1: Horizonte de Prazo */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#94A3B8] mr-1">Horizonte:</span>
              <div className="flex flex-wrap gap-1.5 overflow-x-auto">
                {[
                  { id: "todos", label: "Todos" },
                  { id: "curto", label: "Curto Prazo (até 2 anos)" },
                  { id: "medio", label: "Médio Prazo (2 a 5 anos)" },
                  { id: "longo", label: "Longo Prazo (+5 anos)" },
                ].map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setHorizonBucket(chip.id as HorizonBucket)}
                    className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      horizonBucket === chip.id
                        ? "bg-[#10B981] text-[#0B1120]"
                        : "border border-[#334155] bg-[#0B1120] text-[#F8FAFC] hover:border-[#10B981]"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Linha 2: Ano de Vencimento dinâmico */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[#94A3B8] mr-1">Vencimento:</span>
              {maturityYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setYearFilter(yr)}
                  className={`min-h-[36px] rounded-lg px-2.5 py-1 font-mono text-xs font-semibold tabular-nums whitespace-nowrap transition-colors ${
                    yearFilter === yr
                      ? "bg-[#F59E0B] text-[#0B1120]"
                      : "border border-[#334155] bg-[#0B1120] text-[#94A3B8] hover:text-[#F8FAFC]"
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>

            {/* Linha 3: Família, Ordenação, Busca, Modo de Visualização e CSV */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              <select
                aria-label="Filtrar por tipo de título"
                value={familyFilter}
                onChange={(e) => setFamilyFilter(e.target.value)}
                className="min-h-[44px] rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
              >
                {families.map((f) => (
                  <option key={f} value={f}>
                    {f === "Todos" ? "Todas as famílias" : f}
                  </option>
                ))}
              </select>

              <select
                aria-label="Ordenação rápida"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="min-h-[44px] rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
              >
                <option value="maior_liquido">Ordenar: Maior Retorno Líquido</option>
                <option value="menor_custo">Ordenar: Menor Custo / Taxa B3</option>
                <option value="vencimento_proximo">Ordenar: Vencimento Mais Próximo</option>
                <option value="menor_risco">Ordenar: Menor Risco (Liquidez Diária)</option>
              </select>

              <div className="relative">
                <Search className="absolute top-3.5 left-3 h-4 w-4 text-[#94A3B8]" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar título ou ano..."
                  className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] py-2 pr-3 pl-9 text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#10B981] focus:outline-none"
                />
              </div>

              <div className="flex rounded-xl border border-[#334155] bg-[#0B1120] p-1">
                <button
                  type="button"
                  onClick={() => setViewMode("cards")}
                  className={`flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                    viewMode === "cards" ? "bg-[#10B981] text-[#0B1120]" : "text-[#94A3B8]"
                  }`}
                >
                  Cards
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("tabela")}
                  className={`flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                    viewMode === "tabela" ? "bg-[#10B981] text-[#0B1120]" : "text-[#94A3B8]"
                  }`}
                >
                  Tabela
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    "tesouro_direto_simulado.csv",
                    [
                      "Titulo",
                      "Indexador",
                      "Vencimento",
                      "Taxa Compra",
                      "Aporte Simulado",
                      "Prazo Simulado",
                      "Bruto Estimado",
                      "IOF",
                      "IR",
                      "Custodia B3",
                      "Liquido Estimado",
                    ],
                    simulatedList.map(({ offer, horizon, sim }) => [
                      offer.tipoTitulo,
                      offer.indexador,
                      offer.dataVencimento,
                      offer.taxaFormatada,
                      sim.amountApplied,
                      horizon,
                      sim.grossValue,
                      sim.iofAmount,
                      sim.irAmount,
                      sim.custodyFee,
                      sim.netValue,
                    ])
                  )
                }
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#10B981]"
              >
                <Download className="h-4 w-4 text-[#10B981]" />
                Exportar CSV ({simulatedList.length})
              </button>
            </div>
          </div>

          {/* Modo Cesta — Carteira Mista */}
          {showBasketPanel && (
            <section
              aria-label="Modo Cesta de Títulos"
              className="rounded-2xl border border-[#F59E0B]/50 bg-[#1E293B] p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="heading-section flex items-center gap-2 text-[#F8FAFC]">
                    <Sparkles className="h-4 w-4 text-[#F59E0B]" />
                    Modo Cesta — Dividir {brl(quickAmount)} em Carteira Mista
                  </h2>
                  <p className="mt-0.5 text-xs text-[#94A3B8]">
                    Ajuste os percentuais entre os títulos adicionados e veja o rendimento líquido consolidado em cada prazo.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={seedDefaultBasket}
                    className="min-h-[40px] rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]"
                  >
                    Cesta Equilibrada (Selic + IPCA+ + Pre)
                  </button>
                  {basket.length > 0 && basketTotalPct !== 100 && (
                    <button
                      type="button"
                      onClick={normalizeBasketWeights}
                      className="min-h-[40px] rounded-xl bg-[#F59E0B] px-3 py-1.5 text-xs font-bold text-[#0B1120]"
                    >
                      Normalizar para 100%
                    </button>
                  )}
                </div>
              </div>

              {/* Barra de Progresso até 100% */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#94A3B8]">Alocação Total da Cesta</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      basketTotalPct === 100
                        ? "text-[#10B981]"
                        : basketTotalPct > 100
                          ? "text-[#EF4444]"
                          : "text-[#F59E0B]"
                    }`}
                  >
                    {basketTotalPct}% / 100% ({brl((quickAmount * basketTotalPct) / 100)})
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#0B1120]">
                  <div
                    className={`h-full transition-all ${
                      basketTotalPct === 100
                        ? "bg-[#10B981]"
                        : basketTotalPct > 100
                          ? "bg-[#EF4444]"
                          : "bg-[#F59E0B]"
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, basketTotalPct))}%` }}
                  />
                </div>
              </div>

              {basketSummary ? (
                <>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {basketSummary.items.map((item) => (
                      <div
                        key={item.key}
                        className="rounded-xl border border-[#334155] bg-[#0B1120] p-3.5 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-[#F8FAFC]">
                              {item.offer.tipoTitulo} · {fmtDate(item.offer.dataVencimento)}
                            </div>
                            <div className="font-mono text-xs tabular-nums text-[#10B981]">
                              {item.offer.taxaFormatada}
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remover ${item.offer.tipoTitulo} da cesta`}
                            onClick={() =>
                              setBasket((prev) => prev.filter((b) => b.key !== item.key))
                            }
                            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#EF4444]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between font-mono text-xs tabular-nums">
                            <span className="text-[#94A3B8]">Peso: {item.weightPct}%</span>
                            <span className="font-bold text-[#F8FAFC]">
                              {brl((quickAmount * item.weightPct) / 100)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            aria-label={`Percentual de ${item.offer.tipoTitulo}`}
                            value={item.weightPct}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setBasket((prev) =>
                                prev.map((b) => (b.key === item.key ? { ...b, weightPct: val } : b))
                              );
                            }}
                            className="w-full accent-[#10B981]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Consolidado da Cesta nos 5 Prazos */}
                  <div className="space-y-2 border-t border-[#334155] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#F8FAFC]">
                        Projeção Líquida Consolidada da Cesta (Taxa Média Ponderada:{" "}
                        <span className="font-mono text-[#10B981] tabular-nums">
                          {pct(basketSummary.weightedAnnualGrossPct)} a.a.
                        </span>{" "}
                        · Prazo Médio:{" "}
                        <span className="font-mono tabular-nums">
                          {num(basketSummary.avgMaturityYears, 1)} anos
                        </span>
                        )
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                      {basketSummary.horizonTotals.map((ht) => (
                        <div
                          key={ht.horizon}
                          className="rounded-xl border border-[#334155] bg-[#0B1120] p-3"
                        >
                          <div className="text-xs font-semibold text-[#94A3B8]">{ht.label}</div>
                          <div className="mt-1 font-mono text-base font-bold tabular-nums text-[#10B981]">
                            {brl(ht.totalNet)}
                          </div>
                          <div className="mt-0.5 font-mono text-xs tabular-nums text-[#F8FAFC]">
                            {signedBrl(ht.netProfit)} ({signedPct(ht.netPct)})
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-dashed border-[#334155] bg-[#0B1120] p-4 text-center text-xs text-[#94A3B8]">
                  Clique em <strong className="text-[#F8FAFC]">+ Adicionar à Cesta</strong> em qualquer título abaixo ou use o botão <strong className="text-[#F59E0B]">Cesta Equilibrada</strong>.
                </div>
              )}
            </section>
          )}

          {/* Painel Comparar Selecionados (até 3) */}
          {showComparePanel && comparedItems.length > 0 && (
            <section
              aria-label="Comparação lado a lado de títulos selecionados"
              className="rounded-2xl border border-[#10B981]/50 bg-[#1E293B] p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="heading-section text-[#F8FAFC]">
                    Comparação Lado a Lado ({comparedItems.length} títulos · Aporte {brl(quickAmount)})
                  </h2>
                  <p className="text-xs text-[#94A3B8]">
                    Prazo simulado atual:{" "}
                    <strong className="text-[#10B981]">
                      {REDEMPTION_HORIZONS.find((h) => h.id === globalHorizon)?.label}
                    </strong>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {onOpenComparator && (
                    <button
                      type="button"
                      onClick={() => onOpenComparator(compareKeys)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#10B981] px-3.5 py-1.5 text-xs font-bold text-[#0B1120]"
                    >
                      <GitCompare className="h-4 w-4" />
                      Abrir no Comparador Completo
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCompareKeys([])}
                    className="min-h-[40px] rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-1.5 text-xs font-semibold text-[#94A3B8] hover:text-[#F8FAFC]"
                  >
                    Limpar Seleção
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#334155]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold uppercase text-[#94A3B8]">
                      <th className="px-4 py-3">Título</th>
                      <th className="px-4 py-3 text-right">Taxa Contratada</th>
                      <th className="px-4 py-3 text-right">Bruto Est.</th>
                      <th className="px-4 py-3 text-right">IOF</th>
                      <th className="px-4 py-3 text-right">IR ({`%`})</th>
                      <th className="px-4 py-3 text-right">Custódia B3</th>
                      <th className="px-4 py-3 text-right">Líquido no Bolso</th>
                      <th className="px-4 py-3 text-right">Lucro Líquido</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#334155]/60">
                    {comparedItems.map(({ key, offer, sim }) => (
                      <tr key={key} className="hover:bg-[#0B1120]/50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#F8FAFC]">{offer.tipoTitulo}</div>
                          <div className="font-mono text-xs tabular-nums text-[#94A3B8]">
                            Venc. {fmtDate(offer.dataVencimento)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F8FAFC]">
                          {offer.taxaFormatada}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F8FAFC]">
                          {brl(sim.grossValue)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F59E0B]">
                          {brl(sim.iofAmount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                          {brl(sim.irAmount)} ({pct(sim.irRatePct, 1)})
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#94A3B8]">
                          {brl(sim.custodyFee)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#10B981]">
                          {brl(sim.netValue)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#10B981]">
                          {signedBrl(sim.netProfit)} ({signedPct(sim.netReturnPct)})
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Lista em Cards Inteligentes ou Tabela */}
          {viewMode === "cards" ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {simulatedList.map(({ offer, key, horizon, sim }) => {
                const mod = classifyTesouroModality(offer.tipoTitulo);
                const semaphore = resolveOfferSemaphore({
                  offer,
                  horizon,
                  isLongTermFilter: horizonBucket === "longo",
                  isTopNetAbsolute: key === topNetKey,
                  isTopRealReturn: key === topRealKey,
                });
                const toneStyle = TONE_STYLES[semaphore.tone];
                const isSelectedCompare = compareKeys.includes(key);
                const isInBasket = basket.some((b) => b.key === key);
                const isTaxOpen = Boolean(expandedTaxKeys[key]);

                const ObjectiveIcon =
                  semaphore.tone === "amber"
                    ? AlertTriangle
                    : semaphore.tone === "purple" && horizon === "vencimento" && key === topNetKey
                      ? Award
                      : mod.modality === "SELIC"
                        ? ShieldCheck
                        : mod.modality === "RENDA_MAIS" || mod.modality === "EDUCA_MAIS"
                          ? GraduationCap
                          : mod.modality === "PREFIXADO" || mod.modality === "PREFIXADO_JUROS"
                            ? Lock
                            : TrendingUp;

                return (
                  <article
                    key={key}
                    className={`flex flex-col justify-between rounded-2xl border ${toneStyle.border} bg-[#1E293B] p-4 sm:p-5 space-y-4`}
                  >
                    <div className="space-y-3">
                      {/* Cabeçalho do Card + Checkbox Comparação */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className={`mt-0.5 rounded-xl p-2 shrink-0 ${toneStyle.iconBg}`}>
                            <ObjectiveIcon className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-['Plus_Jakarta_Sans'] text-base font-bold text-[#F8FAFC] leading-snug">
                              {offer.tipoTitulo}
                            </h3>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#94A3B8]">
                              <span className="font-mono tabular-nums">
                                Venc. {fmtDate(offer.dataVencimento)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {num(offer.prazoAnos, 1)} anos
                              </span>
                            </div>
                          </div>
                        </div>

                        <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-xl border border-[#334155] bg-[#0B1120] px-2.5 py-1 text-xs font-semibold text-[#F8FAFC] hover:border-[#10B981]">
                          <input
                            type="checkbox"
                            checked={isSelectedCompare}
                            onChange={() => toggleCompareKey(key)}
                            className="h-4 w-4 accent-[#10B981]"
                          />
                          <span>Comparar</span>
                        </label>
                      </div>

                      {/* Selo Dinâmico do Semáforo */}
                      <div className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-semibold leading-snug ${toneStyle.badgeBg}`}>
                        {semaphore.tone === "emerald" ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                        ) : semaphore.tone === "amber" ? (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        ) : (
                          <ObjectiveIcon className="mt-0.5 h-4 w-4 shrink-0" />
                        )}
                        <span>{semaphore.badgeText}</span>
                      </div>

                      {/* Taxa Contratada & PU */}
                      <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[#334155]/80 bg-[#0B1120] p-3">
                        <div>
                          <div className="text-xs text-[#94A3B8]">Taxa Contratada</div>
                          <div className={`mt-0.5 font-mono text-base font-bold tabular-nums ${toneStyle.accentText}`}>
                            {offer.taxaFormatada}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-[#94A3B8]">Objetivo</div>
                          <div className="mt-0.5 text-xs font-semibold text-[#F8FAFC]">
                            {semaphore.goalLabel}
                          </div>
                        </div>
                      </div>

                      {/* Seletor Individual de Prazo de Resgate */}
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-[#94A3B8]">
                          Simular resgate em:
                        </div>
                        <div className="grid grid-cols-5 gap-1 rounded-xl border border-[#334155] bg-[#0B1120] p-1">
                          {REDEMPTION_HORIZONS.map((h) => (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() =>
                                setCardHorizons((prev) => ({ ...prev, [key]: h.id }))
                              }
                              className={`min-h-[34px] rounded-lg px-1 py-1 text-xs font-semibold transition-colors ${
                                horizon === h.id
                                  ? "bg-[#10B981] text-[#0B1120]"
                                  : "text-[#94A3B8] hover:text-[#F8FAFC]"
                              }`}
                            >
                              {h.shortLabel}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Destaque Valor Líquido no Bolso */}
                      <div className="rounded-xl border border-[#10B981]/30 bg-[#0B1120] p-3.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-semibold text-[#94A3B8]">
                            Valor Líquido Final no Bolso
                          </span>
                          <span className="font-mono text-xs tabular-nums text-[#94A3B8]">
                            {sim.effectiveDays}d ({sim.businessDays} d.u.)
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-mono text-2xl font-extrabold tabular-nums text-[#10B981]">
                            {brl(sim.netValue)}
                          </span>
                          <span className="font-mono text-xs font-bold tabular-nums text-[#10B981]">
                            Lucro {signedBrl(sim.netProfit)} ({signedPct(sim.netReturnPct)})
                          </span>
                        </div>

                        {sim.iofAlert && (
                          <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2.5 py-1.5 text-xs font-semibold text-[#F59E0B]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>{sim.iofAlert}</span>
                          </div>
                        )}

                        {semaphore.mtmWarning && horizon === "vencimento" && (
                          <div className="mt-2 flex items-start gap-1.5 text-xs text-[#94A3B8]">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#F59E0B]" />
                            <span>{semaphore.mtmWarning}</span>
                          </div>
                        )}
                      </div>

                      {/* Accordion Expansível para Detalhes de Impostos (IOF / IR / Custódia B3) */}
                      <div className="rounded-xl border border-[#334155] bg-[#0B1120]/70">
                        <button
                          type="button"
                          aria-expanded={isTaxOpen}
                          onClick={() =>
                            setExpandedTaxKeys((prev) => ({ ...prev, [key]: !prev[key] }))
                          }
                          className="flex min-h-[42px] w-full items-center justify-between px-3 py-2 text-xs font-semibold text-[#F8FAFC]"
                        >
                          <span>Detalhes de Bruto, IOF, IR e Custódia B3</span>
                          {isTaxOpen ? (
                            <ChevronUp className="h-4 w-4 text-[#94A3B8]" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-[#94A3B8]" />
                          )}
                        </button>
                        {isTaxOpen && (
                          <div className="space-y-1.5 border-t border-[#334155] px-3 py-2.5 text-xs">
                            <div className="flex justify-between font-mono tabular-nums">
                              <span className="font-sans text-[#94A3B8]">Valor Bruto Estimado</span>
                              <span className="text-[#F8FAFC]">{brl(sim.grossValue)}</span>
                            </div>
                            <div className="flex justify-between font-mono tabular-nums">
                              <span className="font-sans text-[#94A3B8]">
                                IOF ({pct(sim.iofRatePct, 0)})
                              </span>
                              <span className="text-[#F59E0B]">-{brl(sim.iofAmount)}</span>
                            </div>
                            <div className="flex justify-between font-mono tabular-nums">
                              <span className="font-sans text-[#94A3B8]">
                                IR Regressivo ({pct(sim.irRatePct, 1)})
                              </span>
                              <span className="text-[#F8FAFC]">-{brl(sim.irAmount)}</span>
                            </div>
                            <div className="flex justify-between font-mono tabular-nums">
                              <span className="font-sans text-[#94A3B8]">
                                Custódia B3 ({pct(sim.custodyAnnualRatePct)} a.a.)
                              </span>
                              <span className="text-[#F8FAFC]">-{brl(sim.custodyFee)}</span>
                            </div>
                            <div className="flex justify-between border-t border-[#334155]/70 pt-1.5 font-mono tabular-nums">
                              <span className="font-sans text-[#94A3B8]">Ganho Real vs IPCA</span>
                              <span className="text-[#60A5FA]">
                                {signedPct(sim.realReturnPct)} ({pct(sim.realAnnualizedPct)} a.a.)
                              </span>
                            </div>
                            <p className="pt-1 text-xs text-[#94A3B8]">{sim.custodyDescription}</p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Ações Inferiores do Card */}
                    <div className="flex items-center justify-between gap-2 border-t border-[#334155] pt-3">
                      <button
                        type="button"
                        onClick={() => toggleBasketItem(key)}
                        className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                          isInBasket
                            ? "border-[#10B981] bg-[#10B981]/15 text-[#10B981]"
                            : "border-[#F59E0B]/50 bg-[#0B1120] text-[#F59E0B] hover:bg-[#F59E0B]/10"
                        }`}
                      >
                        {isInBasket ? (
                          <>
                            <Check className="h-4 w-4" />
                            Na Cesta
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" />
                            Adicionar à Cesta
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTitleKey(key);
                          setTab("historico");
                        }}
                        className="min-h-[42px] rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#10B981]"
                      >
                        Histórico
                      </button>
                    </div>
                  </article>
                );
              })}

              {simulatedList.length === 0 && (
                <div className="col-span-full rounded-2xl border border-[#334155] bg-[#1E293B] p-8 text-center text-sm text-[#94A3B8]">
                  Nenhum título encontrado para os filtros aplicados. Tente ampliar o horizonte ou limpar os filtros.
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[#334155] bg-[#1E293B]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold uppercase tracking-wider text-[#94A3B8]">
                      <th className="px-4 py-3">Título</th>
                      <th className="px-4 py-3">Taxa Contratada</th>
                      <th className="px-4 py-3">Vencimento</th>
                      <th className="px-4 py-3 text-right">Bruto ({brl(quickAmount)})</th>
                      <th className="px-4 py-3 text-right">IOF + IR + B3</th>
                      <th className="px-4 py-3 text-right">Líquido no Bolso</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#334155]/60">
                    {simulatedList.map(({ offer, key, sim }) => (
                      <tr key={key} className="hover:bg-[#0B1120]/50">
                        <td className="px-4 py-3 font-semibold text-[#F8FAFC]">{offer.tipoTitulo}</td>
                        <td className="px-4 py-3 font-mono font-semibold tabular-nums text-[#10B981]">
                          {offer.taxaFormatada}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-[#94A3B8]">
                          {fmtDate(offer.dataVencimento)} ({num(offer.prazoAnos, 1)}a)
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F8FAFC]">
                          {brl(sim.grossValue)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F59E0B]">
                          -{brl(sim.totalCosts)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#10B981]">
                          {brl(sim.netValue)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleBasketItem(key)}
                            className="mr-3 text-xs font-semibold text-[#F59E0B] hover:underline"
                          >
                            + Cesta
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTitleKey(key);
                              setTab("historico");
                            }}
                            className="text-xs font-semibold text-[#10B981] hover:underline"
                          >
                            Histórico
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-[#334155] px-4 py-2.5 text-xs tabular-nums text-[#94A3B8]">
                Fonte: {offersMeta?.source ?? "Tesouro Transparente (CKAN)"} · Data-base:{" "}
                {fmtDate(offersMeta?.latestDate)}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "historico" && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end gap-4 rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
            <div className="min-w-[260px] flex-1">
              <label className="mb-1.5 block text-xs font-semibold text-[#94A3B8]">
                Título e Vencimento
              </label>
              <select
                value={selectedTitleKey}
                onChange={(e) => setSelectedTitleKey(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
              >
                {offers.map((o) => (
                  <option key={getOfferKey(o)} value={getOfferKey(o)}>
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
                className="min-h-[44px] rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
              />
            </div>
          </div>

          {loadingHistory ? (
            <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-10 text-center text-sm text-[#94A3B8]">
              Carregando série histórica oficial...
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <PlotlyChart
                title="Evolução das Taxas por Título"
                subtitle={selectedTitleKey.replace("||", " — Venc. ")}
                data={rateChartData}
                layout={{ yaxis: { title: { text: "Taxa (% a.a.)" }, gridcolor: "#334155" } }}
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
                layout={{ yaxis: { title: { text: "Preço Unitário (R$)" }, gridcolor: "#334155" } }}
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
          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-[#334155] bg-[#1E293B] p-5 md:grid-cols-4">
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-[#94A3B8]">
                Título Público
              </label>
              <select
                value={mtmTitleKey}
                onChange={(e) => setMtmTitleKey(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC]"
              >
                {offers.map((o) => (
                  <option key={getOfferKey(o)} value={getOfferKey(o)}>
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
                className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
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
                  className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
                />
                <button
                  type="button"
                  onClick={runMtm}
                  disabled={mtmLoading}
                  className="min-h-[44px] shrink-0 rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#34D399] disabled:opacity-50"
                >
                  {mtmLoading ? "Calculando..." : "Analisar MtM"}
                </button>
              </div>
            </div>
          </div>

          {mtmError && (
            <div className="rounded-2xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]">
              {mtmError}
            </div>
          )}

          {mtmResult && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs font-semibold uppercase text-[#94A3B8]">
                    Valor a Mercado Hoje (Bruto)
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#F8FAFC]">
                    {brl(mtmResult.valorMercadoBruto)}
                  </div>
                  <div
                    className={`mt-1 inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                      mtmResult.retornoAcumuladoMercadoPct >= 0 ? "text-[#10B981]" : "text-[#F87171]"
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

                <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs font-semibold uppercase text-[#94A3B8]">
                    Resgate Antecipado Líquido
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#10B981]">
                    {brl(mtmResult.valorLiquidoResgateAntecipado)}
                  </div>
                  <div className="mt-1 text-xs text-[#94A3B8]">
                    Já descontando IR, IOF e custódia B3
                  </div>
                </div>

                <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs font-semibold uppercase text-[#94A3B8]">
                    Taxa Contratada × Atual
                  </div>
                  <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#F8FAFC]">
                    {pct(mtmResult.taxaContratadaPct)} → {pct(mtmResult.taxaMercadoAtualPct)}
                  </div>
                  <div className="mt-1 text-xs tabular-nums text-[#94A3B8]">
                    PU: {brl(mtmResult.puCompra)} → {brl(mtmResult.puAtualMercado)}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
                  <div className="text-xs font-semibold uppercase text-[#94A3B8]">
                    Duration Modificada
                  </div>
                  <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#F59E0B]">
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
                  layout={{ yaxis: { title: { text: "Valor da Posição (R$)" }, gridcolor: "#334155" } }}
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
                  layout={{ yaxis: { title: { text: "PU Estimado (R$)" }, gridcolor: "#334155" } }}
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
            </>
          )}
        </div>
      )}
    </div>
  );
}
