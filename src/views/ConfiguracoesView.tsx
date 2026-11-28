import { RefreshCw, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { RealtimeVerifyPanel } from "../components/RealtimeVerifyPanel.tsx";
import { fmtDateTime } from "../utils/formatters.ts";

interface DiagnosticsResponse {
  caches: Array<{
    cache_key: string;
    source_name: string;
    source_url: string;
    fetched_at: string;
    last_data_date: string | null;
    row_count: number;
    status: string;
    error_message: string | null;
  }>;
  logs: Array<{
    timestamp: string;
    level: string;
    module: string;
    message: string;
  }>;
  cacheFiles: Array<{
    name: string;
    isDir: boolean;
    sizeBytes: number;
    modifiedAt: string;
  }>;
}

interface ConfiguracoesViewProps {
  onRefreshAll: () => Promise<void>;
}

export function ConfiguracoesView({ onRefreshAll }: ConfiguracoesViewProps) {
  const [defaultSelic, setDefaultSelic] = useState("11.25");
  const [defaultCdi, setDefaultCdi] = useState("11.15");
  const [defaultIpca, setDefaultIpca] = useState("4.50");
  const [investorProfile, setInvestorProfile] = useState("Moderado");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = async () => {
    const [setRes, diagRes] = await Promise.all([
      fetch("/api/settings"),
      fetch("/api/diagnostics"),
    ]);
    const setJson = await setRes.json();
    const diagJson = await diagRes.json();
    if (setJson.settings) {
      if (setJson.settings.default_selic) setDefaultSelic(setJson.settings.default_selic);
      if (setJson.settings.default_cdi) setDefaultCdi(setJson.settings.default_cdi);
      if (setJson.settings.default_ipca) setDefaultIpca(setJson.settings.default_ipca);
      if (setJson.settings.investor_profile) setInvestorProfile(setJson.settings.investor_profile);
    }
    setDiagnostics(diagJson);
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice(null);
    const res = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        default_selic: defaultSelic,
        default_cdi: defaultCdi,
        default_ipca: defaultIpca,
        investor_profile: investorProfile,
      }),
    });
    if (res.ok) {
      setSavedNotice("Preferências gravadas no banco SQLite com sucesso.");
    }
  };

  const handleForceRefresh = async () => {
    setRefreshing(true);
    try {
      await fetch("/api/diagnostics/refresh-all", { method: "POST" });
      await onRefreshAll();
      await loadData();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Configurações e Fontes Oficiais
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Gerencie premissas padrão de projeção, cache local de dados governamentais e registros operacionais.
          </p>
        </div>

        <button
          type="button"
          onClick={handleForceRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
          {refreshing ? "Atualizando Fontes..." : "Forçar Atualização Tesouro & BCB"}
        </button>
      </div>

      <RealtimeVerifyPanel autoLoad />

      {/* Preferências SQLite */}
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-4"
      >
        <h2 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F1F5F9]">
          Premissas Padrão (Fallback Offline)
        </h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Selic Padrão (% a.a.)</label>
            <input
              type="number"
              step={0.05}
              value={defaultSelic}
              onChange={(e) => setDefaultSelic(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">CDI Padrão (% a.a.)</label>
            <input
              type="number"
              step={0.05}
              value={defaultCdi}
              onChange={(e) => setDefaultCdi(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">IPCA Padrão (% a.a.)</label>
            <input
              type="number"
              step={0.05}
              value={defaultIpca}
              onChange={(e) => setDefaultIpca(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs text-[#F1F5F9]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#94A3B8]">Perfil de Referência</label>
            <select
              value={investorProfile}
              onChange={(e) => setInvestorProfile(e.target.value)}
              className="w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
            >
              <option value="Conservador">Conservador</option>
              <option value="Moderado">Moderado</option>
              <option value="Arrojado">Arrojado</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <div className="text-xs text-[#10B981]">{savedNotice}</div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-4 py-2 text-xs font-semibold text-[#F1F5F9] hover:border-[#2563EB]"
          >
            <Save className="h-3.5 w-3.5 text-[#3B82F6]" />
            Salvar Configurações
          </button>
        </div>
      </form>

      {/* Fontes Oficiais e Cache */}
      <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] overflow-hidden">
        <div className="border-b border-[#1E2E4A] px-5 py-3.5">
          <h2 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F1F5F9]">
            Integrações Oficiais e Cache em Disco
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#1E2E4A] bg-[#0D1628] text-[11px] font-semibold text-[#94A3B8] uppercase">
                <th className="px-4 py-3">Fonte</th>
                <th className="px-4 py-3">Última Coleta</th>
                <th className="px-4 py-3">Última Data Base</th>
                <th className="px-4 py-3 text-right">Registros</th>
                <th className="px-4 py-3">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2E4A]/60">
              {diagnostics?.caches.map((c) => (
                <tr key={c.cache_key}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-[#F1F5F9]">{c.source_name}</div>
                    <div className="truncate max-w-md font-mono text-[11px] text-[#64748B]">
                      {c.source_url}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[#CBD5E1]">{fmtDateTime(c.fetched_at)}</td>
                  <td className="px-4 py-3 font-mono text-[#CBD5E1]">{c.last_data_date ?? "—"}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F1F5F9]">
                    {c.row_count.toLocaleString("pt-BR")}
                  </td>
                  <td
                    className={`px-4 py-3 font-semibold ${
                      c.status === "ok" ? "text-[#10B981]" : "text-[#EF4444]"
                    }`}
                  >
                    {c.status === "ok" ? "Ativo" : c.error_message || "Erro"}
                  </td>
                </tr>
              ))}
              {(!diagnostics || diagnostics.caches.length === 0) && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[#94A3B8]">
                    Nenhum registro de cache gravado ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Arquivos locais em data/ */}
      <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-3">
        <h3 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F1F5F9]">
          Arquivos Locais Persistidos (Pasta `data/`)
        </h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {diagnostics?.cacheFiles.map((f) => (
            <div
              key={f.name}
              className="flex items-center justify-between rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs"
            >
              <span className="truncate font-mono text-[#F1F5F9]">{f.name}</span>
              <span className="font-mono text-[11px] text-[#94A3B8]">
                {f.isDir ? "Pasta" : `${(f.sizeBytes / 1024).toFixed(1)} KB`}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
