import {
  ArrowDownCircle,
  ArrowDownRight,
  ArrowUpCircle,
  ArrowUpRight,
  Download,
  Edit3,
  History,
  Landmark,
  Layers,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
} from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useCallback, useEffect, useRef, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import type {
  AuditLogEntry,
  BackupHistoryEntry,
  PortfolioAsset,
  PortfolioLotValuation,
  PortfolioTransaction,
  TesouroTitleOffer,
} from "../types/finance.ts";
import { brl, downloadCsv, downloadJson, fmtDate, pct, signedBrl, signedPct } from "../utils/formatters.ts";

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

interface MinhaCarteiraViewProps {
  offers?: TesouroTitleOffer[];
}

export function MinhaCarteiraView({ offers = [] }: MinhaCarteiraViewProps) {
  const { authFetch } = useAuth();
  const [summary, setSummary] = useState<PortfolioSummaryResponse | null>(null);
  const [transactions, setTransactions] = useState<PortfolioTransaction[]>([]);
  const [lotValuation, setLotValuation] = useState<PortfolioLotValuation | null>(null);
  const [lotsMeta, setLotsMeta] = useState<Array<{ id: string; asset_name: string }>>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [backupHistory, setBackupHistory] = useState<BackupHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, listRes, lotsRes, auditRes] = await Promise.all([
        authFetch("/api/portfolio/summary"),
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar carteira");
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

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

  const distributionData: Data[] =
    summary && summary.distribution.length > 0
      ? [
          {
            type: "pie",
            hole: 0.55,
            labels: summary.distribution.map((d) => d.category),
            values: summary.distribution.map((d) => d.invested),
            marker: {
              colors: ["#D6A84B", "#38BDF8", "#22C55E", "#A855F7", "#F59E0B", "#EC4899", "#94A3B8"],
            },
            textinfo: "label+percent",
            textfont: { color: "#F1F5F9", size: 12 },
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
            line: { color: "#22C55E", width: 2.5 },
          },
          {
            type: "scatter",
            mode: "lines",
            name: `Benchmark CDI (${pct(summary.cdiReferencePct)})`,
            x: summary.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: summary.projectionSeries.map((p) => p.cdiBenchmark),
            line: { color: "#38BDF8", width: 2, dash: "dash" },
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
          <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-white">
            Minha Carteira de Investimentos
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Controle individual por lotes (FIFO/PEPS), tributação IOF/IR/B3 por lote, backups com checksum SHA-256 e trilha de auditoria.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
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
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-3.5 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#D6A84B]"
          >
            <Download className="h-4 w-4 text-[#7DD3FC]" />
            Exportar CSV
          </button>

          <button
            type="button"
            onClick={() => void handleBackup()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-3.5 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#22C55E]"
          >
            <Download className="h-4 w-4 text-[#4ADE80]" />
            Backup JSON
          </button>

          <button
            type="button"
            onClick={() => setShowTesouroImport((v) => !v)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#D6A84B]/60 bg-[#14243D] px-3.5 py-2 text-xs font-semibold text-[#F0D48A] hover:bg-[#1B3152]"
          >
            <Landmark className="h-4 w-4 text-[#D6A84B]" />
            Integrar Tesouro / B3 (CSV)
          </button>

          <button
            type="button"
            onClick={() => restoreInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-3.5 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#F59E0B]"
          >
            <Upload className="h-4 w-4 text-[#FBBF24]" />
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

      {/* Confirmação inline de Restauração Destrutiva */}
      {pendingRestorePayload && (
        <div
          role="alertdialog"
          aria-labelledby="restore-confirm-title"
          className="rounded-xl border border-[#F59E0B]/60 bg-[#111C31] p-4 space-y-3"
        >
          <div id="restore-confirm-title" className="text-sm font-bold text-[#FBBF24]">
            Confirmar restauração do backup "{pendingRestorePayload.filename}"
          </div>
          <p className="text-xs text-[#CBD5E1]">
            Esta ação substituirá sua posição atual pelos {pendingRestorePayload.assetsCount} ativo(s) do arquivo selecionado. Um snapshot automático da sua carteira atual será gravado antes da substituição.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void confirmRestoreBackup()}
              className="min-h-[44px] rounded-lg bg-[#D6A84B] px-4 py-2 text-xs font-bold text-[#0A111F] hover:bg-[#F0D48A]"
            >
              Confirmar Restauração
            </button>
            <button
              type="button"
              onClick={() => setPendingRestorePayload(null)}
              className="min-h-[44px] rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-4 py-2 text-xs font-semibold text-[#CBD5E1]"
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
          className="rounded-xl border border-[#F87171]/60 bg-[#111C31] p-4 flex flex-wrap items-center justify-between gap-3"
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
              className="min-h-[44px] rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-bold text-white hover:bg-[#B91C1C]"
            >
              Confirmar Exclusão
            </button>
            <button
              type="button"
              onClick={() => setPendingDeleteId(null)}
              className="min-h-[44px] rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-4 py-2 text-xs font-semibold text-[#CBD5E1]"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {showTesouroImport && (
        <div className="rounded-xl border border-[#D6A84B]/50 bg-[#111C31] p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-['Plus_Jakarta_Sans'] text-base font-semibold text-white">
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
            <div className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] p-4 space-y-3">
              <div className="text-xs font-semibold text-white">
                1. Importar Extrato CSV (Portal Tesouro Direto / B3)
              </div>
              <p className="text-xs text-[#94A3B8]">
                Exporte sua posição consolidada em .csv e selecione o arquivo abaixo.
              </p>
              <button
                type="button"
                onClick={() => tesouroCsvRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#D6A84B] px-4 py-2 text-xs font-bold text-[#0A111F] hover:bg-[#F0D48A]"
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
                <div className="space-y-2 border-t border-[#1E2E4A] pt-3">
                  <div className="text-xs font-semibold text-[#4ADE80]">
                    {importPreview.length} posição(ões) detectada(s):
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1 text-xs text-[#CBD5E1]">
                    {importPreview.map((item, idx) => (
                      <div key={idx} className="flex justify-between font-mono tabular-nums">
                        <span className="truncate pr-2">{item.name}</span>
                        <span>
                          {item.quantity} un · {brl(item.invested_amount)}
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
                    className="min-h-[44px] rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-bold text-[#0A111F] hover:bg-[#4ADE80]"
                  >
                    Confirmar Importação na Carteira
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] p-4 space-y-3">
              <div className="text-xs font-semibold text-white">
                2. Vincular Título Oficial (Valoração Automática pelo PU)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <select
                    value={syncOfferKey || (offers[0] ? `${offers[0].tipoTitulo}||${offers[0].dataVencimento}` : "")}
                    onChange={(e) => setSyncOfferKey(e.target.value)}
                    className="w-full rounded border border-[#1E2E4A] bg-[#111C31] px-2.5 py-2 text-xs text-white"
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
                    className="w-full rounded border border-[#1E2E4A] bg-[#111C31] px-2.5 py-2 font-mono text-xs text-white"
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
                    className="w-full rounded border border-[#1E2E4A] bg-[#111C31] px-2.5 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#94A3B8]">Corretora</label>
                  <input
                    type="text"
                    value={syncInstitution}
                    onChange={(e) => setSyncInstitution(e.target.value)}
                    className="w-full rounded border border-[#1E2E4A] bg-[#111C31] px-2.5 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#94A3B8]">Data Aplicação</label>
                  <input
                    type="date"
                    value={syncAppDate}
                    onChange={(e) => setSyncAppDate(e.target.value)}
                    className="w-full rounded border border-[#1E2E4A] bg-[#111C31] px-2.5 py-2 font-mono text-xs text-white"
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
                className="min-h-[44px] rounded-lg bg-[#D6A84B] px-4 py-2 text-xs font-bold text-[#0A111F] hover:bg-[#F0D48A]"
              >
                Vincular Posição com PU Oficial
              </button>
            </div>
          </div>

          {importSuccess && (
            <div className="rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 px-3 py-2 text-xs text-[#4ADE80]">
              {importSuccess}
            </div>
          )}
        </div>
      )}

      {statusMessage && (
        <div className="rounded-xl border border-[#22C55E]/40 bg-[#22C55E]/10 p-3 text-xs text-[#4ADE80]">
          {statusMessage}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 p-4 text-sm text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">Total Aplicado</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
            {brl(summary?.totalInvested ?? 0)}
          </div>
          <div className="mt-1 text-xs text-[#94A3B8]">
            {summary?.assets.length ?? 0} posições · {lotValuation?.lots.length ?? 0} lotes ativos
          </div>
        </div>
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">Patrimônio Bruto / Líquido</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#4ADE80]">
            {brl(summary?.totalEstimatedNet ?? 0)}
          </div>
          <div className="mt-1 inline-flex items-center gap-1 font-mono text-xs tabular-nums text-[#CBD5E1]">
            {(summary?.totalEstimatedGainReais ?? 0) >= 0 ? (
              <ArrowUpRight className="h-3.5 w-3.5 text-[#4ADE80]" />
            ) : (
              <ArrowDownRight className="h-3.5 w-3.5 text-[#F87171]" />
            )}
            Bruto {brl(summary?.totalEstimatedGross ?? 0)} ({signedPct(summary?.totalEstimatedGainPct ?? 0)})
          </div>
        </div>
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">Rentabilidade Média Ponderada</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F0D48A]">
            {pct(summary?.weightedAnnualPct ?? 0)} a.a.
          </div>
          <div className="mt-1 text-xs tabular-nums text-[#94A3B8]">
            Ref. CDI vigente: {pct(summary?.cdiReferencePct)}
          </div>
        </div>
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">Impostos & Custódia Estimados</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F87171]">
            -{brl(summary?.totalEstimatedTaxAndCustody ?? 0)}
          </div>
          <div className="mt-1 text-xs text-[#94A3B8]">
            {transactions.length} movimentações registradas
          </div>
        </div>
      </div>

      {/* Formulário de Cadastro / Edição */}
      <form
        onSubmit={handleSaveAsset}
        className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-white">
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Categoria *</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-white"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-white"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Data de Aplicação *</label>
            <input
              required
              type="date"
              value={applicationDate}
              onChange={(e) => setApplicationDate(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Indexador</label>
            <select
              value={indexer}
              onChange={(e) => setIndexer(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-white"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-white"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Vencimento (Opcional)</label>
            <input
              type="date"
              value={maturityDate}
              onChange={(e) => setMaturityDate(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-white"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-white"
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
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-white"
              />
            </div>
            <button
              type="submit"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg bg-[#D6A84B] px-4 py-2 text-xs font-bold text-[#0A111F] hover:bg-[#F0D48A]"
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
          className="rounded-xl border border-[#D6A84B] bg-[#111C31] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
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
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-white"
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
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Data</label>
              <input
                required
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-white"
              />
            </div>
            <div className="flex items-end gap-2">
              <input
                type="text"
                value={txNotes}
                onChange={(e) => setTxNotes(e.target.value)}
                placeholder="Motivo (opcional)"
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                className="min-h-[44px] shrink-0 rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-bold text-[#0A111F] hover:bg-[#4ADE80]"
              >
                Confirmar
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Tabela de Ativos */}
      <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#1E2E4A] bg-[#0D1628] text-xs font-semibold text-[#94A3B8] uppercase">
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
            <tbody className="divide-y divide-[#1E2E4A]/60">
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
                <tr key={a.id} className="hover:bg-[#17243E]/60">
                  <td className="px-4 py-3">
                    <div className="font-medium text-white">{a.name}</div>
                    <div className="text-xs text-[#94A3B8]">{a.institution}</div>
                  </td>
                  <td className="px-4 py-3 text-[#CBD5E1]">{a.category}</td>
                  <td className="px-4 py-3 font-mono text-[#7DD3FC]">
                    {a.contracted_rate} ({a.indexer})
                  </td>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums text-[#94A3B8]">
                    {fmtDate(a.application_date)} → {a.maturity_date ? fmtDate(a.maturity_date) : "Liquidez"}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-white">
                    {brl(a.invested_amount)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-white">
                    <div>{brl(a.estimatedGrossValue)}</div>
                    <div className="font-sans text-xs font-normal text-[#4ADE80] tabular-nums">
                      Líq.: {brl(a.estimatedNetValue)}
                    </div>
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                      a.estimatedGainPct >= 0 ? "text-[#4ADE80]" : "text-[#F87171]"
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
                        className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded text-[#4ADE80] hover:bg-[#22C55E]/10"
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
                        className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded text-[#FBBF24] hover:bg-[#F59E0B]/10"
                      >
                        <ArrowDownCircle className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEdit(a)}
                        title="Editar"
                        aria-label={`Editar ${a.name}`}
                        className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded text-[#7DD3FC] hover:bg-[#38BDF8]/10"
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
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E2E4A] px-5 py-3.5">
            <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-sm font-semibold text-white">
              <Layers className="h-4 w-4 text-[#D6A84B]" />
              Posição Detalhada por Lotes Individuais (IR Regressivo e IOF por Data de Aporte)
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#F0D48A]">
              Total Líquido Consolidado: {brl(lotValuation.totalNetValue)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1E2E4A] bg-[#0D1628] text-xs font-semibold text-[#94A3B8] uppercase">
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
              <tbody className="divide-y divide-[#1E2E4A]/60">
                {lotValuation.lots.map((lot) => (
                  <tr key={lot.id} className="hover:bg-[#17243E]/60">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-white">{lotAssetNameMap.get(lot.id) ?? `Ativo #${lot.assetId}`}</div>
                      <div className="font-mono text-xs text-[#94A3B8]">{lot.id}</div>
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-[#CBD5E1]">
                      {fmtDate(lot.applicationDate)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#94A3B8]">
                      {lot.calendarDays}d
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-white">
                      {brl(lot.principal)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#CBD5E1]">
                      {brl(lot.currentGrossValue)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F87171]">
                      {brl(lot.iofAmount)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F0D48A]">
                      {pct(lot.irRate * 100, 1)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#F87171]">
                      {brl(lot.irAmount)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-[#4ADE80]">
                      {brl(lot.netValue)}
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
            layout={{ yaxis: { title: { text: "Patrimônio (R$)" }, gridcolor: "#1E2E4A" } }}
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
          <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-3">
            <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-sm font-semibold text-white">
              <ShieldCheck className="h-4 w-4 text-[#22C55E]" />
              Trilha de Auditoria Imutável (Últimos Eventos)
            </h2>
            <div className="max-h-56 overflow-y-auto space-y-2 text-xs">
              {auditLogs.slice(0, 15).map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2"
                >
                  <div>
                    <span className="font-mono font-bold text-[#F0D48A]">{log.action}</span>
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

          <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-3">
            <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-sm font-semibold text-white">
              <History className="h-4 w-4 text-[#D6A84B]" />
              Histórico de Backups & Snapshots Automáticos
            </h2>
            <div className="max-h-56 overflow-y-auto space-y-2 text-xs">
              {backupHistory.length === 0 && (
                <p className="text-[#94A3B8]">Nenhum backup exportado ou restaurado ainda.</p>
              )}
              {backupHistory.map((bk) => (
                <div
                  key={bk.id}
                  className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#7DD3FC]">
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
  );
}
