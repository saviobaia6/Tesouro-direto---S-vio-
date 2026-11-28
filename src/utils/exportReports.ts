import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";
import type {
  LotTaxBreakdown,
  MacroIndicators,
  PortfolioAsset,
  PortfolioTransaction,
  TesouroTitleOffer,
} from "../types/finance.ts";
import { brl, fmtDate, fmtDateTime, num, pct, signedPct } from "./formatters.ts";

export interface ExportableAsset extends PortfolioAsset {
  estimatedGrossValue: number;
  estimatedNetValue: number;
  estimatedTaxAndCustody: number;
  estimatedGainPct: number;
}

export interface PortfolioExportBundle {
  totalInvested: number;
  totalEstimatedGross: number;
  totalEstimatedNet: number;
  totalEstimatedTaxAndCustody: number;
  weightedAnnualPct: number;
  assets: ExportableAsset[];
  lots: LotTaxBreakdown[];
  lotAssetNames?: Map<string, string>;
  transactions: PortfolioTransaction[];
  macro?: MacroIndicators | null;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

async function shareOrDownloadPdf(doc: jsPDF, filename: string, shareTitle: string): Promise<"shared" | "downloaded"> {
  const blob = doc.output("blob");
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      const file = new File([blob], filename, { type: "application/pdf" });
      const canShareFiles =
        typeof navigator.canShare === "function" ? navigator.canShare({ files: [file] }) : false;
      if (canShareFiles) {
        await navigator.share({
          title: shareTitle,
          text: "Relatório Financeiro gerado pelo Sávio CDI",
          files: [file],
        });
        return "shared";
      }
    } catch (err) {
      // Se o usuário cancelou a folha de compartilhamento nativa, faz download fallback silencioso ou retorna
      if (err instanceof DOMException && err.name === "AbortError") {
        return "downloaded";
      }
    }
  }

  triggerBlobDownload(blob, filename);
  return "downloaded";
}

export function exportPortfolioExcel(bundle: PortfolioExportBundle): void {
  const wb = XLSX.utils.book_new();
  const generatedAt = fmtDateTime(new Date().toISOString());
  const assetNameMap = new Map(bundle.assets.map((a) => [a.id, a.name]));

  // Aba 1: Resumo
  const summaryRows: Array<Array<string | number>> = [
    ["Sávio CDI — Relatório Consolidado da Carteira", ""],
    ["Data de Emissão", generatedAt],
    ["Total Aplicado (R$)", Number(bundle.totalInvested.toFixed(2))],
    ["Patrimônio Bruto Estimado (R$)", Number(bundle.totalEstimatedGross.toFixed(2))],
    ["Patrimônio Líquido Estimado (R$)", Number(bundle.totalEstimatedNet.toFixed(2))],
    ["IR + IOF + Custódia B3 Estimados (R$)", Number(bundle.totalEstimatedTaxAndCustody.toFixed(2))],
    ["Rentabilidade Média Ponderada (% a.a.)", Number(bundle.weightedAnnualPct.toFixed(2))],
    ["Quantidade de Ativos", bundle.assets.length],
    ["Quantidade de Lotes Ativos", bundle.lots.length],
    ["", ""],
    ["Resumo por Ativo", ""],
    [
      "Ativo",
      "Categoria",
      "Instituição",
      "Indexador",
      "Taxa Contratada",
      "Aplicação",
      "Vencimento",
      "Aplicado (R$)",
      "Bruto Est. (R$)",
      "Líquido Est. (R$)",
      "Retorno (%)",
    ],
    ...bundle.assets.map((a) => [
      a.name,
      a.category,
      a.institution,
      a.indexer,
      a.contracted_rate,
      fmtDate(a.application_date),
      a.maturity_date ? fmtDate(a.maturity_date) : "Liquidez",
      Number(a.invested_amount.toFixed(2)),
      Number(a.estimatedGrossValue.toFixed(2)),
      Number(a.estimatedNetValue.toFixed(2)),
      Number(a.estimatedGainPct.toFixed(2)),
    ]),
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, "Resumo");

  // Aba 2: Lotes Ativos
  const lotsRows: Array<Array<string | number>> = [
    [
      "ID Lote",
      "Ativo",
      "Data Aplicação",
      "Dias Corridos",
      "Principal (R$)",
      "Bruto Atual (R$)",
      "IOF (R$)",
      "Alíquota IR (%)",
      "IR Estimado (R$)",
      "Custódia B3 (R$)",
      "Líquido Estimado (R$)",
    ],
    ...bundle.lots.map((l) => [
      l.id,
      bundle.lotAssetNames?.get(l.id) ?? assetNameMap.get(l.assetId) ?? `Ativo #${l.assetId}`,
      fmtDate(l.applicationDate),
      l.calendarDays,
      Number(l.principal.toFixed(2)),
      Number(l.currentGrossValue.toFixed(2)),
      Number(l.iofAmount.toFixed(2)),
      Number((l.irRate * 100).toFixed(1)),
      Number(l.irAmount.toFixed(2)),
      Number(l.custodyAmount.toFixed(2)),
      Number(l.netValue.toFixed(2)),
    ]),
  ];
  const wsLots = XLSX.utils.aoa_to_sheet(lotsRows);
  XLSX.utils.book_append_sheet(wb, wsLots, "Lotes Ativos");

  // Aba 3: Histórico
  const historyRows: Array<Array<string | number>> = [
    ["Data", "Ativo", "Tipo", "Valor (R$)", "Observações"],
    ...bundle.transactions.map((t) => [
      fmtDate(t.tx_date),
      assetNameMap.get(t.asset_id) ?? `Ativo #${t.asset_id}`,
      t.type,
      Number(t.amount.toFixed(2)),
      t.notes || "—",
    ]),
  ];
  const wsHistory = XLSX.utils.aoa_to_sheet(historyRows);
  XLSX.utils.book_append_sheet(wb, wsHistory, "Histórico");

  const filename = `savio_cdi_carteira_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, filename);
}

export async function exportPortfolioPdf(bundle: PortfolioExportBundle): Promise<"shared" | "downloaded"> {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const issuedAt = fmtDateTime(new Date().toISOString());

  // Cabeçalho estilizado Sávio CDI
  doc.setFillColor(11, 17, 32); // #0B1120
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 78, "F");

  doc.setTextColor(16, 185, 129); // #10B981
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("SÁVIO CDI", 36, 34);

  doc.setTextColor(248, 250, 252);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Extrato Consolidado da Carteira · Tesouro Direto & Renda Fixa", 36, 52);

  doc.setTextColor(148, 163, 184);
  doc.setFontSize(9);
  doc.text(`Emissão: ${issuedAt}`, doc.internal.pageSize.getWidth() - 36, 36, { align: "right" });
  doc.text(`${bundle.assets.length} ativo(s) · ${bundle.lots.length} lote(s)`, doc.internal.pageSize.getWidth() - 36, 52, {
    align: "right",
  });

  // Resumo consolidado
  autoTable(doc, {
    startY: 94,
    head: [["Total Aplicado", "Bruto Estimado", "Líquido Estimado", "Impostos/Custódia", "Taxa Média"]],
    body: [
      [
        brl(bundle.totalInvested),
        brl(bundle.totalEstimatedGross),
        brl(bundle.totalEstimatedNet),
        brl(bundle.totalEstimatedTaxAndCustody),
        `${pct(bundle.weightedAnnualPct)} a.a.`,
      ],
    ],
    styles: { fontSize: 9, cellPadding: 6 },
    headStyles: { fillColor: [30, 41, 59], textColor: [248, 250, 252], fontStyle: "bold" },
    bodyStyles: { fillColor: [248, 250, 252], textColor: [15, 23, 42], fontStyle: "bold" },
  });

  // Tabela de posições
  const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;
  autoTable(doc, {
    startY: afterSummaryY + 18,
    head: [["Ativo", "Instituição", "Taxa", "Aplicação", "Aplicado", "Líquido Est.", "Retorno"]],
    body: bundle.assets.map((a) => [
      a.name,
      a.institution,
      a.contracted_rate,
      fmtDate(a.application_date),
      brl(a.invested_amount),
      brl(a.estimatedNetValue),
      signedPct(a.estimatedGainPct),
    ]),
    styles: { fontSize: 8.5, cellPadding: 5 },
    headStyles: { fillColor: [16, 185, 129], textColor: [11, 17, 32], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [241, 245, 249] },
  });

  if (bundle.lots.length > 0) {
    const afterAssetsY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 260;
    const assetNameMap = new Map(bundle.assets.map((a) => [a.id, a.name]));
    autoTable(doc, {
      startY: afterAssetsY + 18,
      head: [["Lote", "Ativo", "Data", "Dias", "Principal", "IR + IOF", "Líquido"]],
      body: bundle.lots.slice(0, 40).map((l) => [
        l.id,
        bundle.lotAssetNames?.get(l.id) ?? assetNameMap.get(l.assetId) ?? `#${l.assetId}`,
        fmtDate(l.applicationDate),
        `${l.calendarDays}d`,
        brl(l.principal),
        brl(l.iofAmount + l.irAmount),
        brl(l.netValue),
      ]),
      styles: { fontSize: 8, cellPadding: 4.5 },
      headStyles: { fillColor: [30, 41, 59], textColor: [248, 250, 252], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });
  }

  const filename = `savio_cdi_carteira_${new Date().toISOString().slice(0, 10)}.pdf`;
  return shareOrDownloadPdf(doc, filename, "Extrato Sávio CDI");
}

export function exportMarketReportExcel(params: {
  offers: TesouroTitleOffer[];
  macro: MacroIndicators | null;
  portfolio?: PortfolioExportBundle | null;
}): void {
  const wb = XLSX.utils.book_new();
  const issuedAt = fmtDateTime(new Date().toISOString());

  // Aba 1: Resumo
  const summaryRows: Array<Array<string | number>> = [
    ["Sávio CDI — Relatório Executivo de Mercado", ""],
    ["Data de Emissão", issuedAt],
    ["Selic Meta BCB (% a.a.)", params.macro?.selicMeta ?? "—"],
    ["CDI Anualizado (% a.a.)", params.macro?.cdiAnualizado ?? "—"],
    ["IPCA 12m (% a.a.)", params.macro?.ipca12m ?? "—"],
    ["Dólar PTAX Venda (R$)", params.macro?.ptaxVenda ?? "—"],
    ["Títulos Tesouro Direto Listados", params.offers.length],
  ];
  if (params.portfolio) {
    summaryRows.push(
      ["", ""],
      ["Resumo da Carteira Autenticada", ""],
      ["Total Aplicado (R$)", Number(params.portfolio.totalInvested.toFixed(2))],
      ["Patrimônio Bruto Estimado (R$)", Number(params.portfolio.totalEstimatedGross.toFixed(2))],
      ["Patrimônio Líquido Estimado (R$)", Number(params.portfolio.totalEstimatedNet.toFixed(2))]
    );
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), "Resumo");

  // Aba 2: Lotes Ativos (ou Títulos Públicos se sem carteira)
  const lotsSheetRows: Array<Array<string | number>> =
    params.portfolio && params.portfolio.lots.length > 0
      ? [
          ["ID Lote", "Data Aplicação", "Dias", "Principal (R$)", "Bruto (R$)", "IR (R$)", "Líquido (R$)"],
          ...params.portfolio.lots.map((l) => [
            l.id,
            fmtDate(l.applicationDate),
            l.calendarDays,
            Number(l.principal.toFixed(2)),
            Number(l.currentGrossValue.toFixed(2)),
            Number(l.irAmount.toFixed(2)),
            Number(l.netValue.toFixed(2)),
          ]),
        ]
      : [
          ["Título", "Indexador", "Vencimento", "Taxa Compra", "PU Compra (R$)", "PU Venda (R$)", "Prazo (Anos)"],
          ...params.offers.map((o) => [
            o.tipoTitulo,
            o.indexador,
            fmtDate(o.dataVencimento),
            o.taxaFormatada,
            o.puCompraManha ?? 0,
            o.puVendaManha ?? 0,
            Number(o.prazoAnos.toFixed(2)),
          ]),
        ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lotsSheetRows), "Lotes Ativos");

  // Aba 3: Histórico (Movimentações da carteira ou Ofertas Tesouro)
  const historyRows: Array<Array<string | number>> =
    params.portfolio && params.portfolio.transactions.length > 0
      ? [
          ["Data", "Ativo ID", "Tipo", "Valor (R$)", "Observações"],
          ...params.portfolio.transactions.map((t) => [
            fmtDate(t.tx_date),
            t.asset_id,
            t.type,
            Number(t.amount.toFixed(2)),
            t.notes || "—",
          ]),
        ]
      : [
          ["Data Base", "Título", "Vencimento", "Taxa Compra (%)", "PU Compra (R$)"],
          ...params.offers.map((o) => [
            fmtDate(o.dataBase),
            o.tipoTitulo,
            fmtDate(o.dataVencimento),
            o.taxaCompraManha ?? 0,
            o.puCompraManha ?? 0,
          ]),
        ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(historyRows), "Histórico");

  XLSX.writeFile(wb, `savio_cdi_relatorio_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export async function exportMarketReportPdf(params: {
  offers: TesouroTitleOffer[];
  macro: MacroIndicators | null;
  portfolio?: PortfolioExportBundle | null;
}): Promise<"shared" | "downloaded"> {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const issuedAt = fmtDateTime(new Date().toISOString());

  doc.setFillColor(11, 17, 32);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 78, "F");

  doc.setTextColor(16, 185, 129);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("SÁVIO CDI", 36, 34);

  doc.setTextColor(248, 250, 252);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("Relatório Executivo de Mercado · Banco Central & Tesouro Direto", 36, 52);

  doc.setTextColor(148, 163, 184);
  doc.setFontSize(9);
  doc.text(`Emissão: ${issuedAt}`, doc.internal.pageSize.getWidth() - 36, 36, { align: "right" });

  autoTable(doc, {
    startY: 94,
    head: [["Selic Meta", "CDI Anualizado", "IPCA 12m", "Dólar PTAX", "Ofertas Tesouro"]],
    body: [
      [
        pct(params.macro?.selicMeta),
        pct(params.macro?.cdiAnualizado),
        pct(params.macro?.ipca12m),
        brl(params.macro?.ptaxVenda),
        String(params.offers.length),
      ],
    ],
    styles: { fontSize: 9, cellPadding: 6 },
    headStyles: { fillColor: [30, 41, 59], textColor: [248, 250, 252], fontStyle: "bold" },
  });

  if (params.portfolio && params.portfolio.assets.length > 0) {
    const afterMacroY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;
    autoTable(doc, {
      startY: afterMacroY + 16,
      head: [["Carteira — Aplicado", "Bruto Estimado", "Líquido Estimado", "Impostos/Custódia"]],
      body: [
        [
          brl(params.portfolio.totalInvested),
          brl(params.portfolio.totalEstimatedGross),
          brl(params.portfolio.totalEstimatedNet),
          brl(params.portfolio.totalEstimatedTaxAndCustody),
        ],
      ],
      styles: { fontSize: 9, cellPadding: 6 },
      headStyles: { fillColor: [16, 185, 129], textColor: [11, 17, 32], fontStyle: "bold" },
    });
  }

  const afterTopY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 190;
  autoTable(doc, {
    startY: afterTopY + 18,
    head: [["Título Público", "Indexador", "Vencimento", "Taxa Compra", "PU Compra", "Prazo"]],
    body: params.offers.slice(0, 35).map((o) => [
      o.tipoTitulo,
      o.indexador,
      fmtDate(o.dataVencimento),
      o.taxaFormatada,
      brl(o.puCompraManha),
      `${num(o.prazoAnos, 1)} anos`,
    ]),
    styles: { fontSize: 8.5, cellPadding: 4.5 },
    headStyles: { fillColor: [30, 41, 59], textColor: [248, 250, 252], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [241, 245, 249] },
  });

  const filename = `savio_cdi_relatorio_${new Date().toISOString().slice(0, 10)}.pdf`;
  return shareOrDownloadPdf(doc, filename, "Relatório Sávio CDI");
}
