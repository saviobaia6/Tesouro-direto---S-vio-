import { inferIndexer } from "../services/tesouroService.ts";

export interface ParsedTesouroPortfolioRow {
  name: string;
  category: string;
  institution: string;
  invested_amount: number;
  application_date: string;
  maturity_date: string | null;
  contracted_rate: string;
  rate_value: number;
  indexer: string;
  quantity: number;
  notes: string;
}

function cleanNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  let s = raw.trim().replace(/R\$/gi, "").replace(/%/g, "").replace(/\s+/g, "");
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function parseFlexibleDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function findColumn(headers: string[], candidates: string[]): number {
  const norm = headers.map((h) =>
    h
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
  );
  for (const cand of candidates) {
    const idx = norm.findIndex((h) => h.includes(cand));
    if (idx !== -1) return idx;
  }
  return -1;
}

/**
 * Faz parsing flexível de extratos CSV exportados do Portal do Tesouro Direto ou Área do Investidor B3.
 */
export function parseTesouroStatementCsv(csvText: string): ParsedTesouroPortfolioRow[] {
  const lines = csvText
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error("O arquivo CSV precisa conter cabeçalho e ao menos uma linha de posição.");
  }

  const headerLine = lines[0];
  const sep = headerLine.split(";").length >= headerLine.split(",").length ? ";" : ",";
  const headers = splitCsvLine(headerLine, sep);

  const idxTitulo = findColumn(headers, ["titulo", "produto", "ativo", "papel", "nome"]);
  const idxInst = findColumn(headers, ["instituicao", "corretora", "banco", "agente"]);
  const idxValorAplicado = findColumn(headers, [
    "valor aplicado",
    "valor investido",
    "aplicado",
    "investido",
    "valor liquido",
    "valor atual",
    "valor bruto",
  ]);
  const idxQtd = findColumn(headers, ["quantidade", "qtd", "cotas"]);
  const idxVenc = findColumn(headers, ["vencimento", "data venc"]);
  const idxDataApp = findColumn(headers, ["data aplicacao", "data compra", "aplicacao", "data"]);
  const idxTaxa = findColumn(headers, ["taxa", "rentabilidade"]);

  if (idxTitulo === -1) {
    throw new Error(
      `Coluna de Título/Produto não localizada no cabeçalho (${headers.join(", ")}).`
    );
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const rows: ParsedTesouroPortfolioRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], sep);
    const titleRaw = cols[idxTitulo]?.replace(/^"|"$/g, "").trim();
    if (!titleRaw) continue;

    const amount = idxValorAplicado !== -1 ? cleanNumber(cols[idxValorAplicado]) : null;
    if (!amount || amount <= 0) continue;

    const qty = (idxQtd !== -1 ? cleanNumber(cols[idxQtd]) : null) ?? 1;
    const venc = idxVenc !== -1 ? parseFlexibleDate(cols[idxVenc]) : null;
    const appDate = (idxDataApp !== -1 ? parseFlexibleDate(cols[idxDataApp]) : null) ?? todayIso;
    const inst = (idxInst !== -1 ? cols[idxInst]?.replace(/^"|"$/g, "").trim() : "") || "Tesouro Direto";
    const rateRaw = (idxTaxa !== -1 ? cols[idxTaxa]?.replace(/^"|"$/g, "").trim() : "") || "";
    const parsedRateNum = cleanNumber(rateRaw) ?? 0;

    const indexer = inferIndexer(titleRaw);
    const contractedRate =
      rateRaw ||
      (indexer === "IPCA"
        ? `IPCA + ${parsedRateNum.toFixed(2).replace(".", ",")}%`
        : indexer === "SELIC"
          ? `SELIC + ${parsedRateNum.toFixed(2).replace(".", ",")}%`
          : `${parsedRateNum.toFixed(2).replace(".", ",")}% a.a.`);

    rows.push({
      name: titleRaw,
      category: "Tesouro Direto",
      institution: inst,
      invested_amount: Number(amount.toFixed(2)),
      application_date: appDate,
      maturity_date: venc,
      contracted_rate: contractedRate,
      rate_value: parsedRateNum,
      indexer,
      quantity: qty > 0 ? qty : 1,
      notes: "Importado via extrato CSV Tesouro/B3",
    });
  }

  if (rows.length === 0) {
    throw new Error("Nenhuma posição válida encontrada no arquivo CSV.");
  }

  return rows;
}
