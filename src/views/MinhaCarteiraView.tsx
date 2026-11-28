import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowDownRight,
  ArrowUpCircle,
  ArrowUpRight,
  Check,
  CheckSquare,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  History,
  Landmark,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
} from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import { useFintechUi } from "../context/FintechUiContext.tsx";
import type {
  AuditLogEntry,
  BackupHistoryEntry,
  PortfolioAsset,
  PortfolioLotValuation,
  PortfolioTransaction,
  TesouroTitleOffer,
} from "../types/finance.ts";
import { exportPortfolioExcel, exportPortfolioPdf } from "../utils/exportReports.ts";
import { brl, downloadCsv, downloadJson, fmtDate, pct, signedPct } from "../utils/formatters.ts";

interface EnrichedAsset extends PortfolioAsset {
  daysElapsed: number;
  annualRateEstimatedPct: number;
  estimatedGrossValue: number;
  estimatedNetValue: number;
  estimatedTaxAndCustody: number;
  estimatedGainReais: number;
  estimatedGainPct: number;
  valuationSource?: string;
  livePuVenda?: number | null;
  lotsCount?: number;
}

interface PortfolioSummaryResponse {
  totalInvested: number;
  totalEstimatedGross: number;
  totalEstimatedNet: number;
  totalEstimatedTaxAndCustody: number;
  totalEstimatedGainReais: number;
  totalEstimatedGainPct: number;
  weightedAnnualPct: number;
  cdiReferencePct: number;
  selicReferencePct?: number;
  ipcaReferencePct?: number;
  updatedAt?: string;
  tesouroBaseDate?: string | null;
  distribution: Array<{ category: string; invested: number; estimated: number; sharePct: number }>;
  assets: EnrichedAsset[];
  projectionSeries: Array<{
    mes: number;
    carteiraEstimada: number;
    cdiBenchmark: number;
    capitalAplicado: number;
  }>;
  methodologyNote: string;
}

const CATEGORIES = [
  "Tesouro Direto",
  "CDB / RDB",
  "LCI / LCA",
  "Fundo de Investimento",
  "Poupança",
  "Ações / ETFs / FIIs",
  "Outros",
];

const INDEXERS = ["CDI", "IPCA", "SELIC", "PREFIXADO", "POUPANÇA"];

export interface AllocationBucket {
  id: "selic" | "ipca" | "pre" | "variavel";
  name: string;
  shortName: string;
  description: string;
  color: string;
  defaultPct: number;
}

export const ALLOCATION_BUCKETS: AllocationBucket[] = [
  {
    id: "selic",
    name: "Pós-fixado (Selic / CDI / Caixa)",
    shortName: "Selic / CDI",
    description: "Tesouro Selic, CDB/RDB DI, LCI/LCA DI e Liquidez Diária",
    color: "#10B981",
    defaultPct: 35,
  },
  {
    id: "ipca",
    name: "Inflação (Tesouro IPCA+ / Debêntures)",
    shortName: "IPCA+",
    description: "Tesouro IPCA+, CDB IPCA+ e proteção contra a inflação",
    color: "#F59E0B",
    defaultPct: 35,
  },
  {
    id: "pre",
    name: "Prefixado (Taxa Fixa Garantida)",
    shortName: "Prefixado",
    description: "Tesouro Prefixado, CDB Pré e taxas nominais travadas",
    color: "#3B82F6",
    defaultPct: 15,
  },
  {
    id: "variavel",
    name: "Renda Variável (Ações / FIIs)",
    shortName: "Ações / FIIs",
    description: "Ações, Fundos Imobiliários, ETFs e Multimercados",
    color: "#8B5CF6",
    defaultPct: 15,
  },
];

interface MinhaCarteiraViewProps {
  offers?: TesouroTitleOffer[];
  onRefreshAll?: () => Promise<void> | void;
}

export function MinhaCarteiraView({ offers = [], onRefreshAll }: MinhaCarteiraViewProps) {
  const { authFetch } = useAuth();
  const { maskValue } = useFintechUi();
  const [summary, setSummary] = useState<PortfolioSummaryResponse | null>(null);
  const [transactions, setTransactions] = useState<PortfolioTransaction[]>([]);
  const [lotValuation, setLotValuation] = useState<PortfolioLotValuation | null>(null);
  const [lotsMeta, setLotsMeta] = useState<Array<{ id: string; asset_name: string }>>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [backupHistory, setBackupHistory] = useState<BackupHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<"visao_geral" | "rebalanceamento" | "limpar_atualizar">("visao_geral");
  const [refreshingPortfolio, setRefreshingPortfolio] = useState(false);
  const [lastRefreshAt, setLastRefreshAt] = useState<string | null>(null);
  const [selectedClearIds, setSelectedClearIds] = useState<number[]>([]);
  const [clearCategory, setClearCategory] = useState<string>("");
  const [pendingClearAction, setPendingClearAction] = useState<{
    scope: "all" | "category" | "selected";
    label: string;
    count: number;
    category?: string;
    assetIds?: number[];
  } | null>(null);
  const [pendingSnapshotRestoreId, setPendingSnapshotRestoreId] = useState<number | null>(null);
  const [clearingBusy, setClearingBusy] = useState(false);

  // Calculadora de Rebalanceamento
  const [novoAporte, setNovoAporte] = useState<number>(1000);
  const [targetPcts, setTargetPcts] = useState<Record<string, number>>({
    selic: 35,
    ipca: 35,
    pre: 15,
    variavel: 15,
  });

  // Confirmações inline (sem window.confirm)
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const [pendingRestorePayload, setPendingRestorePayload] = useState<{
    filename: string;
    assetsCount: number;
    payload: Record<string, unknown>;
  } | null>(null);

  // Integração / Importação Tesouro Direto
  const [showTesouroImport, setShowTesouroImport] = useState(false);
  const [importPreview, setImportPreview] = useState<
    Array<{
      name: string;
      institution: string;
      invested_amount: number;
      application_date: string;
      maturity_date: string | null;
      contracted_rate: string;
      quantity: number;
    }>
  >([]);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [syncOfferKey, setSyncOfferKey] = useState("");
  const [syncQty, setSyncQty] = useState(1.5);
  const [syncInvested, setSyncInvested] = useState(5000);
  const [syncInstitution, setSyncInstitution] = useState("Corretora / Tesouro Direto");
  const [syncAppDate, setSyncAppDate] = useState(() => new Date().toISOString().slice(0, 10));
  const tesouroCsvRef = useRef<HTMLInputElement | null>(null);

  // Formulário de Criação/Edição
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Tesouro Direto");
  const [institution, setInstitution] = useState("");
  const [investedAmount, setInvestedAmount] = useState(5000);
  const [applicationDate, setApplicationDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [contractedRate, setContractedRate] = useState("IPCA + 6,50%");
  const [rateValue, setRateValue] = useState(6.5);
  const [indexer, setIndexer] = useState("IPCA");
  const [maturityDate, setMaturityDate] = useState("2030-08-15");
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");

  // Movimentação (Aporte / Resgate)
  const [txAsset, setTxAsset] = useState<EnrichedAsset | null>(null);
  const [txType, setTxType] = useState<"APORTE" | "RESGATE">("APORTE");
  const [txAmount, setTxAmount] = useState(1000);
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txNotes, setTxNotes] = useState("");

  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const sumUrl = forceRefresh ? "/api/portfolio/summary?refresh=true" : "/api/portfolio/summary";
        const [sumRes, listRes, lotsRes, auditRes] = await Promise.all([
          authFetch(sumUrl),
          authFetch("/api/portfolio/assets"),
          authFetch("/api/portfolio/lots"),
          authFetch("/api/portfolio/audit-logs"),
        ]);

        const sumJson = await sumRes.json();
        const listJson = await listRes.json();
        const lotsJson = lotsRes.ok ? await lotsRes.json() : null;
        const auditJson = auditRes.ok ? await auditRes.json() : null;

        if (!sumRes.ok) throw new Error(sumJson.error || "Erro ao carregar resumo da carteira");
        setSummary(sumJson);
        setTransactions(listJson.transactions ?? []);
        setLotValuation(lotsJson?.valuation ?? null);
        setLotsMeta(lotsJson?.lotsMeta ?? []);
        setAuditLogs(auditJson?.logs ?? []);
        setBackupHistory(auditJson?.backups ?? []);
        setSelectedClearIds((prev) => {
          const validIds = new Set(((sumJson.assets ?? []) as EnrichedAsset[]).map((a) => a.id));
          return prev.filter((id) => validIds.has(id));
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro ao carregar carteira");
      } finally {
        setLoading(false);
      }
    },
    [authFetch]
  );

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const handleRefreshPortfolio = async () => {
    setRefreshingPortfolio(true);
    setError(null);
    setStatusMessage(null);
    try {
      await Promise.all([loadAll(true), Promise.resolve(onRefreshAll?.())]);
      const nowLabel = new Date().toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      setLastRefreshAt(nowLabel);
      setStatusMessage(
        `Carteira atualizada às ${nowLabel}: cotações do Tesouro Direto, taxas BCB e tributação por lote recalculadas.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar cotações da carteira.");
    } finally {
      setRefreshingPortfolio(false);
    }
  };

  const confirmClearPortfolio = async () => {
    if (!pendingClearAction) return;
    setClearingBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await authFetch("/api/portfolio/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmClear: true,
          scope: pendingClearAction.scope,
          category: pendingClearAction.category,
          assetIds: pendingClearAction.assetIds,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha ao limpar a carteira.");
      setPendingClearAction(null);
      setSelectedClearIds([]);
      setStatusMessage(
        `Limpeza concluída: ${json.removedCount} ativo(s) removido(s). Um snapshot automático com SHA-256 foi salvo para recuperação.`
      );
      await loadAll(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao limpar carteira.");
    } finally {
      setClearingBusy(false);
    }
  };

  const confirmRestoreSnapshot = async (snapshotId: number) => {
    setClearingBusy(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await authFetch(`/api/portfolio/snapshots/${snapshotId}/restore`, {
        method: "POST",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha ao restaurar snapshot.");
      setPendingSnapshotRestoreId(null);
      setStatusMessage(
        `Snapshot #${snapshotId} restaurado com sucesso (${json.restoredCount} ativo(s)).`
      );
      await loadAll(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao restaurar snapshot.");
    } finally {
      setClearingBusy(false);
    }
  };

  const getAssetBucket = (asset: EnrichedAsset): "selic" | "ipca" | "pre" | "variavel" => {
    const cat = (asset.category || "").toLowerCase();
    const ind = (asset.indexer || "").toLowerCase();
    const n = (asset.name || "").toLowerCase();

    if (
      cat.includes("ações") ||
      cat.includes("fii") ||
      cat.includes("etf") ||
      cat.includes("fundo") ||
      n.includes("fii") ||
      n.includes("ação") ||
      n.includes("ações")
    ) {
      return "variavel";
    }
    if (ind.includes("ipca") || n.includes("ipca")) {
      return "ipca";
    }
    if (ind.includes("pre") || n.includes("prefixado")) {
      return "pre";
    }
    return "selic";
  };

  const rebalanceData = useMemo(() => {
    const assets = summary?.assets ?? [];
    const currentByBucket: Record<string, number> = {
      selic: 0,
      ipca: 0,
      pre: 0,
      variavel: 0,
    };
    for (const a of assets) {
      const b = getAssetBucket(a);
      currentByBucket[b] = (currentByBucket[b] || 0) + (a.invested_amount || 0);
    }

    const currentTotal = Object.values(currentByBucket).reduce((acc, v) => acc + v, 0);
    const aporte = Math.max(0, novoAporte || 0);
    const targetTotal = currentTotal + aporte;

    const totalTargetPct = Object.values(targetPcts).reduce((acc, v) => acc + (Number(v) || 0), 0);

    const idealValues: Record<string, number> = {};
    const deficits: Record<string, number> = {};
    let totalDeficit = 0;

    for (const b of ALLOCATION_BUCKETS) {
      const pctVal = targetPcts[b.id] ?? b.defaultPct;
      const effPct = totalTargetPct > 0 ? (pctVal / totalTargetPct) * 100 : 25;
      const ideal = targetTotal * (effPct / 100);
      idealValues[b.id] = ideal;

      const current = currentByBucket[b.id] || 0;
      const def = Math.max(0, ideal - current);
      deficits[b.id] = def;
      totalDeficit += def;
    }

    const suggestedAporte: Record<string, number> = {};
    for (const b of ALLOCATION_BUCKETS) {
      if (aporte <= 0) {
        suggestedAporte[b.id] = 0;
      } else if (totalDeficit > 0) {
        if (aporte <= totalDeficit) {
          suggestedAporte[b.id] = aporte * (deficits[b.id] / totalDeficit);
        } else {
          const excess = aporte - totalDeficit;
          const pctVal = targetPcts[b.id] ?? b.defaultPct;
          const effPct = totalTargetPct > 0 ? pctVal / totalTargetPct : 0.25;
          suggestedAporte[b.id] = deficits[b.id] + excess * effPct;
        }
      } else {
        const pctVal = targetPcts[b.id] ?? b.defaultPct;
        const effPct = totalTargetPct > 0 ? pctVal / totalTargetPct : 0.25;
        suggestedAporte[b.id] = aporte * effPct;
      }
    }

    const rows = ALLOCATION_BUCKETS.map((b) => {
      const current = currentByBucket[b.id] || 0;
      const currentPct = currentTotal > 0 ? (current / currentTotal) * 100 : 0;
      const targetPct = targetPcts[b.id] ?? b.defaultPct;
      const suggested = suggestedAporte[b.id] || 0;
      const suggestedShare = aporte > 0 ? (suggested / aporte) * 100 : 0;
      const projected = current + suggested;
      const projectedPct = targetTotal > 0 ? (projected / targetTotal) * 100 : 0;
      const isUnderweight = (deficits[b.id] || 0) > 0.01;

      return {
        bucket: b,
        current,
        currentPct,
        targetPct,
        suggested,
        suggestedShare,
        projected,
        projectedPct,
        deficit: deficits[b.id] || 0,
        isUnderweight,
      };
    });

    return {
      currentTotal,
      targetTotal,
      aporte,
      totalTargetPct,
      totalDeficit,
      rows,
    };
  }, [summary, novoAporte, targetPcts]);

  const applyPreset = (preset: "conservador" | "moderado" | "arrojado" | "renda_fixa" | "equilibrado") => {
    if (preset === "conservador") setTargetPcts({ selic: 50, ipca: 30, pre: 15, variavel: 5 });
    else if (preset === "moderado") setTargetPcts({ selic: 35, ipca: 35, pre: 15, variavel: 15 });
    else if (preset === "arrojado") setTargetPcts({ selic: 20, ipca: 35, pre: 15, variavel: 30 });
    else if (preset === "renda_fixa") setTargetPcts({ selic: 40, ipca: 40, pre: 20, variavel: 0 });
    else setTargetPcts({ selic: 25, ipca: 25, pre: 25, variavel: 25 });
  };

  const normalizeTargets = () => {
    const sum = Object.values(targetPcts).reduce((acc, v) => acc + (Number(v) || 0), 0);
    if (sum <= 0) return;
    const next: Record<string, number> = {};
    for (const k of Object.keys(targetPcts)) {
      next[k] = Math.round(((targetPcts[k] || 0) / sum) * 100);
    }
    setTargetPcts(next);
  };

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setCategory("Tesouro Direto");
    setInstitution("");
    setInvestedAmount(5000);
    setApplicationDate(new Date().toISOString().slice(0, 10));
    setContractedRate("100% CDI");
    setRateValue(100);
    setIndexer("CDI");
    setMaturityDate("");
    setQuantity(1);
    setNotes("");
  };

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    const payload = {
      name,
      category,
      institution,
      invested_amount: investedAmount,
      application_date: applicationDate,
      contracted_rate: contractedRate,
      rate_value: rateValue,
      indexer,
      maturity_date: maturityDate || null,
      quantity,
      notes,
    };

    const res = await authFetch(
      editingId ? `/api/portfolio/assets/${editingId}` : "/api/portfolio/assets",
      {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    );
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Erro ao salvar ativo");
      return;
    }
    setStatusMessage(editingId ? "Ativo atualizado com registro de auditoria." : "Novo ativo e lote inicial cadastrados.");
    resetForm();
    await loadAll();
  };

  const handleEdit = (a: EnrichedAsset) => {
    setEditingId(a.id);
    setName(a.name);
    setCategory(a.category);
    setInstitution(a.institution);
    setInvestedAmount(a.invested_amount);
    setApplicationDate(a.application_date);
    setContractedRate(a.contracted_rate);
    setRateValue(a.rate_value);
    setIndexer(a.indexer);
    setMaturityDate(a.maturity_date ?? "");
    setQuantity(a.quantity);
    setNotes(a.notes);
  };

  const confirmDeleteAsset = async (id: number) => {
    setError(null);
    const res = await authFetch(`/api/portfolio/assets/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setError(json.error || "Falha ao excluir ativo.");
      return;
    }
    setPendingDeleteId(null);
    setStatusMessage("Ativo excluído e registrado na trilha de auditoria.");
    await loadAll();
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txAsset) return;
    setError(null);
    setStatusMessage(null);
    const res = await authFetch("/api/portfolio/transactions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        asset_id: txAsset.id,
        type: txType,
        amount: txAmount,
        tx_date: txDate,
        notes: txNotes,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Erro ao registrar movimentação");
      return;
    }
    setTxAsset(null);
    setTxNotes("");
    setStatusMessage(
      txType === "APORTE"
        ? "Aporte registrado com criação automática de novo lote."
        : "Resgate registrado com baixa FIFO (PEPS) nos lotes."
    );
    await loadAll();
  };

  const handleBackup = async () => {
    const res = await authFetch("/api/portfolio/backup");
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Erro ao gerar backup.");
      return;
    }
    downloadJson(`savio_cdi_backup_${new Date().toISOString().slice(0, 10)}.json`, json);
    await loadAll();
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const assetsArr = Array.isArray(parsed.assets) ? parsed.assets : [];
      if (assetsArr.length === 0 && !Array.isArray(parsed.assets)) {
        throw new Error("Arquivo JSON sem lista válida de ativos.");
      }
      setPendingRestorePayload({
        filename: file.name,
        assetsCount: assetsArr.length,
        payload: parsed,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao ler arquivo de backup");
    } finally {
      e.target.value = "";
    }
  };

  const confirmRestoreBackup = async () => {
    if (!pendingRestorePayload) return;
    setError(null);
    setStatusMessage(null);
    try {
      const res = await authFetch("/api/portfolio/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...pendingRestorePayload.payload,
          confirmReplace: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha na restauração");
      setPendingRestorePayload(null);
      setStatusMessage(
        `Backup restaurado com sucesso (${json.restoredCount} ativos). Snapshot automático pré-restauração salvo.`
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao restaurar backup");
    }
  };

  const lotAssetNameMap = new Map(lotsMeta.map((l) => [l.id, l.asset_name]));

  const buildExportBundle = () => {
    if (!summary) return null;
    return {
      totalInvested: summary.totalInvested,
      totalEstimatedGross: summary.totalEstimatedGross,
      totalEstimatedNet: summary.totalEstimatedNet,
      totalEstimatedTaxAndCustody: summary.totalEstimatedTaxAndCustody,
      weightedAnnualPct: summary.weightedAnnualPct,
      assets: summary.assets,
      lots: lotValuation?.lots ?? [],
      lotAssetNames: lotAssetNameMap,
      transactions,
    };
  };

  const handleExportExcel = () => {
    const bundle = buildExportBundle();
    if (!bundle) return;
    exportPortfolioExcel(bundle);
    setStatusMessage("Planilha Excel (.xlsx) exportada com as abas Resumo, Lotes Ativos e Histórico.");
  };

  const handleExportPdf = async () => {
    const bundle = buildExportBundle();
    if (!bundle) return;
    setExportingPdf(true);
    setStatusMessage(null);
    try {
      const outcome = await exportPortfolioPdf(bundle);
      setStatusMessage(
        outcome === "shared"
          ? "Extrato PDF compartilhado via folha nativa do dispositivo."
          : "Extrato PDF (.pdf) salvo com sucesso."
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const distributionData: Data[] =
    summary && summary.distribution.length > 0
      ? [
          {
            type: "pie",
            hole: 0.55,
            labels: summary.distribution.map((d) => d.category),
            values: summary.distribution.map((d) => d.invested),
            marker: {
              colors: ["#10B981", "#3B82F6", "#F59E0B", "#8B5CF6", "#38BDF8", "#EC4899", "#94A3B8"],
            },
            textinfo: "label+percent",
            textfont: { color: "#F8FAFC", size: 12 },
          },
        ]
      : [];

  const projectionData: Data[] =
    summary && summary.projectionSeries.length > 0
      ? [
          {
            type: "scatter",
            mode: "lines",
            name: "Carteira Estimada",
            x: summary.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: summary.projectionSeries.map((p) => p.carteiraEstimada),
            line: { color: "#10B981", width: 2.5 },
          },
          {
            type: "scatter",
            mode: "lines",
            name: `Benchmark CDI (${pct(summary.cdiReferencePct)})`,
            x: summary.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: summary.projectionSeries.map((p) => p.cdiBenchmark),
            line: { color: "#F59E0B", width: 2, dash: "dash" },
          },
          {
            type: "scatter",
            mode: "lines",
            name: "Capital Aplicado",
            x: summary.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: summary.projectionSeries.map((p) => p.capitalAplicado),
            line: { color: "#94A3B8", width: 1.5, dash: "dot" },
          },
        ]
      : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F8FAFC]">
            Minha Carteira de Investimentos
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Controle individual por lotes (FIFO/PEPS), tributação IOF/IR/B3 por lote, backups com checksum SHA-256 e trilha de auditoria.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={!summary}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] transition-colors hover:bg-[#34D399] disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Exportar Excel (.xlsx)
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={!summary || exportingPdf}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#F59E0B] px-4 py-2 text-xs font-bold text-[#0B1120] transition-colors hover:bg-[#FBBF24] disabled:opacity-50"
          >
            <FileText className="h-4 w-4" />
            {exportingPdf ? "Gerando PDF..." : "Exportar PDF (.pdf)"}
          </button>

          <button
            type="button"
            onClick={() =>
              summary &&
              downloadCsv(
                "savio_cdi_carteira.csv",
                [
                  "Ativo",
                  "Categoria",
                  "Instituicao",
                  "Aplicacao",
                  "Vencimento",
                  "Indexador",
                  "Taxa Contratada",
                  "Capital Aplicado",
                  "Bruto Estimado",
                  "Liquido Estimado",
                  "Retorno (%)",
                ],
                summary.assets.map((a) => [
                  a.name,
                  a.category,
                  a.institution,
                  a.application_date,
                  a.maturity_date ?? "",
                  a.indexer,
                  a.contracted_rate,
                  a.invested_amount,
                  a.estimatedGrossValue,
                  a.estimatedNetValue,
                  a.estimatedGainPct,
                ])
              )
            }
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#10B981]"
          >
            <Download className="h-4 w-4 text-[#60A5FA]" />
            CSV
          </button>

          <button
            type="button"
            onClick={() => void handleBackup()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#10B981]"
          >
            <Download className="h-4 w-4 text-[#10B981]" />
            Backup JSON
          </button>

          <button
            type="button"
            onClick={() => setShowTesouroImport((v) => !v)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#F59E0B]/60 bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F59E0B] hover:bg-[#0B1120]"
          >
            <Landmark className="h-4 w-4 text-[#F59E0B]" />
            Integrar Tesouro / B3 (CSV)
          </button>

          <button
            type="button"
            onClick={() => restoreInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]"
          >
            <Upload className="h-4 w-4 text-[#F59E0B]" />
            Restaurar Backup
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json"
            onChange={(e) => void handleSelectRestoreFile(e)}
            className="hidden"
          />
        </div>
      </div>

      {/* Sub-abas da Carteira */}
      <div
        role="tablist"
        aria-label="Seções de Minha Carteira"
        className="flex flex-wrap gap-2 rounded-2xl border border-[#334155] bg-[#1E293B] p-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === "visao_geral"}
          onClick={() => setActiveSubTab("visao_geral")}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors sm:flex-none ${
            activeSubTab === "visao_geral"
              ? "bg-[#10B981] text-[#0B1120]"
              : "text-[#CBD5E1] hover:bg-[#0B1120]/60 hover:text-[#F8FAFC]"
          }`}
        >
          <Wallet className="h-4 w-4" />
          Carteira & Posições
          <span
            className={`rounded-md px-1.5 py-0.5 font-mono text-xs tabular-nums ${
              activeSubTab === "visao_geral"
                ? "bg-[#0B1120]/20 text-[#0B1120]"
                : "bg-[#0B1120] text-[#94A3B8]"
            }`}
          >
            {summary?.assets.length ?? 0}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === "rebalanceamento"}
          onClick={() => setActiveSubTab("rebalanceamento")}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors sm:flex-none ${
            activeSubTab === "rebalanceamento"
              ? "bg-[#38BDF8] text-[#0B1120]"
              : "text-[#CBD5E1] hover:bg-[#0B1120]/60 hover:text-[#F8FAFC]"
          }`}
        >
          <Scale className="h-4 w-4" />
          Meta de Alocação & Novo Aporte
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeSubTab === "limpar_atualizar"}
          onClick={() => setActiveSubTab("limpar_atualizar")}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors sm:flex-none ${
            activeSubTab === "limpar_atualizar"
              ? "bg-[#F59E0B] text-[#0B1120]"
              : "text-[#CBD5E1] hover:bg-[#0B1120]/60 hover:text-[#F8FAFC]"
          }`}
        >
          <RefreshCw className={`h-4 w-4 ${refreshingPortfolio ? "animate-spin" : ""}`} />
          Limpar & Atualizar
        </button>
      </div>

      {/* Confirmação inline de Restauração Destrutiva */}
      {pendingRestorePayload && (
        <div
          role="alertdialog"
          aria-labelledby="restore-confirm-title"
          className="rounded-2xl border border-[#F59E0B]/60 bg-[#1E293B] p-4 space-y-3"
        >
          <div id="restore-confirm-title" className="text-sm font-bold text-[#F59E0B]">
            Confirmar restauração do backup "{pendingRestorePayload.filename}"
          </div>
          <p className="text-xs text-[#CBD5E1]">
            Esta ação substituirá sua posição atual pelos {pendingRestorePayload.assetsCount} ativo(s) do arquivo selecionado. Um snapshot automático da sua carteira atual será gravado antes da substituição.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void confirmRestoreBackup()}
              className="min-h-[44px] rounded-xl bg-[#F59E0B] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#FBBF24]"
            >
              Confirmar Restauração
            </button>
            <button
              type="button"
              onClick={() => setPendingRestorePayload(null)}
              className="min-h-[44px] rounded-xl border border-[#334155] bg-[#0B1120] px-4 py-2 text-xs font-semibold text-[#CBD5E1]"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Confirmação inline de Exclusão de Ativo */}
      {pendingDeleteId !== null && (
        <div
          role="alertdialog"
          aria-labelledby="delete-confirm-title"
          className="rounded-2xl border border-[#F87171]/60 bg-[#1E293B] p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <div id="delete-confirm-title" className="text-sm font-bold text-[#FCA5A5]">
              Confirmar exclusão definitiva do ativo selecionado?
            </div>
            <p className="text-xs text-[#CBD5E1]">
              Os lotes e movimentações associados serão removidos e a ação ficará registrada na trilha de auditoria.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void confirmDeleteAsset(pendingDeleteId)}
              className="min-h-[44px] rounded-xl bg-[#DC2626] px-4 py-2 text-xs font-bold text-white hover:bg-[#B91C1C]"
            >
              Confirmar Exclusão
            </button>
            <button
              type="button"
              onClick={() => setPendingDeleteId(null)}
              className="min-h-[44px] rounded-xl border border-[#334155] bg-[#0B1120] px-4 py-2 text-xs font-semibold text-[#CBD5E1]"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {showTesouroImport && (
        <div className="rounded-2xl border border-[#F59E0B]/50 bg-[#1E293B] p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-['Plus_Jakarta_Sans'] text-base font-semibold text-[#F8FAFC]">
                Integração de Posições do Tesouro Direto e Extrato B3
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                Importe seu extrato CSV da Área do Investidor B3 / Tesouro Direto ou vincule títulos por quantidade ao PU oficial do Tesouro Transparente.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTesouroImport(false)}
              className="min-h-[40px] rounded px-3 text-xs font-semibold text-[#CBD5E1] hover:text-white"
            >
              Fechar
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-4 space-y-3">
              <div className="text-xs font-semibold text-[#F8FAFC]">
                1. Importar Extrato CSV (Portal Tesouro Direto / B3)
              </div>
              <p className="text-xs text-[#94A3B8]">
                Exporte sua posição consolidada em .csv e selecione o arquivo abaixo.
              </p>
              <button
                type="button"
                onClick={() => tesouroCsvRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#34D399]"
              >
                <Upload className="h-4 w-4" />
                Selecionar Extrato CSV
              </button>
              <input
                ref={tesouroCsvRef}
                type="file"
                accept=".csv,.txt"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setError(null);
                  setImportSuccess(null);
                  try {
                    const csvText = await file.text();
                    const res = await authFetch("/api/portfolio/import-tesouro", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ csvText, dryRun: true }),
                    });
                    const json = await res.json();
                    if (!res.ok) throw new Error(json.error || "CSV inválido");
                    setImportPreview(json.preview ?? []);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Erro ao ler extrato CSV");
                  } finally {
                    e.target.value = "";
                  }
                }}
                className="hidden"
              />

              {importPreview.length > 0 && (
                <div className="space-y-2 border-t border-[#334155] pt-3">
                  <div className="text-xs font-semibold text-[#10B981]">
                    {importPreview.length} posição(ões) detectada(s):
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1 text-xs text-[#CBD5E1]">
                    {importPreview.map((item, idx) => (
                      <div key={idx} className="flex justify-between font-mono tabular-nums">
                        <span className="truncate pr-2">{item.name}</span>
                        <span>
                          {item.quantity} un · {maskValue(brl(item.invested_amount))}
                        </span>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await authFetch("/api/portfolio/import-tesouro", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ items: importPreview }),
                      });
                      const json = await res.json();
                      if (!res.ok) {
                        setError(json.error || "Falha ao importar");
                        return;
                      }
                      setImportPreview([]);
                      setImportSuccess(`${json.importedCount} título(s) importado(s) com lotes individuais.`);
                      await loadAll();
                    }}
                    className="min-h-[44px] rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#34D399]"
                  >
                    Confirmar Importação na Carteira
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-4 space-y-3">
              <div className="text-xs font-semibold text-[#F8FAFC]">
                2. Vincular Título Oficial (Valoração Automática pelo PU)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <select
                    value={syncOfferKey || (offers[0] ? `${offers[0].tipoTitulo}||${offers[0].dataVencimento}` : "")}
                    onChange={(e) => setSyncOfferKey(e.target.value)}
                    className="w-full rounded-lg border border-[#334155] bg-[#1E293B] px-2.5 py-2 text-xs text-[#F8FAFC]"
                  >
                    {offers.map((o) => (
                      <option
                        key={`${o.tipoTitulo}||${o.dataVencimento}`}
                        value={`${o.tipoTitulo}||${o.dataVencimento}`}
                      >
                        {o.tipoTitulo} · {fmtDate(o.dataVencimento)} (PU Venda: {brl(o.puVendaManha)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-[#94A3B8]">Quantidade de Títulos</label>
                  <input
                    type="number"
                    min={0.01}
                    step={0.01}
                    value={syncQty}
                    onChange={(e) => setSyncQty(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#334155] bg-[#1E293B] px-2.5 py-2 font-mono text-xs text-[#F8FAFC]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#94A3B8]">Valor Aplicado (R$)</label>
                  <input
                    type="number"
                    min={1}
                    step={50}
                    value={syncInvested}
                    onChange={(e) => setSyncInvested(Number(e.target.value))}
                    className="w-full rounded-lg border border-[#334155] bg-[#1E293B] px-2.5 py-2 font-mono text-xs text-[#F8FAFC]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#94A3B8]">Corretora</label>
                  <input
                    type="text"
                    value={syncInstitution}
                    onChange={(e) => setSyncInstitution(e.target.value)}
                    className="w-full rounded-lg border border-[#334155] bg-[#1E293B] px-2.5 py-2 text-xs text-[#F8FAFC]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#94A3B8]">Data Aplicação</label>
                  <input
                    type="date"
                    value={syncAppDate}
                    onChange={(e) => setSyncAppDate(e.target.value)}
                    className="w-full rounded-lg border border-[#334155] bg-[#1E293B] px-2.5 py-2 font-mono text-xs text-[#F8FAFC]"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const chosenKey =
                    syncOfferKey || (offers[0] ? `${offers[0].tipoTitulo}||${offers[0].dataVencimento}` : "");
                  const [tipo, venc] = chosenKey.split("||");
                  const offer = offers.find((o) => o.tipoTitulo === tipo && o.dataVencimento === venc);
                  if (!offer) return;
                  const res = await authFetch("/api/portfolio/import-tesouro", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      items: [
                        {
                          name: `${offer.tipoTitulo} ${offer.dataVencimento.slice(0, 4)}`,
                          institution: syncInstitution,
                          invested_amount: syncInvested,
                          application_date: syncAppDate,
                          maturity_date: offer.dataVencimento,
                          contracted_rate: offer.taxaFormatada,
                          rate_value: offer.taxaCompraManha ?? 0,
                          indexer: offer.indexador,
                          quantity: syncQty,
                          notes: "Sincronizado por quantidade · Tesouro Transparente",
                        },
                      ],
                    }),
                  });
                  if (res.ok) {
                    setImportSuccess(`${offer.tipoTitulo} vinculado com PU automático.`);
                    await loadAll();
                  }
                }}
                className="min-h-[44px] rounded-xl bg-[#F59E0B] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#FBBF24]"
              >
                Vincular Posição com PU Oficial
              </button>
            </div>
          </div>

          {importSuccess && (
            <div className="rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-3 py-2 text-xs text-[#10B981]">
              {importSuccess}
            </div>
          )}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 p-3 text-xs text-[#10B981]"
        >
          {statusMessage}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 p-4 text-sm text-[#FCA5A5]"
        >
          {error}
        </div>
      )}

      {activeSubTab === "limpar_atualizar" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            {/* Painel 1: Atualizar Carteira & Cotações */}
            <div className="rounded-2xl border border-[#10B981]/40 bg-[#1E293B] p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-base font-bold text-[#F8FAFC]">
                    <RefreshCw className="h-5 w-5 text-[#10B981]" />
                    Atualizar Carteira e Cotações
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                    Força a atualização dos indicadores do Banco Central (Selic, CDI, IPCA) e dos PUs oficiais do Tesouro Transparente, recalculando lotes, IOF, IR regressivo e custódia B3.
                  </p>
                </div>
                {lastRefreshAt && (
                  <span className="rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 py-1 font-mono text-xs tabular-nums text-[#10B981]">
                    Atualizado às {lastRefreshAt}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-3">
                  <div className="text-xs text-[#94A3B8]">CDI Ref.</div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#F8FAFC]">
                    {pct(summary?.cdiReferencePct)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-3">
                  <div className="text-xs text-[#94A3B8]">Selic Ref.</div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#F8FAFC]">
                    {pct(summary?.selicReferencePct)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-3">
                  <div className="text-xs text-[#94A3B8]">IPCA 12m</div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#F8FAFC]">
                    {pct(summary?.ipcaReferencePct)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-3">
                  <div className="text-xs text-[#94A3B8]">Líq. Atual</div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#10B981]">
                    {maskValue(brl(summary?.totalEstimatedNet ?? 0))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleRefreshPortfolio()}
                  disabled={refreshingPortfolio}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] transition-colors hover:bg-[#34D399] disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${refreshingPortfolio ? "animate-spin" : ""}`} />
                  {refreshingPortfolio ? "Atualizando Cotações..." : "Atualizar Cotações e Recalcular Agora"}
                </button>

                <button
                  type="button"
                  onClick={() => setShowTesouroImport(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#F59E0B]/60 bg-[#0B1120] px-3.5 py-2 text-xs font-semibold text-[#F59E0B] hover:bg-[#0B1120]/80"
                >
                  <Landmark className="h-4 w-4" />
                  Atualizar via CSV B3 / Tesouro
                </button>

                <button
                  type="button"
                  onClick={() => void handleBackup()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#334155] bg-[#0B1120] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#10B981]"
                >
                  <Download className="h-4 w-4 text-[#10B981]" />
                  Exportar Backup JSON
                </button>

                <button
                  type="button"
                  onClick={() => restoreInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#334155] bg-[#0B1120] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]"
                >
                  <Upload className="h-4 w-4 text-[#F59E0B]" />
                  Restaurar Arquivo JSON
                </button>
              </div>

              {/* Atalhos rápidos para atualizar posições existentes */}
              <div className="border-t border-[#334155] pt-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[#94A3B8]">
                    Atualização Rápida de Posições ({summary?.assets.length ?? 0})
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setActiveSubTab("visao_geral");
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#0B1120] px-2.5 py-1 text-xs font-semibold text-[#10B981] hover:bg-[#0B1120]/70"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Novo Ativo
                  </button>
                </div>

                {(!summary || summary.assets.length === 0) && (
                  <p className="rounded-xl border border-[#334155] bg-[#0B1120] p-3 text-xs text-[#94A3B8]">
                    Sua carteira está vazia no momento. Cadastre um novo ativo ou restaure um snapshot ao lado.
                  </p>
                )}

                {summary && summary.assets.length > 0 && (
                  <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                    {summary.assets.map((asset) => (
                      <div
                        key={asset.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#334155] bg-[#0B1120] px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[#F8FAFC]">
                            {asset.name}
                          </div>
                          <div className="text-xs text-[#94A3B8] font-mono tabular-nums">
                            {asset.category} · {maskValue(brl(asset.estimatedNetValue))} líq.
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setTxAsset(asset);
                              setTxType("APORTE");
                              setActiveSubTab("visao_geral");
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#334155] bg-[#1E293B] px-2.5 py-1 text-xs font-semibold text-[#10B981] hover:border-[#10B981]"
                          >
                            <ArrowUpCircle className="h-3.5 w-3.5" />
                            Aporte
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              handleEdit(asset);
                              setActiveSubTab("visao_geral");
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#334155] bg-[#1E293B] px-2.5 py-1 text-xs font-semibold text-[#60A5FA] hover:border-[#60A5FA]"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Editar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Painel 2: Limpar Carteira com Proteção por Snapshot */}
            <div className="rounded-2xl border border-[#F87171]/40 bg-[#1E293B] p-5 space-y-4">
              <div>
                <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-base font-bold text-[#F8FAFC]">
                  <Trash2 className="h-5 w-5 text-[#F87171]" />
                  Limpar Carteira com Segurança
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                  Remova ativos selecionados, limpe uma categoria específica ou zere toda a carteira. Um snapshot automático com hash SHA-256 é salvo antes de qualquer exclusão.
                </p>
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs text-[#FDE68A]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
                <span>
                  Proteção ativa: qualquer limpeza cria um registro <strong className="font-mono">AUTO_PRE_CLEAR</strong> que pode ser restaurado logo abaixo em caso de arrependimento.
                </span>
              </div>

              {/* Confirmação inline da limpeza */}
              {pendingClearAction && (
                <div
                  role="alertdialog"
                  aria-labelledby="clear-confirm-title"
                  className="rounded-xl border border-[#F87171] bg-[#0B1120] p-4 space-y-3"
                >
                  <div id="clear-confirm-title" className="text-sm font-bold text-[#FCA5A5]">
                    Confirmar limpeza: {pendingClearAction.label}
                  </div>
                  <p className="text-xs text-[#CBD5E1]">
                    Serão removidos <strong className="font-mono text-[#F8FAFC]">{pendingClearAction.count} ativo(s)</strong>, juntamente com seus lotes e histórico de movimentações vinculados, após gravação automática do snapshot de segurança.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={clearingBusy}
                      onClick={() => void confirmClearPortfolio()}
                      className="min-h-[44px] rounded-xl bg-[#DC2626] px-4 py-2 text-xs font-bold text-white hover:bg-[#B91C1C] disabled:opacity-60"
                    >
                      {clearingBusy ? "Limpando..." : "Confirmar Limpeza Definitiva"}
                    </button>
                    <button
                      type="button"
                      disabled={clearingBusy}
                      onClick={() => setPendingClearAction(null)}
                      className="min-h-[44px] rounded-xl border border-[#334155] bg-[#1E293B] px-4 py-2 text-xs font-semibold text-[#CBD5E1]"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {/* Modo 1: Limpar ativos selecionados */}
              <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F8FAFC]">
                    1. Limpar Ativos Selecionados
                  </span>
                  {summary && summary.assets.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedClearIds((prev) =>
                          prev.length === summary.assets.length
                            ? []
                            : summary.assets.map((a) => a.id)
                        )
                      }
                      className="text-xs font-semibold text-[#60A5FA] hover:underline"
                    >
                      {selectedClearIds.length === summary.assets.length
                        ? "Desmarcar todos"
                        : "Selecionar todos"}
                    </button>
                  )}
                </div>

                {summary && summary.assets.length > 0 ? (
                  <>
                    <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                      {summary.assets.map((asset) => {
                        const checked = selectedClearIds.includes(asset.id);
                        return (
                          <button
                            key={asset.id}
                            type="button"
                            onClick={() =>
                              setSelectedClearIds((prev) =>
                                checked ? prev.filter((id) => id !== asset.id) : [...prev, asset.id]
                              )
                            }
                            aria-pressed={checked}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                              checked
                                ? "border-[#F87171]/60 bg-[#F87171]/10 text-[#F8FAFC]"
                                : "border-[#334155] bg-[#1E293B] text-[#CBD5E1] hover:border-[#475569]"
                            }`}
                          >
                            <span className="flex items-center gap-2 truncate">
                              {checked ? (
                                <CheckSquare className="h-4 w-4 shrink-0 text-[#F87171]" />
                              ) : (
                                <Square className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                              )}
                              <span className="truncate font-medium">{asset.name}</span>
                            </span>
                            <span className="shrink-0 font-mono tabular-nums text-[#94A3B8]">
                              {maskValue(brl(asset.invested_amount))}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      disabled={selectedClearIds.length === 0 || clearingBusy}
                      onClick={() =>
                        setPendingClearAction({
                          scope: "selected",
                          label: `${selectedClearIds.length} ativo(s) selecionado(s)`,
                          count: selectedClearIds.length,
                          assetIds: selectedClearIds,
                        })
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#F87171]/60 bg-[#F87171]/15 px-4 py-2 text-xs font-bold text-[#FCA5A5] hover:bg-[#F87171]/25 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" />
                      Limpar Selecionados ({selectedClearIds.length})
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-[#94A3B8]">Nenhum ativo cadastrado para seleção.</p>
                )}
              </div>

              {/* Modo 2: Limpar por categoria */}
              <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-4 space-y-3">
                <div className="text-xs font-semibold text-[#F8FAFC]">
                  2. Limpar por Categoria
                </div>
                {summary && summary.distribution.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Selecionar categoria para limpar"
                      value={clearCategory || summary.distribution[0]?.category || ""}
                      onChange={(e) => setClearCategory(e.target.value)}
                      className="min-h-[44px] flex-1 rounded-xl border border-[#334155] bg-[#1E293B] px-3 py-2 text-xs text-[#F8FAFC]"
                    >
                      {summary.distribution.map((d) => {
                        const catCount = summary.assets.filter((a) => a.category === d.category).length;
                        return (
                          <option key={d.category} value={d.category}>
                            {d.category} ({catCount} ativo{catCount === 1 ? "" : "s"})
                          </option>
                        );
                      })}
                    </select>
                    <button
                      type="button"
                      disabled={clearingBusy}
                      onClick={() => {
                        const targetCat = clearCategory || summary.distribution[0]?.category || "";
                        if (!targetCat) return;
                        const catCount = summary.assets.filter((a) => a.category === targetCat).length;
                        setPendingClearAction({
                          scope: "category",
                          label: `Categoria "${targetCat}"`,
                          count: catCount,
                          category: targetCat,
                        });
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#F59E0B]/60 bg-[#F59E0B]/15 px-4 py-2 text-xs font-bold text-[#FDE68A] hover:bg-[#F59E0B]/25 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                      Limpar Categoria
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[#94A3B8]">Nenhuma categoria ativa na carteira.</p>
                )}
              </div>

              {/* Modo 3: Zerar toda a carteira */}
              <div className="rounded-xl border border-[#F87171]/50 bg-[#0B1120] p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[#FCA5A5]">
                    3. Zerar Toda a Carteira
                  </div>
                  <div className="mt-0.5 text-xs text-[#94A3B8]">
                    Remove todos os {summary?.assets.length ?? 0} ativos e {lotValuation?.lots.length ?? 0} lotes ativos.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!summary || summary.assets.length === 0 || clearingBusy}
                  onClick={() =>
                    setPendingClearAction({
                      scope: "all",
                      label: "Toda a Carteira",
                      count: summary?.assets.length ?? 0,
                    })
                  }
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#DC2626] px-4 py-2 text-xs font-bold text-white hover:bg-[#B91C1C] disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                  Limpar Toda a Carteira
                </button>
              </div>
            </div>
          </div>

          {/* Snapshots de Recuperação Rápida */}
          <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F8FAFC]">
                <History className="h-4 w-4 text-[#F59E0B]" />
                Snapshots Automáticos e Recuperação Rápida
              </h2>
              <span className="text-xs text-[#94A3B8]">
                Últimos backups gravados automaticamente antes de limpezas ou restaurações
              </span>
            </div>

            {backupHistory.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">
                Nenhum snapshot registrado ainda.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {backupHistory.slice(0, 8).map((bk) => (
                  <div
                    key={bk.id}
                    className="rounded-xl border border-[#334155] bg-[#0B1120] p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-bold text-[#60A5FA]">
                          {bk.action_type} · {bk.assets_count} ativo(s)
                        </span>
                        <div className="font-mono text-xs tabular-nums text-[#94A3B8]">
                          {bk.created_at}
                        </div>
                      </div>
                      {pendingSnapshotRestoreId === bk.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={clearingBusy}
                            onClick={() => void confirmRestoreSnapshot(bk.id)}
                            className="min-h-[36px] rounded-lg bg-[#F59E0B] px-3 py-1 text-xs font-bold text-[#0B1120]"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            disabled={clearingBusy}
                            onClick={() => setPendingSnapshotRestoreId(null)}
                            className="min-h-[36px] rounded-lg border border-[#334155] bg-[#1E293B] px-2.5 py-1 text-xs text-[#CBD5E1]"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={bk.assets_count === 0 || clearingBusy}
                          onClick={() => setPendingSnapshotRestoreId(bk.id)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#334155] bg-[#1E293B] px-3 py-1.5 text-xs font-semibold text-[#F59E0B] hover:border-[#F59E0B] disabled:opacity-40"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Restaurar
                        </button>
                      )}
                    </div>
                    <div className="truncate font-mono text-xs text-[#94A3B8]">
                      SHA-256: {bk.checksum_sha256}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeSubTab === "rebalanceamento" && (
        <div className="space-y-6">
          {/* Header e Descrição da Calculadora */}
          <div className="rounded-2xl border border-[#38BDF8]/40 bg-[#1E293B] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-base font-bold text-[#F8FAFC]">
                  <Scale className="h-5 w-5 text-[#38BDF8]" />
                  Calculadora de Rebalanceamento Inteligente & Novo Aporte
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                  Defina suas metas percentuais por classe de ativo (Pós-fixado/Selic, Inflação/IPCA+, Prefixado e Renda Variável) e informe o valor que planeja investir. O motor compara a sua posição real com a meta e calcula a divisão ideal do novo aporte para eliminar distorções sem precisar vender nenhum ativo.
                </p>
              </div>

              {/* Status da Soma das Metas */}
              <div className="flex items-center gap-2">
                {rebalanceData.totalTargetPct === 100 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#10B981]/50 bg-[#10B981]/15 px-3 py-1.5 font-mono text-xs font-bold text-[#10B981]">
                    <Check className="h-3.5 w-3.5" />
                    Metas em 100%
                  </span>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/15 px-3 py-1.5 font-mono text-xs font-bold text-[#FDE68A]">
                      Soma das metas: {rebalanceData.totalTargetPct}%
                    </span>
                    <button
                      type="button"
                      onClick={normalizeTargets}
                      className="rounded-xl border border-[#38BDF8]/50 bg-[#38BDF8]/15 px-3 py-1.5 text-xs font-bold text-[#38BDF8] hover:bg-[#38BDF8]/25"
                    >
                      Ajustar para 100%
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Painel de Controles: Valor do Aporte e Perfis Rápidos */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 border-t border-[#334155] pt-4">
              {/* Input de Valor de Aporte */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#F8FAFC]">
                  Valor do Novo Aporte (R$)
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-2.5 font-mono text-xs font-bold text-[#94A3B8]">
                    R$
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={novoAporte}
                    onChange={(e) => setNovoAporte(Math.max(0, Number(e.target.value)))}
                    className="w-full rounded-xl border border-[#334155] bg-[#0B1120] pl-10 pr-3 py-2.5 font-mono text-base font-bold tabular-nums text-[#10B981] focus:border-[#10B981] focus:outline-none"
                    placeholder="1000,00"
                  />
                </div>
                {/* Chips rápidos de valor */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-xs text-[#94A3B8]">Atalhos:</span>
                  {[250, 500, 1000, 2500, 5000].map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setNovoAporte((prev) => (prev || 0) + val)}
                      className="rounded-lg border border-[#334155] bg-[#0B1120] px-2.5 py-1 font-mono text-xs font-semibold text-[#CBD5E1] hover:border-[#10B981] hover:text-[#10B981]"
                    >
                      +R$ {val >= 1000 ? `${val / 1000}k` : val}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setNovoAporte(1000)}
                    className="rounded-lg border border-[#334155]/60 bg-[#0B1120] px-2 py-1 text-xs text-[#94A3B8] hover:text-white"
                  >
                    Resetar R$ 1.000
                  </button>
                </div>
              </div>

              {/* Perfis Pré-definidos */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#F8FAFC]">
                  Perfis de Alocação Pré-definidos
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => applyPreset("conservador")}
                    className="rounded-xl border border-[#334155] bg-[#0B1120] p-2 text-left hover:border-[#10B981]"
                  >
                    <div className="text-xs font-bold text-[#10B981]">Conservador</div>
                    <div className="text-xs text-[#94A3B8]">50% Pós · 30% IPCA · 5% Var</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset("moderado")}
                    className="rounded-xl border border-[#334155] bg-[#0B1120] p-2 text-left hover:border-[#38BDF8]"
                  >
                    <div className="text-xs font-bold text-[#38BDF8]">Moderado</div>
                    <div className="text-xs text-[#94A3B8]">35% Pós · 35% IPCA · 15% Var</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset("arrojado")}
                    className="rounded-xl border border-[#334155] bg-[#0B1120] p-2 text-left hover:border-[#F59E0B]"
                  >
                    <div className="text-xs font-bold text-[#F59E0B]">Arrojado</div>
                    <div className="text-xs text-[#94A3B8]">20% Pós · 35% IPCA · 30% Var</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset("renda_fixa")}
                    className="rounded-xl border border-[#334155] bg-[#0B1120] p-2 text-left hover:border-[#10B981]"
                  >
                    <div className="text-xs font-bold text-[#F8FAFC]">100% Renda Fixa</div>
                    <div className="text-xs text-[#94A3B8]">40% Pós · 40% IPCA · 20% Pré</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => applyPreset("equilibrado")}
                    className="rounded-xl border border-[#334155] bg-[#0B1120] p-2 text-left hover:border-[#8B5CF6]"
                  >
                    <div className="text-xs font-bold text-[#8B5CF6]">Equilibrado</div>
                    <div className="text-xs text-[#94A3B8]">25% em cada classe</div>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Cards de Resumo Consolidado */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
              <div className="text-xs text-[#94A3B8]">Patrimônio Atual na Carteira</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#F8FAFC]">
                {maskValue(brl(rebalanceData.currentTotal))}
              </div>
              <div className="mt-1 text-xs text-[#94A3B8]">
                {summary?.assets.length ?? 0} ativos cadastrados
              </div>
            </div>

            <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
              <div className="text-xs text-[#94A3B8]">Novo Aporte a Distribuir</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#10B981]">
                {maskValue(brl(rebalanceData.aporte))}
              </div>
              <div className="mt-1 text-xs text-[#94A3B8]">
                100% alocado sem vendas necessárias
              </div>
            </div>

            <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
              <div className="text-xs text-[#94A3B8]">Patrimônio Projetado Pós-Aporte</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#38BDF8]">
                {maskValue(brl(rebalanceData.targetTotal))}
              </div>
              <div className="mt-1 text-xs text-[#94A3B8]">
                Saldo final após aplicação dos recursos
              </div>
            </div>

            <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
              <div className="text-xs text-[#94A3B8]">Déficit Total a Corrigir</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#F59E0B]">
                {maskValue(brl(rebalanceData.totalDeficit))}
              </div>
              <div className="mt-1 text-xs text-[#94A3B8]">
                {rebalanceData.rows.filter((r) => r.isUnderweight).length} classe(s) abaixo da meta
              </div>
            </div>
          </div>

          {/* Cards Detalhados por Classe com Sliders de Meta e Sugestão de Aporte */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F8FAFC]">
                Distribuição Sugerida do Aporte por Classe
              </h3>
              <button
                type="button"
                onClick={() => {
                  downloadCsv(
                    "rebalanceamento_savio_cdi.csv",
                    [
                      "Classe",
                      "Saldo Atual (R$)",
                      "% Atual",
                      "% Meta",
                      "Aporte Sugerido (R$)",
                      "% do Aporte",
                      "Saldo Projetado (R$)",
                      "% Projetado",
                    ],
                    rebalanceData.rows.map((r) => [
                      r.bucket.name,
                      r.current,
                      Number(r.currentPct.toFixed(2)),
                      Number(r.targetPct.toFixed(2)),
                      Number(r.suggested.toFixed(2)),
                      Number(r.suggestedShare.toFixed(2)),
                      Number(r.projected.toFixed(2)),
                      Number(r.projectedPct.toFixed(2)),
                    ])
                  );
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#334155] bg-[#1E293B] px-3.5 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#10B981]"
              >
                <Download className="h-4 w-4 text-[#10B981]" />
                Exportar Plano (CSV)
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {rebalanceData.rows.map((row) => {
                const b = row.bucket;
                return (
                  <div
                    key={b.id}
                    className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5 space-y-4 transition-colors hover:border-[#334155]/90"
                  >
                    {/* Topo do Card: Título, Ícone e Badge de Status */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className="h-3 w-3 rounded-full shrink-0"
                            style={{ backgroundColor: b.color }}
                          />
                          <h4 className="font-['Plus_Jakarta_Sans'] text-sm font-bold text-[#F8FAFC]">
                            {b.name}
                          </h4>
                        </div>
                        <p className="mt-1 text-xs text-[#94A3B8]">{b.description}</p>
                      </div>

                      {row.suggested > 0 ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#10B981]/50 bg-[#10B981]/15 px-2.5 py-1 text-xs font-bold text-[#10B981]">
                          <ArrowUpRight className="h-3.5 w-3.5" />
                          Aporte: +{maskValue(brl(row.suggested))}
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-2.5 py-1 text-xs font-semibold text-[#38BDF8]">
                          No Alvo
                        </span>
                      )}
                    </div>

                    {/* Ajuste de Meta: Slider e Input Numérico */}
                    <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#94A3B8] font-semibold">Meta de Alocação Alvo</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={targetPcts[b.id] ?? b.defaultPct}
                            onChange={(e) => {
                              const v = Math.max(0, Math.min(100, Number(e.target.value)));
                              setTargetPcts((prev) => ({ ...prev, [b.id]: v }));
                            }}
                            className="w-14 rounded-lg border border-[#334155] bg-[#1E293B] px-1.5 py-0.5 text-center font-mono text-xs font-bold text-[#F8FAFC]"
                          />
                          <span className="font-mono text-xs font-bold text-[#F8FAFC]">%</span>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={targetPcts[b.id] ?? b.defaultPct}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setTargetPcts((prev) => ({ ...prev, [b.id]: v }));
                        }}
                        className="w-full accent-[#10B981] cursor-pointer"
                        aria-label={`Meta percentual para ${b.name}`}
                      />
                    </div>

                    {/* Comparação dos Valores: Atual x Sugestão x Projetado */}
                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                      <div className="rounded-xl border border-[#334155]/60 bg-[#0B1120] p-2.5">
                        <div className="text-xs text-[#94A3B8]">Posição Atual</div>
                        <div className="mt-1 font-mono font-bold tabular-nums text-[#F8FAFC]">
                          {maskValue(brl(row.current))}
                        </div>
                        <div className="font-mono text-xs text-[#94A3B8] tabular-nums">
                          {row.currentPct.toFixed(1)}%
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#10B981]/50 bg-[#10B981]/10 p-2.5">
                        <div className="text-xs text-[#10B981] font-semibold">Aporte Recomendado</div>
                        <div className="mt-1 font-mono font-bold tabular-nums text-[#10B981]">
                          +{maskValue(brl(row.suggested))}
                        </div>
                        <div className="font-mono text-xs text-[#10B981] tabular-nums">
                          {row.suggestedShare.toFixed(1)}% do aporte
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#334155]/60 bg-[#0B1120] p-2.5">
                        <div className="text-xs text-[#94A3B8]">Pós-Aporte</div>
                        <div className="mt-1 font-mono font-bold tabular-nums text-[#38BDF8]">
                          {maskValue(brl(row.projected))}
                        </div>
                        <div className="font-mono text-xs text-[#38BDF8] tabular-nums">
                          {row.projectedPct.toFixed(1)}%
                        </div>
                      </div>
                    </div>

                    {/* Barra Visual de Comparação: Atual -> Projetado -> Meta */}
                    <div className="space-y-1.5 text-xs">
                      <div className="flex justify-between text-xs text-[#94A3B8]">
                        <span>Convergência para a Meta</span>
                        <span className="font-mono tabular-nums">
                          {row.currentPct.toFixed(1)}% → {row.projectedPct.toFixed(1)}% (Meta: {row.targetPct}%)
                        </span>
                      </div>
                      <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-[#0B1120]">
                        {/* Barra Atual */}
                        <div
                          className="absolute left-0 top-0 h-full rounded-full opacity-60"
                          style={{
                            width: `${Math.min(100, row.currentPct)}%`,
                            backgroundColor: b.color,
                          }}
                        />
                        {/* Barra Projetada */}
                        <div
                          className="absolute left-0 top-0 h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.min(100, row.projectedPct)}%`,
                            backgroundColor: b.color,
                          }}
                        />
                        {/* Linha da Meta */}
                        <div
                          className="absolute top-0 bottom-0 w-0.5 bg-white z-10"
                          style={{ left: `${Math.min(100, row.targetPct)}%` }}
                          title={`Meta: ${row.targetPct}%`}
                        />
                      </div>
                    </div>

                    {/* Botão de Ação Rápida: Pré-preencher Aporte */}
                    {row.suggested > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setName(
                            b.id === "selic"
                              ? "Tesouro Selic 2029"
                              : b.id === "ipca"
                                ? "Tesouro IPCA+ 2035"
                                : b.id === "pre"
                                  ? "Tesouro Prefixado 2028"
                                  : "FII / Renda Variável"
                          );
                          setCategory(
                            b.id === "variavel"
                              ? "Ações / ETFs / FIIs"
                              : "Tesouro Direto"
                          );
                          setIndexer(
                            b.id === "selic"
                              ? "SELIC"
                              : b.id === "ipca"
                                ? "IPCA"
                                : b.id === "pre"
                                  ? "PREFIXADO"
                                  : "CDI"
                          );
                          setInvestedAmount(Math.round(row.suggested * 100) / 100);
                          setActiveSubTab("visao_geral");
                        }}
                        className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#10B981]/50 bg-[#10B981]/15 px-3 py-2 text-xs font-bold text-[#10B981] hover:bg-[#10B981] hover:text-[#0B1120] transition-colors"
                      >
                        <Plus className="h-4 w-4" />
                        Lançar Aporte de {brl(row.suggested)} nesta Classe
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {activeSubTab === "visao_geral" && (
        <div className="space-y-6">
      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
          <div className="text-xs text-[#94A3B8]">Total Aplicado</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F8FAFC]">
            {maskValue(brl(summary?.totalInvested ?? 0))}
          </div>
          <div className="mt-1 text-xs text-[#94A3B8]">
            {summary?.assets.length ?? 0} posições · {lotValuation?.lots.length ?? 0} lotes ativos
          </div>
        </div>
        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
          <div className="text-xs text-[#94A3B8]">Patrimônio Bruto / Líquido</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#10B981]">
            {maskValue(brl(summary?.totalEstimatedNet ?? 0))}
          </div>
          <div className="mt-1 inline-flex items-center gap-1 font-mono text-xs tabular-nums text-[#CBD5E1]">
            {(summary?.totalEstimatedGainReais ?? 0) >= 0 ? (
              <ArrowUpRight className="h-3.5 w-3.5 text-[#10B981]" />
            ) : (
              <ArrowDownRight className="h-3.5 w-3.5 text-[#F87171]" />
            )}
            Bruto {maskValue(brl(summary?.totalEstimatedGross ?? 0))} ({signedPct(summary?.totalEstimatedGainPct ?? 0)})
          </div>
        </div>
        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
          <div className="text-xs text-[#94A3B8]">Rentabilidade Média Ponderada</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F59E0B]">
            {pct(summary?.weightedAnnualPct ?? 0)} a.a.
          </div>
          <div className="mt-1 text-xs tabular-nums text-[#94A3B8]">
            Ref. CDI vigente: {pct(summary?.cdiReferencePct)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-4">
          <div className="text-xs text-[#94A3B8]">Impostos & Custódia Estimados</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F87171]">
            {maskValue(`-${brl(summary?.totalEstimatedTaxAndCustody ?? 0)}`)}
          </div>
          <div className="mt-1 text-xs text-[#94A3B8]">
            {transactions.length} movimentações registradas
          </div>
        </div>
      </div>

      {/* Formulário de Cadastro / Edição */}
      <form
        onSubmit={handleSaveAsset}
        className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F8FAFC]">
            {editingId ? "Editar Ativo da Carteira" : "Cadastrar Novo Ativo na Carteira"}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="min-h-[36px] text-xs font-semibold text-[#CBD5E1] hover:text-white"
            >
              Cancelar edição
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Nome do Ativo *</label>
            <input
              required
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Tesouro IPCA+ 2035"
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Categoria *</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Instituição / Corretora *</label>
            <input
              required
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="Ex.: Banco Inter, XP, BTG"
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Valor Aplicado (R$) *</label>
            <input
              required
              type="number"
              min={0.01}
              step={0.01}
              value={investedAmount}
              onChange={(e) => setInvestedAmount(Number(e.target.value))}
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Data de Aplicação *</label>
            <input
              required
              type="date"
              value={applicationDate}
              onChange={(e) => setApplicationDate(e.target.value)}
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Indexador</label>
            <select
              value={indexer}
              onChange={(e) => setIndexer(e.target.value)}
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC]"
            >
              {INDEXERS.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Descrição da Taxa *</label>
            <input
              required
              type="text"
              value={contractedRate}
              onChange={(e) => setContractedRate(e.target.value)}
              placeholder="Ex.: 105% CDI ou IPCA + 6,5%"
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">
              Taxa Numérica (% CDI ou % a.a.)
            </label>
            <input
              type="number"
              step={0.01}
              value={rateValue}
              onChange={(e) => setRateValue(Number(e.target.value))}
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Vencimento (Opcional)</label>
            <input
              type="date"
              value={maturityDate}
              onChange={(e) => setMaturityDate(e.target.value)}
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Quantidade</label>
            <input
              type="number"
              min={0}
              step={0.01}
              value={quantity}
              onChange={(e) => setQuantity(Number(e.target.value))}
              className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
            />
          </div>
          <div className="sm:col-span-2 flex items-end gap-3">
            <div className="flex-1">
              <label className="mb-1 block text-xs text-[#94A3B8]">Observações</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Liquidez, objetivos ou anotações pessoais"
                className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC]"
              />
            </div>
            <button
              type="submit"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#34D399]"
            >
              <Plus className="h-4 w-4" />
              {editingId ? "Salvar Alterações" : "Adicionar Ativo"}
            </button>
          </div>
        </div>
      </form>

      {/* Movimentação */}
      {txAsset && (
        <form
          onSubmit={handleSaveTransaction}
          className="rounded-2xl border border-[#10B981] bg-[#1E293B] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#F8FAFC]">
              Registrar Movimentação em {txAsset.name}
            </h3>
            <button type="button" onClick={() => setTxAsset(null)} className="text-xs text-[#CBD5E1]">
              Fechar
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Tipo</label>
              <select
                value={txType}
                onChange={(e) => setTxType(e.target.value as "APORTE" | "RESGATE")}
                className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC]"
              >
                <option value="APORTE">Aporte Adicional (+ novo lote)</option>
                <option value="RESGATE">Resgate (- baixa FIFO/PEPS)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Valor (R$)</label>
              <input
                required
                type="number"
                min={0.01}
                step={0.01}
                value={txAmount}
                onChange={(e) => setTxAmount(Number(e.target.value))}
                className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Data</label>
              <input
                required
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 font-mono text-xs text-[#F8FAFC]"
              />
            </div>
            <div className="flex items-end gap-2">
              <input
                type="text"
                value={txNotes}
                onChange={(e) => setTxNotes(e.target.value)}
                placeholder="Motivo (opcional)"
                className="w-full rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 text-xs text-[#F8FAFC]"
              />
              <button
                type="submit"
                className="min-h-[44px] shrink-0 rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] hover:bg-[#34D399]"
              >
                Confirmar
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Tabela de Ativos */}
      <div className="rounded-2xl border border-[#334155] bg-[#1E293B] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold text-[#94A3B8] uppercase">
                <th className="px-4 py-3">Ativo / Instituição</th>
                <th className="px-4 py-3">Classe</th>
                <th className="px-4 py-3">Taxa Contratada</th>
                <th className="px-4 py-3">Aplicação / Venc.</th>
                <th className="px-4 py-3 text-right">Aplicado</th>
                <th className="px-4 py-3 text-right">Bruto / Líq. Estimado</th>
                <th className="px-4 py-3 text-right">Retorno</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#334155]/60">
              {loading && (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-[#94A3B8]">
                    Carregando carteira...
                  </td>
                </tr>
              )}
              {!loading && summary?.assets.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[#94A3B8]">
                    Sua carteira ainda está vazia. Utilize o formulário acima para registrar seus ativos e lotes no SQLite.
                  </td>
                </tr>
              )}
              {summary?.assets.map((a) => (
                <tr key={a.id} className="hover:bg-[#0B1120]/50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-[#F8FAFC]">{a.name}</div>
                    <div className="text-xs text-[#94A3B8]">{a.institution}</div>
                  </td>
                  <td className="px-4 py-3 text-[#CBD5E1]">{a.category}</td>
                  <td className="px-4 py-3 font-mono text-[#60A5FA]">
                    {a.contracted_rate} ({a.indexer})
                  </td>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#94A3B8]">
                    {fmtDate(a.application_date)} → {a.maturity_date ? fmtDate(a.maturity_date) : "Liquidez"}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F8FAFC]">
                    {maskValue(brl(a.invested_amount))}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#F8FAFC]">
                    <div>{maskValue(brl(a.estimatedGrossValue))}</div>
                    <div className="font-sans text-xs font-normal text-[#10B981] tabular-nums">
                      Líq.: {maskValue(brl(a.estimatedNetValue))}
                    </div>
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                      a.estimatedGainPct >= 0 ? "text-[#10B981]" : "text-[#F87171]"
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      {a.estimatedGainPct >= 0 ? (
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowDownRight className="h-3.5 w-3.5" />
                      )}
                      {signedPct(a.estimatedGainPct)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setTxAsset(a);
                          setTxType("APORTE");
                        }}
                        title="Registrar Aporte"
                        aria-label={`Registrar aporte em ${a.name}`}
                        className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded text-[#10B981] hover:bg-[#10B981]/10"
                      >
                        <ArrowUpCircle className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTxAsset(a);
                          setTxType("RESGATE");
                        }}
                        title="Registrar Resgate"
                        aria-label={`Registrar resgate em ${a.name}`}
                        className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded text-[#F59E0B] hover:bg-[#F59E0B]/10"
                      >
                        <ArrowDownCircle className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEdit(a)}
                        title="Editar"
                        aria-label={`Editar ${a.name}`}
                        className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded text-[#60A5FA] hover:bg-[#3B82F6]/10"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(a.id)}
                        title="Excluir"
                        aria-label={`Excluir ${a.name}`}
                        className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded text-[#F87171] hover:bg-[#F87171]/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Tabela de Lotes Individuais (IOF / IR / B3 por Lote) */}
      {lotValuation && lotValuation.lots.length > 0 && (
        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#334155] px-5 py-3.5">
            <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F8FAFC]">
              <Layers className="h-4 w-4 text-[#F59E0B]" />
              Posição Detalhada por Lotes Individuais (IR Regressivo e IOF por Data de Aporte)
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#10B981]">
              Total Líquido Consolidado: {maskValue(brl(lotValuation.totalNetValue))}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold text-[#94A3B8] uppercase">
                  <th className="px-4 py-2.5">Lote / Ativo</th>
                  <th className="px-4 py-2.5">Aplicação</th>
                  <th className="px-4 py-2.5 text-right">Dias</th>
                  <th className="px-4 py-2.5 text-right">Principal</th>
                  <th className="px-4 py-2.5 text-right">Bruto</th>
                  <th className="px-4 py-2.5 text-right">IOF</th>
                  <th className="px-4 py-2.5 text-right">IR ({`%`})</th>
                  <th className="px-4 py-2.5 text-right">IR (R$)</th>
                  <th className="px-4 py-2.5 text-right">Líquido</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#334155]/60">
                {lotValuation.lots.map((lot) => (
                  <tr key={lot.id} className="hover:bg-[#0B1120]/50">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#F8FAFC]">{lotAssetNameMap.get(lot.id) ?? `Ativo #${lot.assetId}`}</div>
                      <div className="font-mono text-xs text-[#94A3B8]">{lot.id}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-[#CBD5E1]">
                      {fmtDate(lot.applicationDate)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#94A3B8]">
                      {lot.calendarDays}d
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F8FAFC]">
                      {maskValue(brl(lot.principal))}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#CBD5E1]">
                      {maskValue(brl(lot.currentGrossValue))}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F87171]">
                      {maskValue(brl(lot.iofAmount))}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F59E0B]">
                      {pct(lot.irRate * 100, 1)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F87171]">
                      {maskValue(brl(lot.irAmount))}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-[#10B981]">
                      {maskValue(brl(lot.netValue))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Gráficos da Carteira */}
      {summary && summary.assets.length > 0 && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <PlotlyChart
            title="Distribuição da Carteira por Classe de Investimento"
            subtitle="Alocação proporcional sobre o capital aplicado"
            data={distributionData}
            layout={{ hovermode: "closest", showlegend: true }}
            source="Carteira Local SQLite"
            csvExport={{
              filename: "distribuicao_carteira.csv",
              headers: ["Categoria", "Aplicado (R$)", "Estimado (R$)", "Participacao (%)"],
              rows: summary.distribution.map((d) => [d.category, d.invested, d.estimated, d.sharePct]),
            }}
          />

          <PlotlyChart
            title="Patrimônio Acumulado Projetado (Carteira × CDI)"
            subtitle="Projeção em 36 meses pela rentabilidade média ponderada da carteira"
            data={projectionData}
            layout={{ yaxis: { title: { text: "Patrimônio (R$)" }, gridcolor: "#334155" } }}
            source="Carteira Local SQLite + CDI Vigente BCB"
            csvExport={{
              filename: "projecao_patrimonio_carteira.csv",
              headers: ["Mes", "Carteira Estimada", "Benchmark CDI", "Capital Aplicado"],
              rows: summary.projectionSeries.map((p) => [
                p.mes,
                p.carteiraEstimada,
                p.cdiBenchmark,
                p.capitalAplicado,
              ]),
            }}
          />
        </div>
      )}

      {/* Auditoria Imutável & Histórico de Backups */}
      {(auditLogs.length > 0 || backupHistory.length > 0) && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5 space-y-3">
            <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F8FAFC]">
              <ShieldCheck className="h-4 w-4 text-[#10B981]" />
              Trilha de Auditoria Imutável (Últimos Eventos)
            </h2>
            <div className="max-h-56 overflow-y-auto space-y-2 text-xs">
              {auditLogs.slice(0, 15).map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2"
                >
                  <div>
                    <span className="font-mono font-bold text-[#F59E0B]">{log.action}</span>
                    <span className="ml-2 text-[#CBD5E1]">
                      {log.entity} {log.entity_id ? `#${log.entity_id}` : ""}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-[#94A3B8]">
                    {log.created_at}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5 space-y-3">
            <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F8FAFC]">
              <History className="h-4 w-4 text-[#F59E0B]" />
              Histórico de Backups & Snapshots Automáticos
            </h2>
            <div className="max-h-56 overflow-y-auto space-y-2 text-xs">
              {backupHistory.length === 0 && (
                <p className="text-[#94A3B8]">Nenhum backup exportado ou restaurado ainda.</p>
              )}
              {backupHistory.map((bk) => (
                <div
                  key={bk.id}
                  className="rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-2 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#60A5FA]">
                      {bk.action_type} · {bk.assets_count} ativo(s)
                    </span>
                    <span className="font-mono tabular-nums text-[#94A3B8]">{bk.created_at}</span>
                  </div>
                  <div className="truncate font-mono text-xs text-[#94A3B8]">
                    SHA-256: {bk.checksum_sha256}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
        </div>
      )}
    </div>
  );
}
