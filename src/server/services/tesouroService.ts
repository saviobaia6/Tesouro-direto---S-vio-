import fs from "fs";
import path from "path";
import type { TesouroHistoryPoint, TesouroTitleOffer } from "../../types/finance.ts";
import { getDataDir, getDb, recordCacheMeta } from "../db.ts";
import { logEvent } from "../logger.ts";
import { diffCalendarDays, estimateBusinessDays } from "../finance/taxAndCustody.ts";

export const TESOURO_TRANSPARENTE_CSV_URL =
  "https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv";

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hora

interface ParsedTesouroStore {
  byKey: Map<string, TesouroHistoryPoint[]>; // key = `${tipoTitulo}||${dataVencimento}`
  latestByKey: Map<string, TesouroHistoryPoint>;
  latestDate: string | null;
  totalRows: number;
  fetchedAt: string;
  source: string;
  usingStaleCache: boolean;
}

let memoryStore: ParsedTesouroStore | null = null;
let memoryLoadedAt = 0;
let inFlightLoad: Promise<ParsedTesouroStore> | null = null;

function parsePtNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\./g, "").replace(",", ".");
  if (!cleaned) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

function brDateToIso(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  const parts = s.split("/");
  if (parts.length !== 3) return null;
  const [dd, mm, yyyy] = parts;
  if (dd.length !== 2 || mm.length !== 2 || yyyy.length !== 4) return null;
  return `${yyyy}-${mm}-${dd}`;
}

export function inferIndexer(tipoTitulo: string): string {
  const lower = tipoTitulo.toLowerCase();
  if (lower.includes("selic")) return "SELIC";
  if (lower.includes("ipca") || lower.includes("renda+") || lower.includes("educa+")) return "IPCA";
  if (lower.includes("igpm")) return "IGP-M";
  return "PREFIXADO";
}

export function formatTesouroRate(tipoTitulo: string, rate: number | null): string {
  if (rate === null) return "—";
  const lower = tipoTitulo.toLowerCase();
  const formatted = `${rate.toFixed(2).replace(".", ",")}%`;
  if (lower.includes("selic")) {
    return `SELIC + ${formatted}`;
  }
  if (lower.includes("ipca") || lower.includes("renda+") || lower.includes("educa+")) {
    return `IPCA + ${formatted}`;
  }
  if (lower.includes("igpm")) {
    return `IGP-M + ${formatted}`;
  }
  return `${formatted} a.a.`;
}

export function parseTesouroCsv(csvText: string): {
  byKey: Map<string, TesouroHistoryPoint[]>;
  latestByKey: Map<string, TesouroHistoryPoint>;
  latestDate: string | null;
  totalRows: number;
} {
  const lines = csvText.split(/\r?\n/);
  if (lines.length < 2) {
    throw new Error("CSV do Tesouro Transparente vazio ou inválido.");
  }

  const header = lines[0].split(";").map((h) => h.trim());
  const idxTipo = header.indexOf("Tipo Titulo");
  const idxVenc = header.indexOf("Data Vencimento");
  const idxBase = header.indexOf("Data Base");
  const idxTaxaCompra = header.indexOf("Taxa Compra Manha");
  const idxTaxaVenda = header.indexOf("Taxa Venda Manha");
  const idxPuCompra = header.indexOf("PU Compra Manha");
  const idxPuVenda = header.indexOf("PU Venda Manha");
  const idxPuBase = header.indexOf("PU Base Manha");

  if (idxTipo === -1 || idxVenc === -1 || idxBase === -1 || idxTaxaCompra === -1) {
    throw new Error(
      `Layout inesperado no CSV do Tesouro Transparente. Colunas encontradas: ${header.join(", ")}`
    );
  }

  const byKey = new Map<string, TesouroHistoryPoint[]>();
  const latestByKey = new Map<string, TesouroHistoryPoint>();
  let latestDate: string | null = null;
  let totalRows = 0;

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    const cols = line.split(";");
    if (cols.length < 6) continue;

    const tipoTitulo = cols[idxTipo]?.trim();
    const dataVencimento = brDateToIso(cols[idxVenc]);
    const dataBase = brDateToIso(cols[idxBase]);
    if (!tipoTitulo || !dataVencimento || !dataBase) continue;

    const point: TesouroHistoryPoint = {
      tipoTitulo,
      dataVencimento,
      dataBase,
      taxaCompraManha: parsePtNumber(cols[idxTaxaCompra]),
      taxaVendaManha: parsePtNumber(cols[idxTaxaVenda]),
      puCompraManha: parsePtNumber(cols[idxPuCompra]),
      puVendaManha: parsePtNumber(cols[idxPuVenda]),
      puBaseManha: parsePtNumber(cols[idxPuBase]),
    };

    const key = `${tipoTitulo}||${dataVencimento}`;
    let arr = byKey.get(key);
    if (!arr) {
      arr = [];
      byKey.set(key, arr);
    }
    arr.push(point);

    const prevLatest = latestByKey.get(key);
    if (!prevLatest || point.dataBase >= prevLatest.dataBase) {
      latestByKey.set(key, point);
    }
    if (!latestDate || point.dataBase > latestDate) {
      latestDate = point.dataBase;
    }
    totalRows++;
  }

  for (const arr of byKey.values()) {
    arr.sort((a, b) => a.dataBase.localeCompare(b.dataBase));
  }

  return { byKey, latestByKey, latestDate, totalRows };
}

function getCacheFilePath(): string {
  return path.join(getDataDir(), "cache_tesouro_direto.csv");
}

async function fetchLiveTesouroCsv(): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35_000);
  try {
    const res = await fetch(TESOURO_TRANSPARENTE_CSV_URL, {
      signal: controller.signal,
      headers: {
        "User-Agent": "RadarDeInvestimentos/2.0 (dados-oficiais-ckan)",
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ao acessar Tesouro Transparente`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.toString("latin1");
  } finally {
    clearTimeout(timeout);
  }
}

export async function ensureTesouroStore(forceRefresh = false): Promise<ParsedTesouroStore> {
  const now = Date.now();
  if (!forceRefresh && memoryStore && now - memoryLoadedAt < CACHE_TTL_MS) {
    return memoryStore;
  }

  if (inFlightLoad && !forceRefresh) {
    return inFlightLoad;
  }

  inFlightLoad = (async () => {
    const cacheFile = getCacheFilePath();
    const db = getDb();
    let csvText: string | null = null;
    let usingStaleCache = false;
    let fetchedAt = new Date().toISOString();

    // Tenta usar cache em disco válido primeiro se não for forceRefresh
    if (!forceRefresh && fs.existsSync(cacheFile)) {
      const stat = fs.statSync(cacheFile);
      if (now - stat.mtimeMs < CACHE_TTL_MS && stat.size > 1000) {
        csvText = fs.readFileSync(cacheFile, "latin1");
        fetchedAt = stat.mtime.toISOString();
        logEvent("info", "tesouro", "CSV do Tesouro Transparente carregado do cache em disco");
      }
    }

    if (!csvText) {
      try {
        logEvent("info", "tesouro", "Baixando série oficial do Tesouro Transparente (CKAN)");
        csvText = await fetchLiveTesouroCsv();
        fs.writeFileSync(cacheFile, csvText, "latin1");
        fetchedAt = new Date().toISOString();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logEvent("warn", "tesouro", "Falha ao baixar CSV ao vivo, tentando fallback em cache local", {
          error: msg,
        });
        if (fs.existsSync(cacheFile)) {
          const stat = fs.statSync(cacheFile);
          csvText = fs.readFileSync(cacheFile, "latin1");
          fetchedAt = stat.mtime.toISOString();
          usingStaleCache = true;
        } else {
          recordCacheMeta(db, {
            cache_key: "tesouro_direto",
            source_name: "Tesouro Transparente (CKAN Oficial)",
            source_url: TESOURO_TRANSPARENTE_CSV_URL,
            status: "error",
            error_message: msg,
          });
          throw new Error(`Indisponibilidade na fonte oficial do Tesouro Direto: ${msg}`);
        }
      }
    }

    const parsed = parseTesouroCsv(csvText);
    const store: ParsedTesouroStore = {
      ...parsed,
      fetchedAt,
      source: "Tesouro Transparente — Secretaria do Tesouro Nacional (CKAN)",
      usingStaleCache,
    };

    recordCacheMeta(db, {
      cache_key: "tesouro_direto",
      source_name: store.source,
      source_url: TESOURO_TRANSPARENTE_CSV_URL,
      last_data_date: store.latestDate,
      row_count: store.totalRows,
      status: "ok",
      error_message: usingStaleCache ? "Utilizando cache local por falha temporária de rede" : null,
    });

    memoryStore = store;
    memoryLoadedAt = Date.now();
    return store;
  })();

  try {
    return await inFlightLoad;
  } finally {
    inFlightLoad = null;
  }
}

export async function getTesouroOffers(forceRefresh = false): Promise<{
  offers: TesouroTitleOffer[];
  allTitlesCount: number;
  latestDate: string | null;
  fetchedAt: string;
  source: string;
  usingStaleCache: boolean;
}> {
  const store = await ensureTesouroStore(forceRefresh);
  const offers: TesouroTitleOffer[] = [];

  for (const latest of store.latestByKey.values()) {
    // Considera títulos ativos/vigentes com base na data mais recente (ou até 7 dias úteis antes) e vencimento futuro
    if (!store.latestDate) continue;
    const isCurrentSnapshot = latest.dataBase === store.latestDate;
    const isNotExpired = latest.dataVencimento >= store.latestDate;
    if (!isCurrentSnapshot || !isNotExpired) continue;

    const prazoDiasCorridos = diffCalendarDays(latest.dataBase, latest.dataVencimento);
    const prazoDiasUteis = estimateBusinessDays(prazoDiasCorridos);
    const prazoAnos = Number((prazoDiasCorridos / 365).toFixed(2));
    const refRate = latest.taxaCompraManha ?? latest.taxaVendaManha;

    offers.push({
      tipoTitulo: latest.tipoTitulo,
      dataVencimento: latest.dataVencimento,
      dataBase: latest.dataBase,
      taxaCompraManha: latest.taxaCompraManha,
      taxaVendaManha: latest.taxaVendaManha,
      puCompraManha: latest.puCompraManha,
      puVendaManha: latest.puVendaManha,
      puBaseManha: latest.puBaseManha,
      indexador: inferIndexer(latest.tipoTitulo),
      prazoDiasCorridos,
      prazoDiasUteis,
      prazoAnos,
      taxaFormatada: formatTesouroRate(latest.tipoTitulo, refRate),
    });
  }

  offers.sort((a, b) => {
    const cmp = a.tipoTitulo.localeCompare(b.tipoTitulo, "pt-BR");
    return cmp !== 0 ? cmp : a.dataVencimento.localeCompare(b.dataVencimento);
  });

  return {
    offers,
    allTitlesCount: store.byKey.size,
    latestDate: store.latestDate,
    fetchedAt: store.fetchedAt,
    source: store.source,
    usingStaleCache: store.usingStaleCache,
  };
}

export async function getTesouroAllSeriesKeys(): Promise<
  Array<{ tipoTitulo: string; dataVencimento: string; indexador: string; latestDate: string }>
> {
  const store = await ensureTesouroStore(false);
  const items: Array<{ tipoTitulo: string; dataVencimento: string; indexador: string; latestDate: string }> = [];
  for (const latest of store.latestByKey.values()) {
    items.push({
      tipoTitulo: latest.tipoTitulo,
      dataVencimento: latest.dataVencimento,
      indexador: inferIndexer(latest.tipoTitulo),
      latestDate: latest.dataBase,
    });
  }
  return items.sort((a, b) => b.latestDate.localeCompare(a.latestDate));
}

export async function getTesouroHistory(params: {
  tipoTitulo: string;
  dataVencimento: string;
  inicio?: string;
  fim?: string;
}): Promise<{
  points: TesouroHistoryPoint[];
  source: string;
  fetchedAt: string;
  latestDate: string | null;
}> {
  const store = await ensureTesouroStore(false);
  const key = `${params.tipoTitulo}||${params.dataVencimento}`;
  const raw = store.byKey.get(key) ?? [];
  const points = raw.filter((pt) => {
    if (params.inicio && pt.dataBase < params.inicio) return false;
    if (params.fim && pt.dataBase > params.fim) return false;
    return true;
  });

  return {
    points,
    source: store.source,
    fetchedAt: store.fetchedAt,
    latestDate: store.latestDate,
  };
}

/**
 * Compara a evolução acumulada (Base 100 em PU de Venda Manhã) entre títulos representativos
 * de Tesouro Selic, Tesouro IPCA+ e Tesouro Prefixado no intervalo selecionado.
 */
export async function getTesouroIndexComparison(params: {
  inicio?: string;
  fim?: string;
}): Promise<{
  series: Array<{
    label: string;
    tipoTitulo: string;
    dataVencimento: string;
    indexador: string;
    points: Array<{ dataBase: string; indiceBase100: number; retornoPct: number; taxa: number | null; pu: number }>;
  }>;
  source: string;
  fetchedAt: string;
}> {
  const { offers, source, fetchedAt } = await getTesouroOffers(false);
  const store = await ensureTesouroStore(false);

  const pickBest = (matcher: (o: TesouroTitleOffer) => boolean) => {
    const candidates = offers.filter(matcher);
    if (candidates.length === 0) return null;
    // Escolhe vencimento intermediário para evitar séries muito curtas ou recém-criadas
    candidates.sort((a, b) => a.dataVencimento.localeCompare(b.dataVencimento));
    return candidates[Math.floor(candidates.length / 2)];
  };

  const selected = [
    pickBest((o) => o.tipoTitulo === "Tesouro Selic"),
    pickBest((o) => o.tipoTitulo === "Tesouro Prefixado"),
    pickBest((o) => o.tipoTitulo === "Tesouro IPCA+"),
    pickBest((o) => o.tipoTitulo.startsWith("Tesouro Renda+")),
  ].filter((x): x is TesouroTitleOffer => x !== null);

  const defaultStart =
    params.inicio ||
    (() => {
      const d = new Date();
      d.setFullYear(d.getFullYear() - 2);
      return d.toISOString().slice(0, 10);
    })();

  const out = selected.map((title) => {
    const key = `${title.tipoTitulo}||${title.dataVencimento}`;
    const raw = store.byKey.get(key) ?? [];
    const filtered = raw.filter((pt) => {
      if (pt.dataBase < defaultStart) return false;
      if (params.fim && pt.dataBase > params.fim) return false;
      return (pt.puVendaManha ?? pt.puBaseManha) !== null;
    });

    const firstPu = filtered[0] ? (filtered[0].puVendaManha ?? filtered[0].puBaseManha ?? 0) : 0;
    const points =
      firstPu > 0
        ? filtered.map((pt) => {
            const pu = pt.puVendaManha ?? pt.puBaseManha ?? firstPu;
            const ratio = (pu / firstPu) * 100;
            return {
              dataBase: pt.dataBase,
              indiceBase100: Number(ratio.toFixed(2)),
              retornoPct: Number((ratio - 100).toFixed(2)),
              taxa: pt.taxaVendaManha ?? pt.taxaCompraManha,
              pu: Number(pu.toFixed(2)),
            };
          })
        : [];

    return {
      label: `${title.tipoTitulo} ${title.dataVencimento.slice(0, 4)}`,
      tipoTitulo: title.tipoTitulo,
      dataVencimento: title.dataVencimento,
      indexador: title.indexador,
      points,
    };
  });

  return { series: out, source, fetchedAt };
}

/**
 * Backtest histórico real usando PU Compra Manhã na entrada e PU Venda Manhã ao longo do período.
 */
export async function runTesouroHistoricalBacktest(params: {
  tipoTitulo: string;
  dataVencimento: string;
  dataInicio: string;
  valorInicial: number;
  aporteMensal: number;
}): Promise<{
  tipoTitulo: string;
  dataVencimento: string;
  dataInicioReal: string;
  dataFimReal: string;
  totalInvestido: number;
  valorBrutoFinal: number;
  retornoBrutoPct: number;
  quantidadeFinal: number;
  puInicial: number;
  puFinal: number;
  serie: Array<{
    data: string;
    totalInvestido: number;
    valorMercadoBruto: number;
    puVenda: number;
    taxaVenda: number | null;
  }>;
  source: string;
  fetchedAt: string;
}> {
  const { points, source, fetchedAt } = await getTesouroHistory({
    tipoTitulo: params.tipoTitulo,
    dataVencimento: params.dataVencimento,
    inicio: params.dataInicio,
  });

  const valid = points.filter((p) => (p.puCompraManha ?? p.puBaseManha) && (p.puVendaManha ?? p.puBaseManha));
  if (valid.length < 2) {
    throw new Error(
      "Série histórica insuficiente para a data informada. Selecione uma data inicial posterior à emissão do título."
    );
  }

  const first = valid[0];
  const puInicial = first.puCompraManha ?? first.puBaseManha ?? 1;
  let qty = params.valorInicial / puInicial;
  let totalInvestido = params.valorInicial;
  let lastContributionMonth = first.dataBase.slice(0, 7);

  const serie: Array<{
    data: string;
    totalInvestido: number;
    valorMercadoBruto: number;
    puVenda: number;
    taxaVenda: number | null;
  }> = [];

  for (let i = 0; i < valid.length; i++) {
    const pt = valid[i];
    const ym = pt.dataBase.slice(0, 7);
    if (i > 0 && params.aporteMensal > 0 && ym !== lastContributionMonth) {
      const puBuy = pt.puCompraManha ?? pt.puBaseManha ?? pt.puVendaManha ?? puInicial;
      if (puBuy > 0) {
        qty += params.aporteMensal / puBuy;
        totalInvestido += params.aporteMensal;
      }
      lastContributionMonth = ym;
    }

    const puSell = pt.puVendaManha ?? pt.puBaseManha ?? puInicial;
    const marketValue = qty * puSell;
    serie.push({
      data: pt.dataBase,
      totalInvestido: Number(totalInvestido.toFixed(2)),
      valorMercadoBruto: Number(marketValue.toFixed(2)),
      puVenda: Number(puSell.toFixed(2)),
      taxaVenda: pt.taxaVendaManha ?? pt.taxaCompraManha,
    });
  }

  const last = serie[serie.length - 1];
  const retornoBrutoPct = totalInvestido > 0 ? ((last.valorMercadoBruto - totalInvestido) / totalInvestido) * 100 : 0;

  return {
    tipoTitulo: params.tipoTitulo,
    dataVencimento: params.dataVencimento,
    dataInicioReal: first.dataBase,
    dataFimReal: last.data,
    totalInvestido: Number(totalInvestido.toFixed(2)),
    valorBrutoFinal: Number(last.valorMercadoBruto.toFixed(2)),
    retornoBrutoPct: Number(retornoBrutoPct.toFixed(2)),
    quantidadeFinal: Number(qty.toFixed(6)),
    puInicial: Number(puInicial.toFixed(2)),
    puFinal: last.puVenda,
    serie,
    source,
    fetchedAt,
  };
}
