import { Download, FileSpreadsheet, FileText, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { BrandLogo } from "../components/BrandLogo.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import type { AuditFinding } from "../server/auditReport.ts";
import type {
  LotTaxBreakdown,
  MacroIndicators,
  PortfolioTransaction,
  TesouroTitleOffer,
} from "../types/finance.ts";
import {
  exportMarketReportExcel,
  exportMarketReportPdf,
  type PortfolioExportBundle,
} from "../utils/exportReports.ts";
import { brl, downloadCsv, downloadJson, fmtDate, fmtDateTime, pct } from "../utils/formatters.ts";

interface RelatoriosViewProps {
  offers: TesouroTitleOffer[];
  macro: MacroIndicators | null;
}

export function RelatoriosView({ offers, macro }: RelatoriosViewProps) {
  const { authenticated, authFetch } = useAuth();
  const [audit, setAudit] = useState<{
    projetoOriginal: string;
    arquivosAnalisados: string[];
    resumoExecutivo: string;
    findings: AuditFinding[];
  } | null>(null);
  const [severityFilter, setSeverityFilter] = useState<string>("Todos");
  const [portfolioBundle, setPortfolioBundle] = useState<PortfolioExportBundle | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    fetch("/api/audit")
      .then((r) => r.json())
      .then((d) => setAudit(d))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!authenticated) {
      setPortfolioBundle(null);
      return;
    }
    Promise.all([
      authFetch("/api/portfolio/summary"),
      authFetch("/api/portfolio/assets"),
      authFetch("/api/portfolio/lots"),
    ])
      .then(async ([sumRes, assetsRes, lotsRes]) => {
        if (!sumRes.ok) return;
        const sumJson = await sumRes.json();
        const assetsJson = assetsRes.ok ? await assetsRes.json() : { transactions: [] };
        const lotsJson = lotsRes.ok ? await lotsRes.json() : null;
        const lots = (lotsJson?.valuation?.lots ?? []) as LotTaxBreakdown[];
        const lotsMeta = (lotsJson?.lotsMeta ?? []) as Array<{ id: string; asset_name: string }>;
        setPortfolioBundle({
          totalInvested: sumJson.totalInvested ?? 0,
          totalEstimatedGross: sumJson.totalEstimatedGross ?? 0,
          totalEstimatedNet: sumJson.totalEstimatedNet ?? 0,
          totalEstimatedTaxAndCustody: sumJson.totalEstimatedTaxAndCustody ?? 0,
          weightedAnnualPct: sumJson.weightedAnnualPct ?? 0,
          assets: sumJson.assets ?? [],
          lots,
          lotAssetNames: new Map(lotsMeta.map((l) => [l.id, l.asset_name])),
          transactions: (assetsJson.transactions ?? []) as PortfolioTransaction[],
          macro,
        });
      })
      .catch(() => {});
  }, [authenticated, authFetch, macro]);

  const filteredFindings = (audit?.findings ?? []).filter(
    (f) => severityFilter === "Todos" || f.gravidade === severityFilter
  );

  const exportConsolidatedReport = () => {
    downloadJson(`savio_cdi_relatorio_${new Date().toISOString().slice(0, 10)}.json`, {
      plataforma: "SAVIO CDI — Plataforma Inteligente de Investimentos",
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

  const handleExportExcel = () => {
    exportMarketReportExcel({ offers, macro, portfolio: portfolioBundle });
    setExportStatus(
      "Planilha Excel (.xlsx) gerada com as abas Resumo, Lotes Ativos e Histórico."
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    setExportStatus(null);
    try {
      const outcome = await exportMarketReportPdf({ offers, macro, portfolio: portfolioBundle });
      setExportStatus(
        outcome === "shared"
          ? "PDF compartilhado via folha nativa do dispositivo."
          : "Relatório PDF (.pdf) baixado com sucesso."
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const severityColor = (sev: AuditFinding["gravidade"]) => {
    if (sev === "Crítico") return "text-[#F87171]";
    if (sev === "Alto") return "text-[#F59E0B]";
    if (sev === "Médio") return "text-[#60A5FA]";
    return "text-[#94A3B8]";
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho institucional para impressão */}
      <div className="hidden print:flex items-center justify-between border-b border-slate-300 pb-4 text-slate-900">
        <BrandLogo variant="monochrome" showSubtitle />
        <div className="text-right text-xs">
          <div className="font-bold">Relatório Institucional de Mercado e Auditoria</div>
          <div className="font-mono tabular-nums">Gerado em {fmtDateTime(new Date().toISOString())}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="heading-page">Relatórios e Auditoria Técnica</h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Exportação consolidada SAVIO CDI em Excel (.xlsx), PDF nativo e diagnóstico técnico.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 print:hidden">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120] transition-colors hover:bg-[#34D399]"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Exportar Excel (.xlsx)
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#F59E0B] px-4 py-2 text-xs font-bold text-[#0B1120] transition-colors hover:bg-[#FBBF24] disabled:opacity-60"
          >
            <FileText className="h-4 w-4" />
            {exportingPdf ? "Gerando PDF..." : "Exportar PDF (.pdf)"}
          </button>

          <button
            type="button"
            onClick={() =>
              downloadCsv(
                "savio_cdi_tesouro_direto.csv",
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
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#10B981]"
          >
            <Download className="h-3.5 w-3.5 text-[#10B981]" />
            Tesouro (CSV)
          </button>

          <button
            type="button"
            onClick={exportConsolidatedReport}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#10B981]"
          >
            <FileText className="h-3.5 w-3.5 text-[#60A5FA]" />
            JSON
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]"
          >
            <Printer className="h-3.5 w-3.5 text-[#F59E0B]" />
            Imprimir
          </button>
        </div>
      </div>

      {exportStatus && (
        <div
          role="status"
          className="rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 px-4 py-3 text-xs text-[#10B981]"
        >
          {exportStatus}
        </div>
      )}

      {/* Resumo Macroeconômico para Impressão */}
      <div className="grid grid-cols-2 gap-4 rounded-2xl border border-[#334155] bg-[#1E293B] p-5 md:grid-cols-4">
        <div>
          <div className="metric-label">Selic Meta (BCB)</div>
          <div className="metric-value mt-1 text-lg text-[#F8FAFC]">{pct(macro?.selicMeta)}</div>
        </div>
        <div>
          <div className="metric-label">CDI Anualizado</div>
          <div className="metric-value mt-1 text-lg text-[#10B981]">{pct(macro?.cdiAnualizado)}</div>
        </div>
        <div>
          <div className="metric-label">IPCA 12m</div>
          <div className="metric-value mt-1 text-lg text-[#F59E0B]">{pct(macro?.ipca12m)}</div>
        </div>
        <div>
          <div className="metric-label">Dólar PTAX · Ofertas TD</div>
          <div className="metric-value mt-1 text-lg text-[#3B82F6]">
            {brl(macro?.ptaxVenda)} · {offers.length} títulos
          </div>
        </div>
      </div>

      {/* Auditoria Técnica Completa */}
      {audit && (
        <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="heading-section">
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
                  className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    severityFilter === sev
                      ? "border-[#10B981] bg-[#10B981]/15 text-[#10B981]"
                      : "border-[#334155] bg-[#0B1120] text-[#94A3B8] hover:text-[#F8FAFC]"
                  }`}
                >
                  {sev}
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs text-[#94A3B8]">
            Arquivos auditados:{" "}
            <span className="font-mono text-[#CBD5E1]">{audit.arquivosAnalisados.join(", ")}</span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#334155]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#334155] bg-[#0B1120] text-xs font-semibold text-[#94A3B8] uppercase">
                  <th className="px-4 py-3">ID / Gravidade</th>
                  <th className="px-4 py-3">Arquivo</th>
                  <th className="px-4 py-3">Achado e Impacto</th>
                  <th className="px-4 py-3">Solução Implementada</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#334155]/60">
                {filteredFindings.map((f) => (
                  <tr key={f.id} className="align-top hover:bg-[#0B1120]/40">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-mono text-xs tabular-nums text-[#94A3B8]">{f.id}</div>
                      <div className={`font-semibold ${severityColor(f.gravidade)}`}>{f.gravidade}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#CBD5E1]">{f.arquivo}</td>
                    <td className="px-4 py-3 space-y-1">
                      <div className="font-semibold text-[#F8FAFC]">{f.titulo}</div>
                      <p className="text-[#94A3B8]">{f.descricao}</p>
                      <p className="text-xs text-[#94A3B8]">Impacto: {f.impacto}</p>
                    </td>
                    <td className="px-4 py-3 text-[#CBD5E1]">{f.correcaoAplicada}</td>
                    <td className="px-4 py-3 font-semibold text-[#10B981] whitespace-nowrap">
                      {f.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Resumo Tabular Tesouro Direto */}
      <div className="rounded-2xl border border-[#334155] bg-[#1E293B] p-5 space-y-3">
        <h3 className="heading-section text-base">
          Anexo — Tabela Resumo de Títulos Públicos Vigentes ({offers.length})
        </h3>
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#334155] text-xs font-semibold text-[#94A3B8] uppercase">
                <th className="py-2 pr-4">Título</th>
                <th className="py-2 pr-4">Vencimento</th>
                <th className="py-2 pr-4 text-right">Taxa</th>
                <th className="py-2 text-right">PU Compra</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#334155]/50">
              {offers.slice(0, 30).map((o) => (
                <tr key={`${o.tipoTitulo}-${o.dataVencimento}`}>
                  <td className="py-2 pr-4 text-[#F8FAFC]">{o.tipoTitulo}</td>
                  <td className="py-2 pr-4 font-mono tabular-nums text-[#CBD5E1]">
                    {fmtDate(o.dataVencimento)}
                  </td>
                  <td className="py-2 pr-4 text-right font-mono tabular-nums text-[#10B981]">
                    {o.taxaFormatada}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-[#F8FAFC]">
                    {brl(o.puCompraManha)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
