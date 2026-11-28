import { Globe, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import type { RealtimeVerificationReport } from "../server/services/realtimeService.ts";
import { fmtDateTime, num, pct } from "../utils/formatters.ts";

interface RealtimeVerifyPanelProps {
  autoLoad?: boolean;
}

export function RealtimeVerifyPanel({ autoLoad = false }: RealtimeVerifyPanelProps) {
  const [report, setReport] = useState<RealtimeVerificationReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runCheck = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/realtime/verify", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Falha ao verificar acesso à internet");
      setReport(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao consultar fontes na internet");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (autoLoad) {
      void runCheck();
    }
  }, [autoLoad]);

  return (
    <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-['Plus_Jakarta_Sans'] text-base font-semibold text-[#F1F5F9]">
            <Globe className="h-4 w-4 text-[#3B82F6]" />
            Acesso Direto à Internet e Verificação de Tempo Real
          </h2>
          <p className="mt-0.5 text-xs text-[#94A3B8]">
            Consulta ao vivo sem cache às APIs oficiais para verificar conectividade, latência e se cada dado é intraday ou diário.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void runCheck()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Consultando Internet..." : "Verificar Agora em Tempo Real"}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-[#EF4444]/40 bg-[#EF4444]/10 p-3 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}

      {report && (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] p-3.5 text-xs text-[#CBD5E1]">
            <div className="font-semibold text-[#F1F5F9]">{report.resumoTempoReal}</div>
            <div className="mt-1 font-mono text-[11px] text-[#64748B]">
              Verificação executada em {fmtDateTime(report.checkedAt)}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] p-4">
              <div className="text-[11px] font-semibold tracking-wider text-[#94A3B8] uppercase">
                Dólar PTAX Intraday (Banco Central Olinda)
              </div>
              <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-[#10B981]">
                {report.ptaxIntraday.venda !== null
                  ? `Compra R$ ${num(report.ptaxIntraday.compra, 4)} · Venda R$ ${num(report.ptaxIntraday.venda, 4)}`
                  : "Aguardando boletim do dia"}
              </div>
              <div className="mt-1 font-mono text-[11px] text-[#64748B]">
                Carimbo oficial BCB: {report.ptaxIntraday.dataHora ?? "—"}
              </div>
            </div>

            <div className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] p-4">
              <div className="text-[11px] font-semibold tracking-wider text-[#94A3B8] uppercase">
                Boletim Focus BCB (Expectativas de Mercado)
              </div>
              {report.focusMercado.length > 0 ? (
                <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  {report.focusMercado.slice(0, 4).map((f) => (
                    <div
                      key={`${f.indicador}-${f.anoReferencia}`}
                      className="flex items-center justify-between font-mono text-[#CBD5E1]"
                    >
                      <span>
                        {f.indicador} {f.anoReferencia}
                      </span>
                      <span className="font-semibold text-[#3B82F6]">{pct(f.mediana)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-2 text-xs text-[#64748B]">Expectativas indisponíveis no momento.</div>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#1E2E4A]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1E2E4A] bg-[#0D1628] text-[11px] font-semibold text-[#94A3B8] uppercase">
                  <th className="px-3.5 py-2.5">Fonte Oficial</th>
                  <th className="px-3.5 py-2.5">Cadência</th>
                  <th className="px-3.5 py-2.5 text-right">HTTP / Latência</th>
                  <th className="px-3.5 py-2.5">Carimbo Remoto</th>
                  <th className="px-3.5 py-2.5">Dado Lido da Internet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2E4A]/60">
                {report.fontes.map((f) => (
                  <tr key={f.id} className="align-top hover:bg-[#17243E]/50">
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-[#F1F5F9]">{f.nome}</div>
                      <div className="text-[11px] text-[#64748B]">{f.observacao}</div>
                    </td>
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          f.isIntradayRealTime ? "text-[#10B981]" : "text-[#3B82F6]"
                        }`}
                      >
                        {f.cadencia}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className={f.online ? "text-[#10B981]" : "text-[#EF4444]"}>
                        {f.online ? `HTTP ${f.httpStatus}` : "Falha"}
                      </span>{" "}
                      <span className="text-[#94A3B8]">· {f.latencyMs} ms</span>
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#CBD5E1]">
                      {f.ultimaDataOuHoraRemota ?? "—"}
                    </td>
                    <td className="px-3.5 py-2.5 font-mono text-[11px] text-[#F1F5F9]">
                      {f.resumoDadoAoVivo}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
