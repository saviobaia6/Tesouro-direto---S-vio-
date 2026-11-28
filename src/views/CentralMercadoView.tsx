import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  Compass,
  Download,
  ExternalLink,
  FileText,
  GitCompare,
  MessageSquare,
  Newspaper,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  TrendingUp,
} from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import type { ModuleId } from "../components/Sidebar.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import type {
  DailyMarketBulletin,
  DataFreshnessType,
  EconomicCalendarEvent,
  MacroIndicators,
  MarketIndicatorItem,
  MarketNewsItem,
  MarketPublicationItem,
  NewsAiAnalysisResult,
  NewsTopicTag,
  SmartAlertRule,
  TesouroHistoryPoint,
  TesouroTitleOffer,
  TriggeredAlert,
} from "../types/finance.ts";
import { brl, downloadCsv, downloadJson, fmtDate, pct, signedPct } from "../utils/formatters.ts";

type HubTab =
  | "graficos"
  | "noticias"
  | "publicacoes"
  | "indicadores"
  | "comparador"
  | "alertas"
  | "boletim"
  | "chat";

type TimeframeOption = "Dia" | "Semana" | "Mês" | "Trimestre" | "Semestre" | "Ano" | "Personalizado";

interface PortfolioChartSummary {
  totalInvested: number;
  totalEstimatedGross: number;
  totalEstimatedNet: number;
  weightedAnnualPct: number;
  cdiReferencePct: number;
  selicReferencePct: number;
  ipcaReferencePct: number;
  distribution: Array<{ category: string; invested: number; estimated: number; sharePct: number }>;
  projectionSeries: Array<{
    mes: number;
    carteiraEstimada: number;
    cdiBenchmark: number;
    capitalAplicado: number;
  }>;
  monthlyHistory: Array<{
    month: string;
    investedCapital: number;
    estimatedGross: number;
    monthlyReturnPct: number;
    cdiMonthlyPct: number;
    selicMonthlyPct: number;
    ipcaMonthlyPct: number;
  }>;
  annualHistory: Array<{
    year: string;
    portfolioReturnPct: number;
    cdiAnnualPct: number;
    selicAnnualPct: number;
    ipcaAnnualPct: number;
  }>;
  transactionsHistory: Array<{
    id: number;
    assetName: string;
    type: "APORTE" | "RESGATE";
    amount: number;
    txDate: string;
    cumulativeInvested: number;
  }>;
  grossVsNetByAsset: Array<{
    id: number;
    name: string;
    invested: number;
    estimatedGross: number;
    estimatedNet: number;
    taxAndCustody: number;
  }>;
}

interface CompareMarketRow {
  id: string;
  nome: string;
  taxaInformadaFormatada: string;
  valorBrutoFinal: number;
  impostoIR: number;
  taxaCustodiaB3: number;
  valorLiquidoFinal: number;
  rentabilidadeLiquidaPct: number;
  rentabilidadeRealPct: number;
  risk: string;
  liquidity: string;
  source: string;
}

const ALL_TOPICS: NewsTopicTag[] = [
  "Tesouro Direto",
  "Taxa Selic",
  "Inflação",
  "IPCA",
  "CDI",
  "Política monetária",
  "Banco Central",
  "Fiscal",
  "Dívida pública",
  "Renda fixa",
  "Mercado de capitais",
];

const QUICK_CHAT_QUESTIONS = [
  "O que aconteceu hoje no mercado?",
  "Como as notícias recentes podem afetar meus títulos?",
  "Qual é o impacto de uma eventual redução da Selic no Tesouro Prefixado e IPCA+?",
  "Quais indicadores do Banco Central merecem mais atenção agora?",
];

function FreshnessBadge({ freshness }: { freshness: DataFreshnessType }) {
  const styles: Record<DataFreshnessType, string> = {
    "DADO EM TEMPO REAL": "border-[#22C55E]/50 bg-[#22C55E]/15 text-[#4ADE80]",
    "DADO INTRADIÁRIO": "border-[#10B981]/50 bg-[#10B981]/15 text-[#F59E0B]",
    "DADO DIÁRIO": "border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#7DD3FC]",
    "DADO COM DEFASAGEM": "border-[#F59E0B]/50 bg-[#F59E0B]/15 text-[#FBBF24]",
    "DADO HISTÓRICO": "border-[#94A3B8]/50 bg-[#94A3B8]/15 text-[#CBD5E1]",
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-xs font-semibold ${styles[freshness]}`}
    >
      {freshness}
    </span>
  );
}

interface CentralMercadoViewProps {
  offers: TesouroTitleOffer[];
  macro: MacroIndicators | null;
  onNavigate?: (id: ModuleId) => void;
}

export function CentralMercadoView({ offers, macro, onNavigate }: CentralMercadoViewProps) {
  const { authenticated, authFetch } = useAuth();
  const [activeTab, setActiveTab] = useState<HubTab>("graficos");

  // ── 11.1 Dashboard de Gráficos (12 gráficos Plotly) ─────────────────────────
  const [timeframe, setTimeframe] = useState<TimeframeOption>("Ano");
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 1);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedCompareItems, setSelectedCompareItems] = useState<string[]>([
    "CDI",
    "SELIC",
    "IPCA",
  ]);
  const [portfolioData, setPortfolioData] = useState<PortfolioChartSummary | null>(null);
  const [tesouroSeries, setTesouroSeries] = useState<
    Array<{ label: string; points: TesouroHistoryPoint[] }>
  >([]);
  const [chartsLoading, setChartsLoading] = useState(false);

  // ── 11.2 & 11.3 Notícias, Publicações & Indicadores ─────────────────────────
  const [news, setNews] = useState<MarketNewsItem[]>([]);
  const [newsSources, setNewsSources] = useState<
    Array<{ id: string; name: string; status: string; count: number }>
  >([]);
  const [topicFilter, setTopicFilter] = useState<string>("Todos");
  const [sourceFilter, setSourceFilter] = useState<string>("Todas");
  const [newsLoading, setNewsLoading] = useState(false);

  const [publications, setPublications] = useState<MarketPublicationItem[]>([]);
  const [pubCategoryFilter, setPubCategoryFilter] = useState<string>("Todas");
  const [pubsLoading, setPubsLoading] = useState(false);

  const [indicators, setIndicators] = useState<MarketIndicatorItem[]>([]);
  const [calendar, setCalendar] = useState<EconomicCalendarEvent[]>([]);
  const [indicatorsLoading, setIndicatorsLoading] = useState(false);

  // ── 11.4 Leitor Inteligente (IA) ────────────────────────────────────────────
  const [aiNewsResult, setAiNewsResult] = useState<NewsAiAnalysisResult | null>(null);
  const [aiNewsLoading, setAiNewsLoading] = useState(false);
  const [aiNewsError, setAiNewsError] = useState<string | null>(null);
  const [aiFocusQuestion, setAiFocusQuestion] = useState("");

  // ── 11.5 Comparador de Mercado ──────────────────────────────────────────────
  const [cmpAmount, setCmpAmount] = useState(10000);
  const [cmpMonthly, setCmpMonthly] = useState(0);
  const [cmpDays, setCmpDays] = useState(730);
  const [cmpResults, setCmpResults] = useState<CompareMarketRow[]>([]);
  const [cmpLoading, setCmpLoading] = useState(false);

  // ── 11.6 Alertas Inteligentes ───────────────────────────────────────────────
  const [alertRules, setAlertRules] = useState<SmartAlertRule[]>([]);
  const [triggeredAlerts, setTriggeredAlerts] = useState<TriggeredAlert[]>([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [newRuleName, setNewRuleName] = useState("Taxa Tesouro Prefixado atrativa");
  const [newRuleType, setNewRuleType] = useState<SmartAlertRule["rule_type"]>("TESOURO_PRE_TAXA");
  const [newRuleThreshold, setNewRuleThreshold] = useState(13.5);
  const [alertStatusMsg, setAlertStatusMsg] = useState<string | null>(null);

  // ── 11.7 Boletim Diário SAVIO INVESTIMENTOS ─────────────────────────────────
  const [bulletin, setBulletin] = useState<DailyMarketBulletin | null>(null);
  const [bulletinLoading, setBulletinLoading] = useState(false);
  const [bulletinError, setBulletinError] = useState<string | null>(null);

  // ── 11.8 CHAT SAVIO ─────────────────────────────────────────────────────────
  const [chatInput, setChatInput] = useState("");
  const [chatMessages, setChatMessages] = useState<
    Array<{ role: "user" | "model"; text: string; sources?: string[]; disclaimer?: string }>
  >([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Calcula janela de datas com base no seletor (Dia, Semana, Mês, Trimestre, Semestre, Ano, Personalizado)
  const dateRange = useMemo(() => {
    if (timeframe === "Personalizado") {
      return { start: customStart, end: customEnd };
    }
    const end = new Date();
    const start = new Date();
    if (timeframe === "Dia") start.setDate(end.getDate() - 7);
    else if (timeframe === "Semana") start.setDate(end.getDate() - 14);
    else if (timeframe === "Mês") start.setMonth(end.getMonth() - 1);
    else if (timeframe === "Trimestre") start.setMonth(end.getMonth() - 3);
    else if (timeframe === "Semestre") start.setMonth(end.getMonth() - 6);
    else start.setFullYear(end.getFullYear() - 1);
    return {
      start: start.toISOString().slice(0, 10),
      end: end.toISOString().slice(0, 10),
    };
  }, [timeframe, customStart, customEnd]);

  // Carrega histórico real dos títulos do Tesouro Direto e resumo da carteira (quando autenticado)
  const loadChartsData = useCallback(async () => {
    setChartsLoading(true);
    try {
      const sampleOffers = [
        offers.find((o) => o.tipoTitulo === "Tesouro Selic"),
        offers.find((o) => o.tipoTitulo === "Tesouro Prefixado"),
        offers.find((o) => o.tipoTitulo === "Tesouro IPCA+"),
      ].filter((o): o is TesouroTitleOffer => Boolean(o));

      const historyPromises = sampleOffers.map(async (o) => {
        const res = await fetch(
          `/api/tesouro/history?tipo=${encodeURIComponent(o.tipoTitulo)}&vencimento=${encodeURIComponent(
            o.dataVencimento
          )}&inicio=${dateRange.start}&fim=${dateRange.end}`
        );
        if (!res.ok) return null;
        const json = await res.json();
        return {
          label: `${o.tipoTitulo} ${o.dataVencimento.slice(0, 4)}`,
          points: (json.points ?? []) as TesouroHistoryPoint[],
        };
      });

      const [histResults, portRes] = await Promise.all([
        Promise.all(historyPromises),
        authenticated ? authFetch("/api/portfolio/summary").catch(() => null) : Promise.resolve(null),
      ]);

      setTesouroSeries(histResults.filter((x): x is { label: string; points: TesouroHistoryPoint[] } => Boolean(x)));
      if (portRes && portRes.ok) {
        setPortfolioData((await portRes.json()) as PortfolioChartSummary);
      } else {
        setPortfolioData(null);
      }
    } finally {
      setChartsLoading(false);
    }
  }, [offers, dateRange, authenticated, authFetch]);

  const loadNews = useCallback(async (forceRefresh = false) => {
    setNewsLoading(true);
    try {
      const res = await fetch(`/api/market-hub/news${forceRefresh ? "?refresh=true" : ""}`);
      if (res.ok) {
        const json = await res.json();
        setNews(json.items ?? []);
        setNewsSources(json.sourcesStatus ?? []);
      }
    } finally {
      setNewsLoading(false);
    }
  }, []);

  const loadPublications = useCallback(async (forceRefresh = false) => {
    setPubsLoading(true);
    try {
      const res = await fetch(`/api/market-hub/publications${forceRefresh ? "?refresh=true" : ""}`);
      if (res.ok) {
        const json = await res.json();
        setPublications(json.items ?? []);
      }
    } finally {
      setPubsLoading(false);
    }
  }, []);

  const loadIndicators = useCallback(async (forceRefresh = false) => {
    setIndicatorsLoading(true);
    try {
      const res = await fetch(`/api/market-hub/indicators${forceRefresh ? "?refresh=true" : ""}`);
      if (res.ok) {
        const json = await res.json();
        setIndicators(json.indicators ?? []);
        setCalendar(json.calendar ?? []);
      }
    } finally {
      setIndicatorsLoading(false);
    }
  }, []);

  const loadCompare = useCallback(async () => {
    setCmpLoading(true);
    try {
      const res = await authFetch("/api/market-hub/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          valorInicial: cmpAmount,
          aporteMensal: cmpMonthly,
          prazoDias: cmpDays,
          includePortfolio: true,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        setCmpResults(json.results ?? []);
      }
    } finally {
      setCmpLoading(false);
    }
  }, [cmpAmount, cmpMonthly, cmpDays, authFetch]);

  const loadAlerts = useCallback(async () => {
    setAlertsLoading(true);
    try {
      const res = await authFetch("/api/market-hub/alerts");
      if (res.ok) {
        const json = await res.json();
        setAlertRules(json.rules ?? []);
        setTriggeredAlerts(json.triggered ?? []);
      }
    } finally {
      setAlertsLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadChartsData();
  }, [loadChartsData]);

  useEffect(() => {
    if (activeTab === "noticias" && news.length === 0) void loadNews(false);
    if (activeTab === "publicacoes" && publications.length === 0) void loadPublications(false);
    if (activeTab === "indicadores" && indicators.length === 0) void loadIndicators(false);
    if (activeTab === "comparador" && cmpResults.length === 0) void loadCompare();
    if (activeTab === "alertas" && triggeredAlerts.length === 0) void loadAlerts();
  }, [
    activeTab,
    news.length,
    publications.length,
    indicators.length,
    cmpResults.length,
    triggeredAlerts.length,
    loadNews,
    loadPublications,
    loadIndicators,
    loadCompare,
    loadAlerts,
  ]);

  const handleAnalyzeNewsAi = async (newsId?: string) => {
    setAiNewsLoading(true);
    setAiNewsError(null);
    try {
      const res = await authFetch("/api/market-hub/ai/news-analysis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newsId,
          focusQuestion: aiFocusQuestion.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setAiNewsError(json.error || "Não foi possível executar a leitura inteligente.");
        return;
      }
      setAiNewsResult(json as NewsAiAnalysisResult);
    } catch (err) {
      setAiNewsError(err instanceof Error ? err.message : "Erro ao consultar IA.");
    } finally {
      setAiNewsLoading(false);
    }
  };

  const handleGenerateBulletin = async () => {
    setBulletinLoading(true);
    setBulletinError(null);
    try {
      const res = await authFetch("/api/market-hub/ai/daily-bulletin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const json = await res.json();
      if (!res.ok) {
        setBulletinError(json.error || "Falha ao gerar BOLETIM DIÁRIO SAVIO INVESTIMENTOS.");
        return;
      }
      setBulletin(json as DailyMarketBulletin);
    } catch (err) {
      setBulletinError(err instanceof Error ? err.message : "Erro ao gerar boletim diário.");
    } finally {
      setBulletinLoading(false);
    }
  };

  const handleSendChat = async (questionText?: string) => {
    const q = (questionText ?? chatInput).trim();
    if (!q) return;
    setChatError(null);
    const nextHistory = [...chatMessages, { role: "user" as const, text: q }];
    setChatMessages(nextHistory);
    if (!questionText) setChatInput("");
    setChatLoading(true);
    try {
      const res = await authFetch("/api/market-hub/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          history: nextHistory.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setChatError(json.error || "Não foi possível obter resposta do CHAT SAVIO.");
        return;
      }
      setChatMessages([
        ...nextHistory,
        {
          role: "model",
          text: json.answer,
          sources: json.sourcesUsed,
          disclaimer: json.disclaimer,
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Erro de conexão no CHAT SAVIO.");
    } finally {
      setChatLoading(false);
    }
  };

  const handleCreateAlertRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setAlertStatusMsg(null);
    const res = await authFetch("/api/market-hub/alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newRuleName,
        rule_type: newRuleType,
        threshold_value: newRuleThreshold,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setAlertStatusMsg(json.error || "Não foi possível criar regra.");
      return;
    }
    setAlertStatusMsg("Regra de alerta salva e ativada.");
    await loadAlerts();
  };

  const handleDeleteAlertRule = async (id: number) => {
    const res = await authFetch(`/api/market-hub/alerts/${id}`, { method: "DELETE" });
    if (res.ok) await loadAlerts();
  };

  // Opções para seleção de >= 2 investimentos para comparação
  const compareChoices = useMemo(() => {
    const base = ["CDI", "SELIC", "IPCA"];
    if (portfolioData && portfolioData.grossVsNetByAsset.length > 0) {
      base.unshift("CARTEIRA");
    }
    for (const s of tesouroSeries) base.push(s.label);
    return Array.from(new Set(base));
  }, [portfolioData, tesouroSeries]);

  const toggleCompareChoice = (item: string) => {
    setSelectedCompareItems((prev) => {
      if (prev.includes(item)) {
        return prev.length <= 2 ? prev : prev.filter((x) => x !== item);
      }
      return [...prev, item];
    });
  };

  // ── Preparação dos 12 gráficos reais (Plotly.js) ────────────────────────────
  const filteredMonthly = useMemo(() => {
    const list = portfolioData?.monthlyHistory ?? [];
    const startYm = dateRange.start.slice(0, 7);
    const endYm = dateRange.end.slice(0, 7);
    const inRange = list.filter((m) => m.month >= startYm && m.month <= endYm);
    return inRange.length > 0 ? inRange : list;
  }, [portfolioData, dateRange]);

  const chart1Patrimonial: Data[] =
    filteredMonthly.length > 0
      ? [
          {
            type: "scatter",
            mode: "lines+markers",
            name: "Patrimônio Bruto Estimado (R$)",
            x: filteredMonthly.map((m) => m.month),
            y: filteredMonthly.map((m) => m.estimatedGross),
            line: { color: "#10B981", width: 2.5 },
          },
          {
            type: "scatter",
            mode: "lines",
            name: "Capital Aplicado (R$)",
            x: filteredMonthly.map((m) => m.month),
            y: filteredMonthly.map((m) => m.investedCapital),
            line: { color: "#94A3B8", width: 1.5, dash: "dot" },
          },
        ]
      : [];

  const chart2MonthlyReturn: Data[] =
    filteredMonthly.length > 0
      ? [
          {
            type: "bar",
            name: "Carteira (% mês)",
            x: filteredMonthly.map((m) => m.month),
            y: filteredMonthly.map((m) => m.monthlyReturnPct),
            marker: { color: "#22C55E" },
          },
          {
            type: "scatter",
            mode: "lines",
            name: "CDI (% mês)",
            x: filteredMonthly.map((m) => m.month),
            y: filteredMonthly.map((m) => m.cdiMonthlyPct),
            line: { color: "#38BDF8", width: 2 },
          },
        ]
      : [];

  const chart3AnnualReturn: Data[] =
    portfolioData && portfolioData.annualHistory.length > 0
      ? [
          {
            type: "bar",
            name: "Carteira (% ano)",
            x: portfolioData.annualHistory.map((a) => a.year),
            y: portfolioData.annualHistory.map((a) => a.portfolioReturnPct),
            marker: { color: "#10B981" },
          },
          {
            type: "bar",
            name: "CDI (% ano)",
            x: portfolioData.annualHistory.map((a) => a.year),
            y: portfolioData.annualHistory.map((a) => a.cdiAnnualPct),
            marker: { color: "#38BDF8" },
          },
        ]
      : [];

  const makeBenchmarkVsPortfolio = (
    benchKey: "cdiMonthlyPct" | "selicMonthlyPct" | "ipcaMonthlyPct",
    label: string,
    color: string
  ): Data[] => {
    if (filteredMonthly.length === 0) return [];
    let pIdx = 100;
    let bIdx = 100;
    const x: string[] = [];
    const yPort: number[] = [];
    const yBench: number[] = [];
    for (const m of filteredMonthly) {
      pIdx *= 1 + m.monthlyReturnPct / 100;
      bIdx *= 1 + m[benchKey] / 100;
      x.push(m.month);
      yPort.push(Number((pIdx - 100).toFixed(2)));
      yBench.push(Number((bIdx - 100).toFixed(2)));
    }
    return [
      { type: "scatter", mode: "lines+markers", name: "Minha Carteira (% acum.)", x, y: yPort, line: { color: "#10B981", width: 2.5 } },
      { type: "scatter", mode: "lines", name: `${label} (% acum.)`, x, y: yBench, line: { color, width: 2, dash: "dash" } },
    ];
  };

  const chart4CdiVsCarteira = makeBenchmarkVsPortfolio("cdiMonthlyPct", "CDI", "#38BDF8");
  const chart5SelicVsCarteira = makeBenchmarkVsPortfolio("selicMonthlyPct", "Selic", "#22C55E");
  const chart6IpcaVsCarteira = makeBenchmarkVsPortfolio("ipcaMonthlyPct", "IPCA", "#F59E0B");

  const chart7Distribution: Data[] =
    portfolioData && portfolioData.distribution.length > 0
      ? [
          {
            type: "pie",
            hole: 0.52,
            labels: portfolioData.distribution.map((d) => d.category),
            values: portfolioData.distribution.map((d) => d.invested),
            marker: { colors: ["#10B981", "#38BDF8", "#22C55E", "#A855F7", "#F59E0B", "#94A3B8"] },
            textinfo: "label+percent",
            textfont: { color: "#F1F5F9", size: 12 },
          },
        ]
      : [];

  const chart8TesouroCompare: Data[] = tesouroSeries
    .filter((s) => s.points.length > 0)
    .map((s, idx) => ({
      type: "scatter",
      mode: "lines",
      name: s.label,
      x: s.points.map((p) => p.dataBase),
      y: s.points.map((p) => p.taxaCompraManha ?? 0),
      line: { color: ["#10B981", "#38BDF8", "#22C55E"][idx % 3], width: 2 },
    }));

  const chart9PurchaseRates: Data[] = tesouroSeries
    .filter((s) => s.points.length > 0)
    .map((s, idx) => ({
      type: "scatter",
      mode: "lines",
      name: `${s.label} — PU Venda (R$)`,
      x: s.points.map((p) => p.dataBase),
      y: s.points.map((p) => p.puVendaManha ?? p.puCompraManha ?? 0),
      line: { color: ["#F59E0B", "#7DD3FC", "#4ADE80"][idx % 3], width: 2 },
    }));

  const chart10Projection: Data[] =
    portfolioData && portfolioData.projectionSeries.length > 0
      ? [
          {
            type: "scatter",
            mode: "lines",
            name: "Projeção Carteira (R$)",
            x: portfolioData.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: portfolioData.projectionSeries.map((p) => p.carteiraEstimada),
            line: { color: "#22C55E", width: 2.5 },
          },
          {
            type: "scatter",
            mode: "lines",
            name: "Referência CDI (R$)",
            x: portfolioData.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: portfolioData.projectionSeries.map((p) => p.cdiBenchmark),
            line: { color: "#38BDF8", width: 2, dash: "dash" },
          },
        ]
      : [];

  const chart11Transactions: Data[] =
    portfolioData && portfolioData.transactionsHistory.length > 0
      ? [
          {
            type: "bar",
            name: "Aportes (R$)",
            x: portfolioData.transactionsHistory.filter((t) => t.type === "APORTE").map((t) => t.txDate),
            y: portfolioData.transactionsHistory.filter((t) => t.type === "APORTE").map((t) => t.amount),
            marker: { color: "#22C55E" },
          },
          {
            type: "bar",
            name: "Resgates (R$)",
            x: portfolioData.transactionsHistory.filter((t) => t.type === "RESGATE").map((t) => t.txDate),
            y: portfolioData.transactionsHistory.filter((t) => t.type === "RESGATE").map((t) => -t.amount),
            marker: { color: "#F87171" },
          },
        ]
      : [];

  const chart12GrossVsNet: Data[] =
    portfolioData && portfolioData.grossVsNetByAsset.length > 0
      ? [
          {
            type: "bar",
            name: "Valor Bruto Estimado (R$)",
            x: portfolioData.grossVsNetByAsset.map((a) => a.name),
            y: portfolioData.grossVsNetByAsset.map((a) => a.estimatedGross),
            marker: { color: "#10B981" },
          },
          {
            type: "bar",
            name: "Valor Líquido Após IR/IOF/B3 (R$)",
            x: portfolioData.grossVsNetByAsset.map((a) => a.name),
            y: portfolioData.grossVsNetByAsset.map((a) => a.estimatedNet),
            marker: { color: "#22C55E" },
          },
        ]
      : [];

  // Gráfico interativo de comparação multi-seleção (>= 2 investimentos selecionados)
  const multiCompareChartData: Data[] = useMemo(() => {
    const traces: Data[] = [];
    const palette = ["#10B981", "#38BDF8", "#22C55E", "#F59E0B", "#A855F7"];
    let cIdx = 0;

    for (const key of selectedCompareItems) {
      const color = palette[cIdx++ % palette.length];
      if (key === "CARTEIRA" && portfolioData) {
        traces.push({
          type: "bar",
          name: "Minha Carteira (% a.a.)",
          x: ["Taxa Anual (% a.a.)"],
          y: [portfolioData.weightedAnnualPct],
          marker: { color },
        });
      } else if (key === "CDI") {
        traces.push({
          type: "bar",
          name: "CDI BCB (% a.a.)",
          x: ["Taxa Anual (% a.a.)"],
          y: [macro?.cdiAnualizado ?? 11.15],
          marker: { color },
        });
      } else if (key === "SELIC") {
        traces.push({
          type: "bar",
          name: "Selic Meta BCB (% a.a.)",
          x: ["Taxa Anual (% a.a.)"],
          y: [macro?.selicMeta ?? 11.25],
          marker: { color },
        });
      } else if (key === "IPCA") {
        traces.push({
          type: "bar",
          name: "IPCA 12m IBGE (% a.a.)",
          x: ["Taxa Anual (% a.a.)"],
          y: [macro?.ipca12m ?? 4.5],
          marker: { color },
        });
      } else {
        const found = tesouroSeries.find((s) => s.label === key);
        const latestRate = found?.points[found.points.length - 1]?.taxaCompraManha ?? 0;
        traces.push({
          type: "bar",
          name: `${key} (% a.a.)`,
          x: ["Taxa Anual (% a.a.)"],
          y: [latestRate],
          marker: { color },
        });
      }
    }
    return traces;
  }, [selectedCompareItems, portfolioData, macro, tesouroSeries]);

  const filteredNews = useMemo(() => {
    return news.filter((item) => {
      const topicOk = topicFilter === "Todos" || item.topics.includes(topicFilter as NewsTopicTag);
      const sourceOk = sourceFilter === "Todas" || item.source === sourceFilter;
      return topicOk && sourceOk;
    });
  }, [news, topicFilter, sourceFilter]);

  const filteredPubs = useMemo(() => {
    return publications.filter(
      (p) => pubCategoryFilter === "Todas" || p.category === pubCategoryFilter
    );
  }, [publications, pubCategoryFilter]);

  const cmpChartData: Data[] =
    cmpResults.length > 0
      ? [
          {
            type: "bar",
            name: "Valor Líquido Final (R$)",
            x: cmpResults.map((r) => r.nome),
            y: cmpResults.map((r) => r.valorLiquidoFinal),
            marker: { color: "#22C55E" },
          },
          {
            type: "bar",
            name: "Valor Bruto Final (R$)",
            x: cmpResults.map((r) => r.nome),
            y: cmpResults.map((r) => r.valorBrutoFinal),
            marker: { color: "#10B981" },
          },
        ]
      : [];

  return (
    <div className="space-y-6">
      {/* Cabeçalho da Central de Inteligência */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#334155] pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold tracking-wider text-[#10B981] uppercase">
            <Compass className="h-4 w-4" />
            SAVIO INVESTIMENTOS · Central de Inteligência
          </div>
          <h1 className="mt-1 font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-white">
            Central de Mercado, Gráficos e Publicações
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            12 gráficos analíticos em Plotly.js, feeds oficiais com classificação de defasagem, leitor inteligente e CHAT SAVIO.
          </p>
        </div>
      </div>

      {/* Submenus da Central de Mercado */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Submenus da Central de Mercado">
        {(
          [
            { id: "graficos", label: "Dashboard de Gráficos (12)", icon: BarChart3 },
            { id: "noticias", label: "Notícias & Leitor IA", icon: Newspaper },
            { id: "publicacoes", label: "Publicações, Revistas & Relatórios", icon: BookOpen },
            { id: "indicadores", label: "Indicadores & Calendário", icon: Calendar },
            { id: "comparador", label: "Comparador de Mercado", icon: GitCompare },
            { id: "alertas", label: "Alertas Inteligentes", icon: Bell },
            { id: "boletim", label: "Boletim Diário", icon: FileText },
            { id: "chat", label: "CHAT SAVIO", icon: MessageSquare },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? "border-[#10B981] bg-[#1E293B] text-[#F59E0B]"
                  : "border-[#334155] bg-[#1E293B] text-[#CBD5E1] hover:border-[#10B981]/50 hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ── ABA 1: DASHBOARD DE 12 GRÁFICOS ── */}
      {activeTab === "graficos" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Filtros de Período e Comparação Multi-Ativos
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  Dados oficiais do Tesouro Transparente e Banco Central combinados com sua carteira real (zero dados fictícios).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadChartsData()}
                disabled={chartsLoading}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#334155] bg-[#0B1120] px-3.5 py-2 text-xs font-semibold text-[#F59E0B] hover:border-[#10B981] disabled:opacity-60"
              >
                <RefreshCw className={`h-4 w-4 ${chartsLoading ? "animate-spin" : ""}`} />
                Atualizar Séries
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(["Dia", "Semana", "Mês", "Trimestre", "Semestre", "Ano", "Personalizado"] as TimeframeOption[]).map(
                (opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setTimeframe(opt)}
                    className={`min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                      timeframe === opt
                        ? "border-[#10B981] bg-[#1E293B] text-[#F59E0B]"
                        : "border-[#334155] bg-[#0B1120] text-[#CBD5E1]"
                    }`}
                  >
                    {opt}
                  </button>
                )
              )}

              {timeframe === "Personalizado" && (
                <div className="flex flex-wrap items-center gap-2 ml-2">
                  <input
                    type="date"
                    aria-label="Data inicial"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="rounded-lg border border-[#334155] bg-[#0B1120] px-2.5 py-2 font-mono text-xs text-white"
                  />
                  <span className="text-xs text-[#94A3B8]">até</span>
                  <input
                    type="date"
                    aria-label="Data final"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="rounded-lg border border-[#334155] bg-[#0B1120] px-2.5 py-2 font-mono text-xs text-white"
                  />
                </div>
              )}
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold text-[#CBD5E1]">
                Comparar investimentos selecionados (mínimo 2):
              </div>
              <div className="flex flex-wrap gap-2">
                {compareChoices.map((item) => {
                  const selected = selectedCompareItems.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleCompareChoice(item)}
                      className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                        selected
                          ? "border-[#22C55E] bg-[#22C55E]/15 text-[#4ADE80]"
                          : "border-[#334155] bg-[#0B1120] text-[#94A3B8]"
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>

            <PlotlyChart
              title="Comparativo Direto de Taxas Selecionadas (% a.a.)"
              subtitle={`Comparação entre ${selectedCompareItems.join(" × ")}`}
              data={multiCompareChartData}
              layout={{ barmode: "group", yaxis: { title: { text: "Taxa (% a.a.)" }, gridcolor: "#334155" } }}
              source="Banco Central SGS + Tesouro Transparente + Minha Carteira"
              height={280}
            />
          </div>

          {!authenticated && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#10B981]/40 bg-[#1E293B]/70 p-4 text-xs text-[#F1F5F9]">
              <div>
                <strong>Gráficos pessoais da carteira (1 a 7 e 10 a 12):</strong> Entre na sua conta para visualizar sua evolução patrimonial, mensal, anual e comparação contra CDI/Selic/IPCA com seus lotes reais.
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate("carteira")}
                  className="min-h-[44px] rounded-lg bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#F59E0B]"
                >
                  Acessar Minha Carteira
                </button>
              )}
            </div>
          )}

          {/* Grid dos 12 gráficos solicitados */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <PlotlyChart
              title="1. Evolução Patrimonial"
              subtitle="Patrimônio bruto estimado vs capital aplicado (R$)"
              data={chart1Patrimonial}
              layout={{ yaxis: { title: { text: "Valor (R$)" }, gridcolor: "#334155" } }}
              source="Minha Carteira SQLite + BCB SGS"
              emptyMessage="Cadastre ativos na Minha Carteira (autenticado) para visualizar sua evolução patrimonial real."
            />

            <PlotlyChart
              title="2. Rentabilidade Mensal"
              subtitle="Retorno percentual mensal da carteira vs CDI"
              data={chart2MonthlyReturn}
              layout={{ barmode: "group", yaxis: { title: { text: "Rentabilidade (% mês)" }, gridcolor: "#334155" } }}
              source="Minha Carteira SQLite + BCB SGS"
              emptyMessage="Disponível após cadastrar ativos em Minha Carteira."
            />

            <PlotlyChart
              title="3. Rentabilidade Anual"
              subtitle="Retorno acumulado por ano-calendário vs CDI"
              data={chart3AnnualReturn}
              layout={{ barmode: "group", yaxis: { title: { text: "Rentabilidade (% ano)" }, gridcolor: "#334155" } }}
              source="Minha Carteira SQLite + BCB SGS"
              emptyMessage="Disponível após cadastrar ativos em Minha Carteira."
            />

            <PlotlyChart
              title="4. Comparação CDI versus Carteira"
              subtitle="Rentabilidade acumulada percentual no período"
              data={chart4CdiVsCarteira}
              layout={{ yaxis: { title: { text: "Acumulado (%)" }, gridcolor: "#334155" } }}
              source="Minha Carteira SQLite + BCB SGS 12"
              emptyMessage="Disponível após cadastrar ativos em Minha Carteira."
            />

            <PlotlyChart
              title="5. Comparação Selic versus Carteira"
              subtitle="Rentabilidade acumulada percentual no período"
              data={chart5SelicVsCarteira}
              layout={{ yaxis: { title: { text: "Acumulado (%)" }, gridcolor: "#334155" } }}
              source="Minha Carteira SQLite + BCB SGS 432"
              emptyMessage="Disponível após cadastrar ativos em Minha Carteira."
            />

            <PlotlyChart
              title="6. Comparação IPCA versus Carteira"
              subtitle="Rentabilidade acumulada nominal vs inflação oficial"
              data={chart6IpcaVsCarteira}
              layout={{ yaxis: { title: { text: "Acumulado (%)" }, gridcolor: "#334155" } }}
              source="Minha Carteira SQLite + IBGE/BCB SGS 433"
              emptyMessage="Disponível após cadastrar ativos em Minha Carteira."
            />

            <PlotlyChart
              title="7. Distribuição dos Investimentos"
              subtitle="Alocação proporcional por classe de ativo"
              data={chart7Distribution}
              layout={{ hovermode: "closest", showlegend: true }}
              source="Minha Carteira SQLite"
              emptyMessage="Disponível após cadastrar ativos em Minha Carteira."
            />

            <PlotlyChart
              title="8. Comparação entre Títulos do Tesouro"
              subtitle={`Evolução oficial das taxas de compra (${dateRange.start} a ${dateRange.end})`}
              data={chart8TesouroCompare}
              layout={{ yaxis: { title: { text: "Taxa (% a.a.)" }, gridcolor: "#334155" } }}
              source="Tesouro Transparente (CKAN)"
            />

            <PlotlyChart
              title="9. Evolução das Taxas e Preços Unitários (PU)"
              subtitle="Histórico oficial de preços de venda dos títulos públicos"
              data={chart9PurchaseRates}
              layout={{ yaxis: { title: { text: "PU Venda (R$)" }, gridcolor: "#334155" } }}
              source="Tesouro Transparente (CKAN)"
            />

            <PlotlyChart
              title="10. Projeção de Patrimônio Futuro"
              subtitle="Horizonte de 36 meses pela taxa média ponderada da carteira"
              data={chart10Projection}
              layout={{ yaxis: { title: { text: "Patrimônio Projetado (R$)" }, gridcolor: "#334155" } }}
              source="Motor SAVIO CDI + BCB SGS"
              emptyMessage="Disponível após cadastrar ativos em Minha Carteira."
            />

            <PlotlyChart
              title="11. Histórico de Aportes e Resgates"
              subtitle="Fluxo financeiro registrado por data de movimentação"
              data={chart11Transactions}
              layout={{ barmode: "relative", yaxis: { title: { text: "Movimentação (R$)" }, gridcolor: "#334155" } }}
              source="Minha Carteira SQLite (Movimentações)"
              emptyMessage="Nenhum aporte ou resgate autenticado registrado até o momento."
            />

            <PlotlyChart
              title="12. Comparação entre Rentabilidade Bruta e Líquida"
              subtitle="Impacto estimado de IOF, IR regressivo e custódia B3 por ativo"
              data={chart12GrossVsNet}
              layout={{ barmode: "group", yaxis: { title: { text: "Valor (R$)" }, gridcolor: "#334155" } }}
              source="Motor Tributário SAVIO CDI (Decimal.js)"
              emptyMessage="Disponível após cadastrar ativos em Minha Carteira."
            />
          </div>
        </div>
      )}

      {/* ── ABA 2: NOTÍCIAS & LEITOR INTELIGENTE (IA) ── */}
      {activeTab === "noticias" && (
        <div className="space-y-6">
          {/* Painel do Leitor Inteligente (IA) */}
          <div className="rounded-xl border border-[#10B981]/50 bg-[#1E293B] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-base font-bold text-[#F59E0B]">
                  <Sparkles className="h-5 w-5" />
                  Leitor Inteligente de Notícias e Impactos na Carteira
                </h2>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Separa fatos publicados, interpretações e cenários hipotéticos, avaliando reflexos sobre Tesouro Selic, Prefixado, IPCA+ e Marcação a Mercado.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleAnalyzeNewsAi()}
                disabled={aiNewsLoading}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#F59E0B] disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4" />
                {aiNewsLoading ? "Analisando..." : "Analisar Panorama de Notícias com IA"}
              </button>
            </div>

            <div className="flex flex-wrap gap-3">
              <input
                type="text"
                value={aiFocusQuestion}
                onChange={(e) => setAiFocusQuestion(e.target.value)}
                placeholder="Foco opcional (ex.: impacto de possível corte da Selic nos meus títulos IPCA+)"
                className="flex-1 min-w-[260px] rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2.5 text-xs text-white placeholder-[#94A3B8]"
              />
            </div>

            {aiNewsError && (
              <div className="rounded-lg border border-[#F87171]/40 bg-[#F87171]/10 p-3 text-xs text-[#FCA5A5]">
                {aiNewsError}
              </div>
            )}

            {aiNewsResult && (
              <div className="space-y-4 border-t border-[#334155] pt-4">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <div className="rounded-lg border border-[#22C55E]/30 bg-[#0B1120] p-4">
                    <h3 className="text-xs font-bold text-[#4ADE80] uppercase">1. Fatos Publicados</h3>
                    <ul className="mt-2 space-y-1.5 text-xs text-[#CBD5E1] list-disc pl-4">
                      {aiNewsResult.facts.map((f, i) => (
                        <li key={i}>{f}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-[#38BDF8]/30 bg-[#0B1120] p-4">
                    <h3 className="text-xs font-bold text-[#7DD3FC] uppercase">2. Interpretações Técnicas</h3>
                    <ul className="mt-2 space-y-1.5 text-xs text-[#CBD5E1] list-disc pl-4">
                      {aiNewsResult.interpretations.map((it, i) => (
                        <li key={i}>{it}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-[#10B981]/40 bg-[#0B1120] p-4">
                    <h3 className="text-xs font-bold text-[#F59E0B] uppercase">3. Cenários Hipotéticos</h3>
                    <ul className="mt-2 space-y-1.5 text-xs text-[#CBD5E1] list-disc pl-4">
                      {aiNewsResult.hypotheticalScenarios.map((sc, i) => (
                        <li key={i}>{sc}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                {aiNewsResult.portfolioImpacts.length > 0 && (
                  <div className="rounded-lg border border-[#334155] bg-[#0B1120] p-4">
                    <h3 className="text-xs font-bold text-white uppercase">
                      Impactos Potenciais por Modalidade e Carteira
                    </h3>
                    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                      {aiNewsResult.portfolioImpacts.map((imp, idx) => (
                        <div key={idx} className="rounded-lg border border-[#334155] bg-[#1E293B] p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white">{imp.modality}</span>
                            <span className="rounded bg-[#1E293B] px-2 py-0.5 text-xs font-semibold text-[#F59E0B]">
                              {imp.effect}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-[#CBD5E1]">{imp.explanation}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Filtros e Feed de Notícias */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#334155] bg-[#1E293B] p-4">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filtrar por tópico"
                value={topicFilter}
                onChange={(e) => setTopicFilter(e.target.value)}
                className="min-h-[44px] rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-white"
              >
                <option value="Todos">Todos os 11 temas</option>
                {ALL_TOPICS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filtrar por fonte"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="min-h-[44px] rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-white"
              >
                <option value="Todas">Todas as fontes</option>
                {Array.from(new Set(news.map((n) => n.source))).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void loadNews(true)}
              disabled={newsLoading}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#334155] bg-[#0B1120] px-3.5 py-2 text-xs font-semibold text-[#F59E0B] hover:border-[#10B981]"
            >
              <RefreshCw className={`h-4 w-4 ${newsLoading ? "animate-spin" : ""}`} />
              Atualizar Feeds RSS
            </button>
          </div>

          {newsSources.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {newsSources.map((s) => (
                <div
                  key={s.id}
                  className="rounded-lg border border-[#334155] bg-[#1E293B] px-3 py-1.5 text-[#CBD5E1]"
                >
                  <span className="font-semibold text-white">{s.name}:</span> {s.status} ({s.count})
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {filteredNews.map((item) => (
              <article
                key={item.id}
                className="flex flex-col justify-between rounded-xl border border-[#334155] bg-[#1E293B] p-5 space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#F59E0B]">{item.source}</span>
                    <FreshnessBadge freshness={item.freshness} />
                  </div>
                  <h3 className="text-sm font-bold text-white leading-snug">{item.title}</h3>
                  <p className="text-xs leading-relaxed text-[#CBD5E1]">{item.summary}</p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {item.topics.map((t) => (
                      <span
                        key={t}
                        className="rounded bg-[#0B1120] border border-[#334155] px-2 py-0.5 text-xs text-[#94A3B8]"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="border-t border-[#334155] pt-3 space-y-2 text-xs text-[#94A3B8]">
                  <div className="grid grid-cols-2 gap-1 tabular-nums">
                    <span>Publicação: {fmtDate(item.publishedAt.slice(0, 10))}</span>
                    <span>Consulta: {new Date(item.fetchedAt).toLocaleTimeString("pt-BR")}</span>
                    <span>Frequência: {item.updateFrequency}</span>
                    <span>Situação: {item.status}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <a
                      href={item.originalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-1.5 text-xs font-semibold text-[#7DD3FC] hover:border-[#38BDF8]"
                    >
                      Ler integral na fonte
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleAnalyzeNewsAi(item.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1E293B] px-3 py-1.5 text-xs font-semibold text-[#F59E0B] hover:bg-[#1B3152]"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Analisar impacto (IA)
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* ── ABA 3: PUBLICAÇÕES, REVISTAS DIGITAIS, RELATÓRIOS & ANÁLISES ── */}
      {activeTab === "publicacoes" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#334155] bg-[#1E293B] p-4">
            <div className="flex flex-wrap gap-2">
              {["Todas", "Publicações", "Revistas digitais", "Relatórios", "Análises de mercado"].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setPubCategoryFilter(cat)}
                  className={`min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    pubCategoryFilter === cat
                      ? "border-[#10B981] bg-[#1E293B] text-[#F59E0B]"
                      : "border-[#334155] bg-[#0B1120] text-[#CBD5E1]"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadPublications(true)}
              disabled={pubsLoading}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#334155] bg-[#0B1120] px-3.5 py-2 text-xs font-semibold text-[#F59E0B]"
            >
              <RefreshCw className={`h-4 w-4 ${pubsLoading ? "animate-spin" : ""}`} />
              Atualizar Acervo
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredPubs.map((pub) => (
              <div
                key={pub.id}
                className="flex flex-col justify-between rounded-xl border border-[#334155] bg-[#1E293B] p-5 space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded bg-[#1E293B] px-2 py-0.5 text-xs font-semibold text-[#F59E0B]">
                      {pub.category}
                    </span>
                    <FreshnessBadge freshness={pub.freshness} />
                  </div>
                  <h3 className="text-sm font-bold text-white">{pub.title}</h3>
                  <div className="text-xs font-semibold text-[#94A3B8]">{pub.publisher}</div>
                  <p className="text-xs leading-relaxed text-[#CBD5E1]">{pub.summary}</p>
                </div>

                <div className="border-t border-[#334155] pt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#94A3B8]">
                  <span className="tabular-nums">
                    Atualização: {fmtDate(pub.publishedAt.slice(0, 10))} · {pub.updateFrequency}
                  </span>
                  <a
                    href={pub.originalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-1.5 text-xs font-semibold text-[#7DD3FC] hover:border-[#38BDF8]"
                  >
                    Abrir documento original
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── ABA 4: INDICADORES ECONÔMICOS & CALENDÁRIO ── */}
      {activeTab === "indicadores" && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Indicadores Econômicos e Classificação de Defasagem</h2>
            <button
              type="button"
              onClick={() => void loadIndicators(true)}
              disabled={indicatorsLoading}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F59E0B]"
            >
              <RefreshCw className={`h-4 w-4 ${indicatorsLoading ? "animate-spin" : ""}`} />
              Atualizar Indicadores
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {indicators.map((ind) => (
              <div key={ind.id} className="rounded-xl border border-[#334155] bg-[#1E293B] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#CBD5E1]">{ind.name}</span>
                  <FreshnessBadge freshness={ind.freshness} />
                </div>
                <div className="font-mono text-2xl font-bold tabular-nums text-white">
                  {ind.valueFormatted}
                </div>
                <div className="space-y-1 text-xs text-[#94A3B8] tabular-nums">
                  <div>Fonte: {ind.source}</div>
                  <div>Publicação: {ind.publishedAt}</div>
                  <div>Frequência: {ind.updateFrequency}</div>
                  <div>Situação: {ind.status}</div>
                </div>
                <a
                  href={ind.originalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#7DD3FC] hover:underline"
                >
                  Consultar fonte oficial <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[#334155] bg-[#1E293B] overflow-hidden">
            <div className="border-b border-[#334155] px-5 py-3">
              <h3 className="text-sm font-bold text-white">Calendário Econômico Institucional</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold text-[#94A3B8] uppercase">
                    <th className="px-4 py-3">Data</th>
                    <th className="px-4 py-3">Evento</th>
                    <th className="px-4 py-3">Instituição</th>
                    <th className="px-4 py-3">Impacto</th>
                    <th className="px-4 py-3">Situação</th>
                    <th className="px-4 py-3">Link</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#334155]/60">
                  {calendar.map((ev) => (
                    <tr key={ev.id} className="hover:bg-[#0B1120]/60">
                      <td className="px-4 py-3 font-mono tabular-nums text-[#CBD5E1]">{fmtDate(ev.date)}</td>
                      <td className="px-4 py-3 font-medium text-white">{ev.event}</td>
                      <td className="px-4 py-3 text-[#94A3B8]">{ev.institution}</td>
                      <td className="px-4 py-3 text-[#F59E0B] font-semibold">{ev.impact}</td>
                      <td className="px-4 py-3 text-[#CBD5E1]">{ev.status}</td>
                      <td className="px-4 py-3">
                        <a
                          href={ev.originalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#7DD3FC] hover:underline"
                        >
                          Fonte <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── ABA 5: COMPARADOR DE MERCADO ── */}
      {activeTab === "comparador" && (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-5 space-y-4">
            <h2 className="text-base font-bold text-white">
              Comparador Unificado: Minha Carteira × Tesouro Direto × Indicadores × Alternativas
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Valor Base (R$)</label>
                <input
                  type="number"
                  min={100}
                  step={500}
                  value={cmpAmount}
                  onChange={(e) => setCmpAmount(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Aporte Mensal (R$)</label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={cmpMonthly}
                  onChange={(e) => setCmpMonthly(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[#94A3B8]">Prazo (Dias Corridos)</label>
                <input
                  type="number"
                  min={30}
                  max={18250}
                  value={cmpDays}
                  onChange={(e) => setCmpDays(Number(e.target.value))}
                  className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2.5 font-mono text-xs text-white"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => void loadCompare()}
                  disabled={cmpLoading}
                  className="min-h-[44px] w-full rounded-lg bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#F59E0B]"
                >
                  {cmpLoading ? "Comparando..." : "Comparar Oportunidades"}
                </button>
              </div>
            </div>
          </div>

          <PlotlyChart
            title="Comparativo de Retorno Bruto e Líquido no Horizonte Escolhido"
            subtitle={`Base ${brl(cmpAmount)} por ${cmpDays} dias (com IR regressivo e custódia B3)`}
            data={cmpChartData}
            layout={{ barmode: "group", yaxis: { title: { text: "Valor Final (R$)" }, gridcolor: "#334155" } }}
            source="Tesouro Transparente + BCB SGS + Motor Tributário SAVIO CDI"
          />

          <div className="rounded-xl border border-[#334155] bg-[#1E293B] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold text-[#94A3B8] uppercase">
                    <th className="px-4 py-3">Alternativa / Título</th>
                    <th className="px-4 py-3">Taxa</th>
                    <th className="px-4 py-3 text-right">Líquido Final</th>
                    <th className="px-4 py-3 text-right">Ret. Líq. (%)</th>
                    <th className="px-4 py-3 text-right">Ret. Real (%)</th>
                    <th className="px-4 py-3">Risco / Liquidez</th>
                    <th className="px-4 py-3">Fonte</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#334155]/60">
                  {cmpResults.map((row, idx) => (
                    <tr key={row.id} className="hover:bg-[#0B1120]/60">
                      <td className="px-4 py-3 font-medium text-white">
                        {idx === 0 && (
                          <span className="mr-2 inline-flex items-center gap-1 rounded bg-[#22C55E]/20 px-1.5 py-0.5 text-xs font-bold text-[#4ADE80]">
                            <TrendingUp className="h-3 w-3" /> Melhor líquido
                          </span>
                        )}
                        {row.nome}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#7DD3FC]">{row.taxaInformadaFormatada}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#4ADE80]">
                        {brl(row.valorLiquidoFinal)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-white">
                        {signedPct(row.rentabilidadeLiquidaPct)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F59E0B]">
                        {signedPct(row.rentabilidadeRealPct)}
                      </td>
                      <td className="px-4 py-3 text-[#CBD5E1]">
                        <div>{row.risk}</div>
                        <div className="text-xs text-[#94A3B8]">{row.liquidity}</div>
                      </td>
                      <td className="px-4 py-3 text-[#94A3B8]">{row.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ── ABA 6: ALERTAS INTELIGENTES ── */}
      {activeTab === "alertas" && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white">Central de Alertas Inteligentes</h2>
            <button
              type="button"
              onClick={() => void loadAlerts()}
              disabled={alertsLoading}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F59E0B]"
            >
              <RefreshCw className={`h-4 w-4 ${alertsLoading ? "animate-spin" : ""}`} />
              Reavaliar Regras Agora
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {triggeredAlerts.length === 0 && (
              <div className="md:col-span-2 rounded-xl border border-[#334155] bg-[#1E293B] p-6 text-center text-xs text-[#94A3B8]">
                Nenhum gatilho disparado no momento pelos critérios monitorados.
              </div>
            )}
            {triggeredAlerts.map((al) => (
              <div
                key={al.id}
                className="rounded-xl border border-[#10B981]/50 bg-[#1E293B] p-4 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F59E0B]">
                    <AlertTriangle className="h-4 w-4" />
                    Prioridade: {al.severity}
                  </span>
                  <span className="text-xs text-[#94A3B8]">{al.source}</span>
                </div>
                <h3 className="text-sm font-bold text-white">{al.title}</h3>
                <p className="text-xs text-[#CBD5E1]">{al.detail}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-5 space-y-4">
            <h3 className="text-sm font-bold text-white">Configurar Gatilhos Personalizados</h3>
            {!authenticated ? (
              <p className="text-xs text-[#94A3B8]">
                Entre na sua conta em <strong>Minha Carteira</strong> para salvar e gerenciar seus alertas personalizados no SQLite.
              </p>
            ) : (
              <>
                <form onSubmit={handleCreateAlertRule} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <input
                    required
                    type="text"
                    value={newRuleName}
                    onChange={(e) => setNewRuleName(e.target.value)}
                    placeholder="Nome da regra"
                    className="rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-white"
                  />
                  <select
                    value={newRuleType}
                    onChange={(e) => setNewRuleType(e.target.value as SmartAlertRule["rule_type"])}
                    className="rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-white"
                  >
                    <option value="TESOURO_PRE_TAXA">Taxa Tesouro Prefixado &gt;= (%)</option>
                    <option value="TESOURO_IPCA_TAXA">Juro Real Tesouro IPCA+ &gt;= (%)</option>
                    <option value="SELIC_MUDANCA">Selic Meta &gt;= (%)</option>
                    <option value="IPCA_LIMITE">IPCA 12m &gt;= (%)</option>
                    <option value="VENCIMENTO_PROXIMO">Vencimento em até N dias</option>
                    <option value="NOTICIA_CARTEIRA">Notícia afetando carteira</option>
                    <option value="OPORTUNIDADE_CDI">Prêmio acima do CDI (p.p.)</option>
                  </select>
                  <input
                    type="number"
                    step={0.1}
                    value={newRuleThreshold}
                    onChange={(e) => setNewRuleThreshold(Number(e.target.value))}
                    className="rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#F59E0B]"
                  >
                    <Plus className="h-4 w-4" />
                    Criar Alerta
                  </button>
                </form>

                {alertStatusMsg && <p className="text-xs text-[#4ADE80]">{alertStatusMsg}</p>}

                {alertRules.length > 0 && (
                  <div className="space-y-2 border-t border-[#334155] pt-3">
                    {alertRules.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-white">{r.name}</span>
                          <span className="ml-2 font-mono text-[#F59E0B]">
                            ({r.rule_type} · gatilho: {r.threshold_value})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAlertRule(r.id)}
                          aria-label={`Excluir regra ${r.name}`}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded px-2 text-xs text-[#F87171] hover:bg-[#F87171]/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Excluir
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ── ABA 7: BOLETIM DIÁRIO SAVIO INVESTIMENTOS ── */}
      {activeTab === "boletim" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#334155] bg-[#1E293B] p-5">
            <div>
              <h2 className="font-['Plus_Jakarta_Sans'] text-lg font-bold text-[#F59E0B]">
                BOLETIM DIÁRIO SAVIO INVESTIMENTOS
              </h2>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Relatório consolidado com 10 seções fundamentadas em indicadores BCB, Tesouro Transparente, notícias recentes e sua carteira.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {bulletin && (
                <>
                  <button
                    type="button"
                    onClick={() => downloadJson(`boletim_savio_${bulletin.generatedAt.slice(0, 10)}.json`, bulletin)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs font-semibold text-[#CBD5E1]"
                  >
                    <Download className="h-4 w-4 text-[#10B981]" />
                    Exportar JSON
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsv(
                        `boletim_savio_${bulletin.generatedAt.slice(0, 10)}.csv`,
                        ["Seção", "Conteúdo"],
                        [
                          ["1. Cenário Econômico", bulletin.sections.cenarioEconomico],
                          ["2. Selic", bulletin.sections.selic],
                          ["3. CDI", bulletin.sections.cdi],
                          ["4. IPCA", bulletin.sections.ipca],
                          ["5. Taxas Títulos Públicos", bulletin.sections.taxasTitulosPublicos],
                          ["6. Notícias Relevantes", bulletin.sections.noticiasRelevantes.join(" | ")],
                          ["7. Publicações Recentes", bulletin.sections.publicacoesRecentes.join(" | ")],
                          ["8. Impactos na Carteira", bulletin.sections.impactosCarteira],
                          ["9. Oportunidades", bulletin.sections.oportunidadesIdentificadas.join(" | ")],
                          ["10. Pontos de Atenção", bulletin.sections.pontosDeAtencao.join(" | ")],
                        ]
                      )
                    }
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs font-semibold text-[#CBD5E1]"
                  >
                    <Download className="h-4 w-4 text-[#22C55E]" />
                    Exportar CSV
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => void handleGenerateBulletin()}
                disabled={bulletinLoading}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#F59E0B] disabled:opacity-60"
              >
                <Sparkles className="h-4 w-4" />
                {bulletinLoading ? "Gerando Boletim..." : "Gerar Boletim Diário"}
              </button>
            </div>
          </div>

          {bulletinError && (
            <div className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 p-4 text-xs text-[#FCA5A5]">
              {bulletinError}
            </div>
          )}

          {bulletin && (
            <div className="rounded-xl border border-[#10B981]/40 bg-[#1E293B] p-6 space-y-5">
              <div className="border-b border-[#334155] pb-3">
                <div className="text-base font-bold text-white">{bulletin.title}</div>
                <div className="mt-1 font-mono text-xs text-[#F59E0B] tabular-nums">
                  {bulletin.closingReference}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-[#334155] bg-[#0B1120] p-4">
                  <h3 className="text-xs font-bold text-[#F59E0B] uppercase">1. Resumo do Cenário Econômico</h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">{bulletin.sections.cenarioEconomico}</p>
                </div>
                <div className="rounded-lg border border-[#334155] bg-[#0B1120] p-4 space-y-2 text-xs text-[#CBD5E1]">
                  <h3 className="text-xs font-bold text-[#F59E0B] uppercase">2-4. Selic, CDI e IPCA</h3>
                  <p><strong>Selic:</strong> {bulletin.sections.selic}</p>
                  <p><strong>CDI:</strong> {bulletin.sections.cdi}</p>
                  <p><strong>IPCA:</strong> {bulletin.sections.ipca}</p>
                </div>
                <div className="rounded-lg border border-[#334155] bg-[#0B1120] p-4">
                  <h3 className="text-xs font-bold text-[#F59E0B] uppercase">5. Taxas dos Títulos Públicos</h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">{bulletin.sections.taxasTitulosPublicos}</p>
                </div>
                <div className="rounded-lg border border-[#334155] bg-[#0B1120] p-4">
                  <h3 className="text-xs font-bold text-[#F59E0B] uppercase">8. Impactos na Carteira</h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">{bulletin.sections.impactosCarteira}</p>
                </div>
                <div className="rounded-lg border border-[#334155] bg-[#0B1120] p-4">
                  <h3 className="text-xs font-bold text-[#7DD3FC] uppercase">6-7. Notícias e Publicações Recentes</h3>
                  <ul className="mt-2 space-y-1 text-xs text-[#CBD5E1] list-disc pl-4">
                    {bulletin.sections.noticiasRelevantes.map((n, i) => <li key={`n-${i}`}>{n}</li>)}
                    {bulletin.sections.publicacoesRecentes.map((p, i) => <li key={`p-${i}`}>{p}</li>)}
                  </ul>
                </div>
                <div className="rounded-lg border border-[#334155] bg-[#0B1120] p-4">
                  <h3 className="text-xs font-bold text-[#4ADE80] uppercase">9-10. Oportunidades e Pontos de Atenção</h3>
                  <ul className="mt-2 space-y-1 text-xs text-[#CBD5E1] list-disc pl-4">
                    {bulletin.sections.oportunidadesIdentificadas.map((o, i) => <li key={`o-${i}`}>{o}</li>)}
                    {bulletin.sections.pontosDeAtencao.map((a, i) => <li key={`a-${i}`} className="text-[#FBBF24]">{a}</li>)}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── ABA 8: CHAT SAVIO ── */}
      {activeTab === "chat" && (
        <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-5 space-y-4">
          <div className="border-b border-[#334155] pb-3">
            <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-base font-bold text-[#F59E0B]">
              <MessageSquare className="h-5 w-5" />
              CHAT SAVIO — Consultoria Contextual Baseada em Fontes Oficiais
            </h2>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Pergunte sobre o mercado, notícias, títulos do Tesouro ou sua carteira. O CHAT SAVIO cita as fontes consultadas e separa fatos de cenários hipotéticos.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {QUICK_CHAT_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void handleSendChat(q)}
                disabled={chatLoading}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-1.5 text-xs text-[#CBD5E1] hover:border-[#10B981] hover:text-white"
              >
                <ArrowUpRight className="h-3.5 w-3.5 text-[#10B981]" />
                {q}
              </button>
            ))}
          </div>

          <div className="max-h-[420px] min-h-[220px] overflow-y-auto space-y-3 rounded-lg border border-[#334155] bg-[#0B1120] p-4">
            {chatMessages.length === 0 && (
              <p className="text-xs text-[#94A3B8]">
                Selecione uma pergunta sugerida acima ou escreva sua dúvida abaixo para iniciar a conversa com o CHAT SAVIO.
              </p>
            )}
            {chatMessages.map((msg, i) => (
              <div
                key={i}
                className={`rounded-lg p-3 text-xs leading-relaxed ${
                  msg.role === "user"
                    ? "ml-auto max-w-[85%] bg-[#1E293B] border border-[#10B981]/40 text-white"
                    : "mr-auto max-w-[92%] bg-[#1E293B] border border-[#334155] text-[#CBD5E1]"
                }`}
              >
                <div className="mb-1 text-xs font-bold text-[#F59E0B]">
                  {msg.role === "user" ? "Você" : "CHAT SAVIO"}
                </div>
                <div className="whitespace-pre-wrap">{msg.text}</div>
                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-2 border-t border-[#334155] pt-1.5 text-xs text-[#94A3B8]">
                    Fontes consultadas: {msg.sources.join(" · ")}
                  </div>
                )}
              </div>
            ))}
          </div>

          {chatError && (
            <div className="rounded-lg border border-[#F87171]/40 bg-[#F87171]/10 p-3 text-xs text-[#FCA5A5]">
              {chatError}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendChat();
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Pergunte sobre Selic, Tesouro Direto, notícias ou sua carteira..."
              className="flex-1 min-w-[240px] rounded-lg border border-[#334155] bg-[#0B1120] px-3.5 py-2.5 text-xs text-white placeholder-[#94A3B8]"
            />
            <button
              type="submit"
              disabled={chatLoading || !chatInput.trim()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#F59E0B] disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {chatLoading ? "Consultando..." : "Enviar"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
