import { ArrowDownCircle, ArrowUpCircle, Download, Edit3, Landmark, Plus, Trash2, Upload } from "lucide-react";
import type { Data } from "plotly.js-dist-min";
import { useEffect, useRef, useState } from "react";
import { PlotlyChart } from "../components/PlotlyChart.tsx";
import type { PortfolioAsset, PortfolioTransaction, TesouroTitleOffer } from "../types/finance.ts";
import { brl, downloadCsv, downloadJson, fmtDate, pct, signedBrl, signedPct } from "../utils/formatters.ts";

interface EnrichedAsset extends PortfolioAsset {
  daysElapsed: number;
  annualRateEstimatedPct: number;
  estimatedGrossValue: number;
  estimatedGainReais: number;
  estimatedGainPct: number;
  valuationSource?: string;
  livePuVenda?: number | null;
}

interface PortfolioSummaryResponse {
  totalInvested: number;
  totalEstimatedGross: number;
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
  const [summary, setSummary] = useState<PortfolioSummaryResponse | null>(null);
  const [transactions, setTransactions] = useState<PortfolioTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const loadAll = async () => {
    setLoading(true);
    try {
      const [sumRes, listRes] = await Promise.all([
        fetch("/api/portfolio/summary"),
        fetch("/api/portfolio/assets"),
      ]);
      const sumJson = await sumRes.json();
      const listJson = await listRes.json();
      setSummary(sumJson);
      setTransactions(listJson.transactions ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar carteira");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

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

    const res = await fetch(editingId ? `/api/portfolio/assets/${editingId}` : "/api/portfolio/assets", {
      method: editingId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Erro ao salvar ativo");
      return;
    }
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

  const handleDelete = async (id: number) => {
    const res = await fetch(`/api/portfolio/assets/${id}`, { method: "DELETE" });
    if (res.ok) await loadAll();
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txAsset) return;
    setError(null);
    const res = await fetch("/api/portfolio/transactions", {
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
    await loadAll();
  };

  const handleBackup = async () => {
    const res = await fetch("/api/portfolio/backup");
    const json = await res.json();
    downloadJson(`radar_carteira_backup_${new Date().toISOString().slice(0, 10)}.json`, json);
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await fetch("/api/portfolio/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Backup inválido");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao restaurar backup");
    } finally {
      e.target.value = "";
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
              colors: ["#3B82F6", "#10B981", "#F59E0B", "#A855F7", "#EC4899", "#06B6D4", "#64748B"],
            },
            textinfo: "label+percent",
            textfont: { color: "#F1F5F9", size: 11 },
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
            line: { color: "#3B82F6", width: 2, dash: "dash" },
          },
          {
            type: "scatter",
            mode: "lines",
            name: "Capital Aplicado",
            x: summary.projectionSeries.map((p) => `Mês ${p.mes}`),
            y: summary.projectionSeries.map((p) => p.capitalAplicado),
            line: { color: "#64748B", width: 1.5, dash: "dot" },
          },
        ]
      : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Minha Carteira de Investimentos
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Persistência local em banco SQLite com registro de aportes, resgates, evolução projetada e backup JSON/CSV.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              summary &&
              downloadCsv(
                "minha_carteira.csv",
                [
                  "Ativo",
                  "Categoria",
                  "Instituicao",
                  "Aplicacao",
                  "Vencimento",
                  "Indexador",
                  "Taxa Contratada",
                  "Capital Aplicado",
                  "Valor Estimado",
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
                  a.estimatedGainPct,
                ])
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-3 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#2563EB]"
          >
            <Download className="h-3.5 w-3.5 text-[#3B82F6]" />
            Exportar CSV
          </button>

          <button
            type="button"
            onClick={handleBackup}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-3 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#2563EB]"
          >
            <Download className="h-3.5 w-3.5 text-[#10B981]" />
            Backup JSON
          </button>

          <button
            type="button"
            onClick={() => setShowTesouroImport((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2563EB] bg-[#2563EB]/15 px-3 py-2 text-xs font-semibold text-[#F1F5F9] hover:bg-[#2563EB]"
          >
            <Landmark className="h-3.5 w-3.5 text-[#3B82F6]" />
            Integrar Tesouro / B3 (CSV)
          </button>

          <button
            type="button"
            onClick={() => restoreInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-3 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#2563EB]"
          >
            <Upload className="h-3.5 w-3.5 text-[#F59E0B]" />
            Restaurar Backup
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json"
            onChange={handleRestoreFile}
            className="hidden"
          />
        </div>
      </div>

      {showTesouroImport && (
        <div className="rounded-xl border border-[#2563EB]/60 bg-[#111C31] p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-['Plus_Jakarta_Sans'] text-base font-semibold text-[#F1F5F9]">
                Integração de Posições do Tesouro Direto e Extrato B3
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                O Portal do Tesouro Direto e a Área do Investidor B3 utilizam autenticação Gov.br/2FA e não disponibilizam OAuth público para terceiros (nem é seguro informar CPF/senhas em apps externos). Para integrar sua carteira real com segurança, importe seu extrato CSV ou vincule seus títulos por quantidade ao PU oficial atualizado automaticamente pelo Tesouro Transparente.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowTesouroImport(false)}
              className="text-xs text-[#94A3B8] hover:text-white"
            >
              Fechar
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Opção 1: Upload Extrato CSV */}
            <div className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] p-4 space-y-3">
              <div className="text-xs font-semibold text-[#F1F5F9]">
                1. Importar Extrato CSV (Portal Tesouro Direto / B3)
              </div>
              <p className="text-[11px] text-[#94A3B8]">
                Exporte sua posição consolidada em `.csv` na Área do Investidor (B3) ou Portal Tesouro Direto (colunas como Título, Vencimento, Quantidade, Valor Aplicado, Instituição) e selecione o arquivo abaixo.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => tesouroCsvRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  <Upload className="h-3.5 w-3.5" />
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
                      const res = await fetch("/api/portfolio/import-tesouro", {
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
              </div>

              {importPreview.length > 0 && (
                <div className="space-y-2 border-t border-[#1E2E4A] pt-3">
                  <div className="text-xs font-semibold text-[#10B981]">
                    {importPreview.length} posição(ões) detectada(s):
                  </div>
                  <div className="max-h-36 overflow-y-auto space-y-1 text-[11px] text-[#CBD5E1]">
                    {importPreview.map((item, idx) => (
                      <div key={idx} className="flex justify-between font-mono">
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
                      const res = await fetch("/api/portfolio/import-tesouro", {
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
                      setImportSuccess(`${json.importedCount} título(s) importado(s) para sua carteira SQLite.`);
                      await loadAll();
                    }}
                    className="rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#059669]"
                  >
                    Confirmar Importação na Carteira
                  </button>
                </div>
              )}
            </div>

            {/* Opção 2: Vincular Título Oficial com PU ao Vivo */}
            <div className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] p-4 space-y-3">
              <div className="text-xs font-semibold text-[#F1F5F9]">
                2. Vincular Título Oficial (Valoração Automática pelo PU do Tesouro)
              </div>
              <p className="text-[11px] text-[#94A3B8]">
                Informe o título e a quantidade de frações que você possui (ex.: 1,25 título); o sistema calculará o saldo atual automaticamente pelo PU Venda oficial do Tesouro Transparente.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <select
                    value={syncOfferKey || (offers[0] ? `${offers[0].tipoTitulo}||${offers[0].dataVencimento}` : "")}
                    onChange={(e) => setSyncOfferKey(e.target.value)}
                    className="w-full rounded border border-[#1E2E4A] bg-[#111C31] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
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
                  <label className="block text-[11px] text-[#94A3B8]">Quantidade de Títulos</label>
                  <input
                    type="number"
                    min={0.01}
                    step={0.01}
                    value={syncQty}
                    onChange={(e) => setSyncQty(Number(e.target.value))}
                    className="w-full rounded border border-[#1E2E4A] bg-[#111C31] px-2.5 py-1.5 font-mono text-xs text-[#F1F5F9]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#94A3B8]">Valor Aplicado (R$)</label>
                  <input
                    type="number"
                    min={1}
                    step={50}
                    value={syncInvested}
                    onChange={(e) => setSyncInvested(Number(e.target.value))}
                    className="w-full rounded border border-[#1E2E4A] bg-[#111C31] px-2.5 py-1.5 font-mono text-xs text-[#F1F5F9]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#94A3B8]">Corretora</label>
                  <input
                    type="text"
                    value={syncInstitution}
                    onChange={(e) => setSyncInstitution(e.target.value)}
                    className="w-full rounded border border-[#1E2E4A] bg-[#111C31] px-2.5 py-1.5 text-xs text-[#F1F5F9]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#94A3B8]">Data Aplicação</label>
                  <input
                    type="date"
                    value={syncAppDate}
                    onChange={(e) => setSyncAppDate(e.target.value)}
                    className="w-full rounded border border-[#1E2E4A] bg-[#111C31] px-2.5 py-1.5 font-mono text-xs text-[#F1F5F9]"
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
                  const res = await fetch("/api/portfolio/import-tesouro", {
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
                    setImportSuccess(`${offer.tipoTitulo} vinculado com cotação automática do Tesouro Transparente.`);
                    await loadAll();
                  }
                }}
                className="rounded-lg bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                Vincular Posição com PU Oficial
              </button>
            </div>
          </div>

          {importSuccess && (
            <div className="rounded-lg border border-[#10B981]/40 bg-[#10B981]/10 px-3 py-2 text-xs text-[#34D399]">
              {importSuccess}
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 text-sm text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">Total Aplicado</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#F1F5F9]">
            {brl(summary?.totalInvested ?? 0)}
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">
            {summary?.assets.length ?? 0} posições ativas
          </div>
        </div>
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">Patrimônio Atual Estimado</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#10B981]">
            {brl(summary?.totalEstimatedGross ?? 0)}
          </div>
          <div className="mt-1 font-mono text-xs text-[#10B981]">
            {signedBrl(summary?.totalEstimatedGainReais ?? 0)} ({signedPct(summary?.totalEstimatedGainPct ?? 0)})
          </div>
        </div>
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">Rentabilidade Média Ponderada</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#3B82F6]">
            {pct(summary?.weightedAnnualPct ?? 0)} a.a.
          </div>
          <div className="mt-1 text-[11px] text-[#64748B]">
            Ref. CDI vigente: {pct(summary?.cdiReferencePct)}
          </div>
        </div>
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-4">
          <div className="text-xs text-[#94A3B8]">Movimentações Registradas</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#F1F5F9]">{transactions.length}</div>
          <div className="mt-1 text-[11px] text-[#64748B]">Aportes e resgates no SQLite</div>
        </div>
      </div>

      {/* Formulário de Cadastro / Edição */}
      <form
        onSubmit={handleSaveAsset}
        className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F1F5F9]">
            {editingId ? "Editar Ativo da Carteira" : "Cadastrar Novo Ativo na Carteira"}
          </h2>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs text-[#94A3B8] hover:text-white"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Categoria *</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Data de Aplicação *</label>
            <input
              required
              type="date"
              value={applicationDate}
              onChange={(e) => setApplicationDate(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Indexador</label>
            <select
              value={indexer}
              onChange={(e) => setIndexer(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Vencimento (Opcional)</label>
            <input
              type="date"
              value={maturityDate}
              onChange={(e) => setMaturityDate(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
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
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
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
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
              />
            </div>
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              <Plus className="h-4 w-4" />
              {editingId ? "Salvar Alterações" : "Adicionar Ativo"}
            </button>
          </div>
        </div>
      </form>

      {/* Modal / Card de Movimentação */}
      {txAsset && (
        <form
          onSubmit={handleSaveTransaction}
          className="rounded-xl border border-[#2563EB] bg-[#111C31] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#F1F5F9]">
              Registrar Movimentação em {txAsset.name}
            </h3>
            <button type="button" onClick={() => setTxAsset(null)} className="text-xs text-[#94A3B8]">
              Fechar
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Tipo</label>
              <select
                value={txType}
                onChange={(e) => setTxType(e.target.value as "APORTE" | "RESGATE")}
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
              >
                <option value="APORTE">Aporte Adicional (+)</option>
                <option value="RESGATE">Resgate (-)</option>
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
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[#94A3B8]">Data</label>
              <input
                required
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
              />
            </div>
            <div className="flex items-end gap-2">
              <input
                type="text"
                value={txNotes}
                onChange={(e) => setTxNotes(e.target.value)}
                placeholder="Motivo (opcional)"
                className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
              />
              <button
                type="submit"
                className="shrink-0 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-white hover:bg-[#059669]"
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
              <tr className="border-b border-[#1E2E4A] bg-[#0D1628] text-[11px] font-semibold text-[#94A3B8] uppercase">
                <th className="px-4 py-3">Ativo / Instituição</th>
                <th className="px-4 py-3">Classe</th>
                <th className="px-4 py-3">Taxa Contratada</th>
                <th className="px-4 py-3">Aplicação / Venc.</th>
                <th className="px-4 py-3 text-right">Aplicado</th>
                <th className="px-4 py-3 text-right">Estimado Atual</th>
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
                    Sua carteira ainda está vazia. Utilize o formulário acima para registrar seus ativos locais no SQLite.
                  </td>
                </tr>
              )}
              {summary?.assets.map((a) => (
                <tr key={a.id} className="hover:bg-[#17243E]/60">
                  <td className="px-4 py-3">
                    <div className="font-medium text-[#F1F5F9]">{a.name}</div>
                    <div className="text-[11px] text-[#64748B]">{a.institution}</div>
                  </td>
                  <td className="px-4 py-3 text-[#CBD5E1]">{a.category}</td>
                  <td className="px-4 py-3 font-mono text-[#3B82F6]">
                    {a.contracted_rate} ({a.indexer})
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-[#94A3B8]">
                    {fmtDate(a.application_date)} → {a.maturity_date ? fmtDate(a.maturity_date) : "Liquidez"}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F1F5F9]">
                    {brl(a.invested_amount)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-[#F1F5F9]">
                    <div>{brl(a.estimatedGrossValue)}</div>
                    {a.valuationSource && (
                      <div className="font-sans text-[10px] font-normal text-[#64748B]">
                        {a.valuationSource}
                      </div>
                    )}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                      a.estimatedGainPct >= 0 ? "text-[#10B981]" : "text-[#EF4444]"
                    }`}
                  >
                    {signedPct(a.estimatedGainPct)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTxAsset(a);
                          setTxType("APORTE");
                        }}
                        title="Aporte / Resgate"
                        className="text-[#10B981] hover:text-[#34D399]"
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
                        className="text-[#F59E0B] hover:text-[#FBBF24]"
                      >
                        <ArrowDownCircle className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEdit(a)}
                        title="Editar"
                        className="text-[#3B82F6] hover:text-[#60A5FA]"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(a.id)}
                        title="Excluir"
                        className="text-[#EF4444] hover:text-[#F87171]"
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
    </div>
  );
}
