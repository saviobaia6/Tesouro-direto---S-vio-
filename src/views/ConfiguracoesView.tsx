import { RefreshCw, Save, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { RealtimeVerifyPanel } from "../components/RealtimeVerifyPanel.tsx";
import { useAuth } from "../context/AuthContext.tsx";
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
  const { user, authFetch } = useAuth();
  const [defaultSelic, setDefaultSelic] = useState("11.25");
  const [defaultCdi, setDefaultCdi] = useState("11.15");
  const [defaultIpca, setDefaultIpca] = useState("4.50");
  const [investorProfile, setInvestorProfile] = useState("Moderado");
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsResponse | null>(null);
  const [diagRestricted, setDiagRestricted] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    const [setRes, diagRes] = await Promise.all([
      authFetch("/api/settings"),
      authFetch("/api/diagnostics"),
    ]);
    if (setRes.ok) {
      const setJson = await setRes.json();
      if (setJson.settings) {
        if (setJson.settings.default_selic) setDefaultSelic(setJson.settings.default_selic);
        if (setJson.settings.default_cdi) setDefaultCdi(setJson.settings.default_cdi);
        if (setJson.settings.default_ipca) setDefaultIpca(setJson.settings.default_ipca);
        if (setJson.settings.investor_profile) setInvestorProfile(setJson.settings.investor_profile);
      }
    }
    if (diagRes.status === 403) {
      setDiagRestricted(true);
      setDiagnostics(null);
    } else if (diagRes.ok) {
      setDiagRestricted(false);
      setDiagnostics(await diagRes.json());
    }
  }, [authFetch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice(null);
    setErrorNotice(null);
    const res = await authFetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        default_selic: defaultSelic,
        default_cdi: defaultCdi,
        default_ipca: defaultIpca,
        investor_profile: investorProfile,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setSavedNotice("Preferências gravadas no banco SQLite com sucesso.");
    } else {
      setErrorNotice(json.error || "Não foi possível salvar as configurações.");
    }
  };

  const handleForceRefresh = async () => {
    setRefreshing(true);
    setErrorNotice(null);
    try {
      const res = await authFetch("/api/diagnostics/refresh-all", { method: "POST" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setErrorNotice(json.error || "Apenas administradores podem forçar atualização em disco.");
        return;
      }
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
          <h1 className="heading-page">Configurações e Fontes Oficiais</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Gerencie premissas padrão de projeção, cache local de dados governamentais e registros operacionais.
          </p>
        </div>

        {user?.role === "admin" && (
          <button
            type="button"
            onClick={handleForceRefresh}
            disabled={refreshing}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#D6A84B] px-4 py-2 text-xs font-bold text-[#0A111F] hover:bg-[#F0D48A] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "Atualizando Fontes..." : "Forçar Atualização Tesouro & BCB"}
          </button>
        )}
      </div>

      {errorNotice && (
        <div
          role="alert"
          className="rounded-xl border border-[#F87171]/40 bg-[#DC2626]/15 p-4 text-sm text-[#FCA5A5]"
        >
          {errorNotice}
        </div>
      )}

      <RealtimeVerifyPanel autoLoad />

      {/* Preferências SQLite */}
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-4"
      >
        <h2 className="heading-section text-base">Premissas Padrão (Fallback Offline)</h2>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="cfg-selic" className="mb-1 block text-xs font-semibold text-[#94A3B8]">
              Selic Padrão (% a.a.)
            </label>
            <input
              id="cfg-selic"
              type="number"
              step={0.05}
              value={defaultSelic}
              onChange={(e) => setDefaultSelic(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs tabular-nums text-[#F1F5F9]"
            />
          </div>
          <div>
            <label htmlFor="cfg-cdi" className="mb-1 block text-xs font-semibold text-[#94A3B8]">
              CDI Padrão (% a.a.)
            </label>
            <input
              id="cfg-cdi"
              type="number"
              step={0.05}
              value={defaultCdi}
              onChange={(e) => setDefaultCdi(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs tabular-nums text-[#F1F5F9]"
            />
          </div>
          <div>
            <label htmlFor="cfg-ipca" className="mb-1 block text-xs font-semibold text-[#94A3B8]">
              IPCA Padrão (% a.a.)
            </label>
            <input
              id="cfg-ipca"
              type="number"
              step={0.05}
              value={defaultIpca}
              onChange={(e) => setDefaultIpca(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 font-mono text-xs tabular-nums text-[#F1F5F9]"
            />
          </div>
          <div>
            <label htmlFor="cfg-profile" className="mb-1 block text-xs font-semibold text-[#94A3B8]">
              Perfil de Referência
            </label>
            <select
              id="cfg-profile"
              value={investorProfile}
              onChange={(e) => setInvestorProfile(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs text-[#F1F5F9]"
            >
              <option value="Conservador">Conservador</option>
              <option value="Moderado">Moderado</option>
              <option value="Arrojado">Arrojado</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="status" className="text-xs font-medium text-[#22C55E]">
            {savedNotice}
          </div>
          <button
            type="submit"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#D6A84B]/50 bg-[#14243D] px-4 py-2 text-xs font-semibold text-[#F0D48A] hover:bg-[#1B3152]"
          >
            <Save className="h-4 w-4 text-[#D6A84B]" />
            Salvar Configurações
          </button>
        </div>
      </form>

      {diagRestricted ? (
        <div className="flex items-center gap-3 rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 text-xs text-[#CBD5E1]">
          <ShieldAlert className="h-5 w-5 shrink-0 text-[#D6A84B]" />
          <span>
            Painel de diagnósticos de servidor e arquivos locais restrito à conta administradora.
          </span>
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] overflow-hidden">
            <div className="border-b border-[#1E2E4A] px-5 py-3.5">
              <h2 className="heading-section text-base">Integrações Oficiais e Cache em Disco</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#1E2E4A] bg-[#0D1628] text-xs font-semibold text-[#94A3B8] uppercase">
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
                        <div className="truncate max-w-md font-mono text-xs text-[#94A3B8]">
                          {c.source_url}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#CBD5E1]">
                        {fmtDateTime(c.fetched_at)}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#CBD5E1]">
                        {c.last_data_date ?? "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#F1F5F9]">
                        {c.row_count.toLocaleString("pt-BR")}
                      </td>
                      <td
                        className={`px-4 py-3 font-semibold ${
                          c.status === "ok" ? "text-[#22C55E]" : "text-[#F87171]"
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

          <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-3">
            <h3 className="heading-section text-base">Arquivos Locais Persistidos (Pasta data/)</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {diagnostics?.cacheFiles.map((f) => (
                <div
                  key={f.name}
                  className="flex items-center justify-between rounded-lg border border-[#1E2E4A] bg-[#0A111F] px-3 py-2 text-xs"
                >
                  <span className="truncate font-mono text-[#F1F5F9]">{f.name}</span>
                  <span className="font-mono text-xs tabular-nums text-[#94A3B8]">
                    {f.isDir ? "Pasta" : `${(f.sizeBytes / 1024).toFixed(1)} KB`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
