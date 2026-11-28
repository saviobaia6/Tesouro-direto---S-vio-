import { Download, FileText, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import type { AuditFinding } from "../server/auditReport.ts";
import type { MacroIndicators, TesouroTitleOffer } from "../types/finance.ts";
import { brl, downloadCsv, downloadJson, fmtDate, pct } from "../utils/formatters.ts";

interface RelatoriosViewProps {
  offers: TesouroTitleOffer[];
  macro: MacroIndicators | null;
}

export function RelatoriosView({ offers, macro }: RelatoriosViewProps) {
  const [audit, setAudit] = useState<{
    projetoOriginal: string;
    arquivosAnalisados: string[];
    resumoExecutivo: string;
    findings: AuditFinding[];
  } | null>(null);
  const [severityFilter, setSeverityFilter] = useState<string>("Todos");

  useEffect(() => {
    fetch("/api/audit")
      .then((r) => r.json())
      .then((d) => setAudit(d))
      .catch(() => {});
  }, []);

  const filteredFindings = (audit?.findings ?? []).filter(
    (f) => severityFilter === "Todos" || f.gravidade === severityFilter
  );

  const exportConsolidatedReport = () => {
    downloadJson(`relatorio_radar_investimentos_${new Date().toISOString().slice(0, 10)}.json`, {
      geradoEm: new Date().toISOString(),
      indicadoresMacroBcb: {
        selicMeta: macro?.selicMeta,
        cdiAnualizado: macro?.cdiAnualizado,
        ipca12m: macro?.ipca12m,
        ptaxVenda: macro?.ptaxVenda,
      },
      ofertasTesouroDireto: offers,
      auditoriaTecnica: audit,
    });
  };

  const severityColor = (sev: AuditFinding["gravidade"]) => {
    if (sev === "Crítico") return "text-[#EF4444]";
    if (sev === "Alto") return "text-[#F59E0B]";
    if (sev === "Médio") return "text-[#3B82F6]";
    return "text-[#94A3B8]";
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-['Plus_Jakarta_Sans'] text-2xl font-bold tracking-tight text-[#F1F5F9]">
            Relatórios e Auditoria Técnica
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Exportação consolidada de dados financeiros e diagnóstico completo da auditoria do projeto original.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 print:hidden">
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                "relatorio_tesouro_direto.csv",
                ["Titulo", "Indexador", "Vencimento", "Taxa Compra", "PU Compra", "PU Venda", "Prazo Anos"],
                offers.map((o) => [
                  o.tipoTitulo,
                  o.indexador,
                  o.dataVencimento,
                  o.taxaCompraManha,
                  o.puCompraManha,
                  o.puVendaManha,
                  o.prazoAnos,
                ])
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-3 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#2563EB]"
          >
            <Download className="h-3.5 w-3.5 text-[#3B82F6]" />
            Tesouro Direto (CSV)
          </button>

          <button
            type="button"
            onClick={exportConsolidatedReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E2E4A] bg-[#111C31] px-3 py-2 text-xs font-semibold text-[#CBD5E1] hover:border-[#2563EB]"
          >
            <FileText className="h-3.5 w-3.5 text-[#10B981]" />
            Relatório Completo (JSON)
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
          >
            <Printer className="h-3.5 w-3.5" />
            Imprimir / Salvar PDF
          </button>
        </div>
      </div>

      {/* Resumo Macroeconômico para Impressão */}
      <div className="grid grid-cols-2 gap-4 rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 md:grid-cols-4">
        <div>
          <div className="text-xs text-[#94A3B8]">Selic Meta (BCB)</div>
          <div className="mt-1 font-mono text-lg font-bold text-[#F1F5F9]">{pct(macro?.selicMeta)}</div>
        </div>
        <div>
          <div className="text-xs text-[#94A3B8]">CDI Anualizado</div>
          <div className="mt-1 font-mono text-lg font-bold text-[#3B82F6]">{pct(macro?.cdiAnualizado)}</div>
        </div>
        <div>
          <div className="text-xs text-[#94A3B8]">IPCA 12m</div>
          <div className="mt-1 font-mono text-lg font-bold text-[#F59E0B]">{pct(macro?.ipca12m)}</div>
        </div>
        <div>
          <div className="text-xs text-[#94A3B8]">Dólar PTAX · Ofertas TD</div>
          <div className="mt-1 font-mono text-lg font-bold text-[#10B981]">
            {brl(macro?.ptaxVenda)} · {offers.length} títulos
          </div>
        </div>
      </div>

      {/* Auditoria Técnica Completa */}
      {audit && (
        <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-['Plus_Jakarta_Sans'] text-base font-semibold text-[#F1F5F9]">
                Auditoria Técnica do Repositório ({audit.projetoOriginal})
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{audit.resumoExecutivo}</p>
            </div>

            <div className="flex flex-wrap gap-1.5 print:hidden">
              {["Todos", "Crítico", "Alto", "Médio", "Baixo"].map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className={`rounded-lg border px-3 py-1 text-xs font-semibold ${
                    severityFilter === sev
                      ? "border-[#2563EB] bg-[#2563EB] text-white"
                      : "border-[#1E2E4A] bg-[#0A111F] text-[#94A3B8]"
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs text-[#64748B]">
            Arquivos auditados: <span className="font-mono text-[#CBD5E1]">{audit.arquivosAnalisados.join(", ")}</span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-[#1E2E4A]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#1E2E4A] bg-[#0D1628] text-[11px] font-semibold text-[#94A3B8] uppercase">
                  <th className="px-4 py-3">ID / Gravidade</th>
                  <th className="px-4 py-3">Arquivo</th>
                  <th className="px-4 py-3">Achado e Impacto</th>
                  <th className="px-4 py-3">Solução Implementada</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2E4A]/60">
                {filteredFindings.map((f) => (
                  <tr key={f.id} className="align-top hover:bg-[#17243E]/40">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono text-[11px] text-[#94A3B8]">{f.id}</div>
                      <div className={`font-semibold ${severityColor(f.gravidade)}`}>{f.gravidade}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#CBD5E1]">{f.arquivo}</td>
                    <td className="px-4 py-3 space-y-1">
                      <div className="font-semibold text-[#F1F5F9]">{f.titulo}</div>
                      <p className="text-[#94A3B8]">{f.descricao}</p>
                      <p className="text-[11px] text-[#64748B]">Impacto: {f.impacto}</p>
                    </td>
                    <td className="px-4 py-3 text-[#CBD5E1]">{f.correcaoAplicada}</td>
                    <td className="px-4 py-3 font-semibold text-[#10B981] whitespace-nowrap">{f.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Resumo Tabular Tesouro Direto */}
      <div className="rounded-xl border border-[#1E2E4A] bg-[#111C31] p-5 space-y-3">
        <h3 className="font-['Plus_Jakarta_Sans'] text-sm font-semibold text-[#F1F5F9]">
          Anexo — Tabela Resumo de Títulos Públicos Vigentes ({offers.length})
        </h3>
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#1E2E4A] text-[11px] font-semibold text-[#94A3B8] uppercase">
                <th className="py-2 pr-4">Título</th>
                <th className="py-2 pr-4">Vencimento</th>
                <th className="py-2 pr-4 text-right">Taxa</th>
                <th className="py-2 text-right">PU Compra</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2E4A]/50">
              {offers.slice(0, 30).map((o) => (
                <tr key={`${o.tipoTitulo}-${o.dataVencimento}`}>
                  <td className="py-2 pr-4 text-[#F1F5F9]">{o.tipoTitulo}</td>
                  <td className="py-2 pr-4 font-mono text-[#CBD5E1]">{fmtDate(o.dataVencimento)}</td>
                  <td className="py-2 pr-4 text-right font-mono text-[#10B981]">{o.taxaFormatada}</td>
                  <td className="py-2 text-right font-mono text-[#F1F5F9]">{brl(o.puCompraManha)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
