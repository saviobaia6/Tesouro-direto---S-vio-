import AdmZip from "adm-zip";
import fs from "fs";
import path from "path";
import type { CvmFundAnalytics, CvmFundCadastro } from "../../types/finance.ts";
import { getDataDir, getDb, recordCacheMeta } from "../db.ts";
import { logEvent } from "../logger.ts";
import { getBcbMacroIndicators } from "./bcbService.ts";

const CVM_CAD_URL = "https://dados.cvm.gov.br/dados/FI/CAD/DADOS/cad_fi.csv";
const CVM_INF_DIARIO_BASE = "https://dados.cvm.gov.br/dados/FI/DOC/INF_DIARIO/DADOS";
const CAD_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 horas

let cadMemory: CvmFundCadastro[] | null = null;
let cadByCnpj = new Map<string, CvmFundCadastro>();
let cadLoadedAt = 0;
let cadInFlight: Promise<CvmFundCadastro[]> | null = null;

function parseNum(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(",", ".");
  if (!cleaned) return null;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

export function normalizeCnpj(cnpj: string): string {
  const digits = cnpj.replace(/\D/g, "");
  if (digits.length !== 14) return cnpj.trim();
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

async function fetchBuffer(url: string, timeoutMs = 45_000): Promise<Buffer> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "RadarDeInvestimentos/2.0 (dados-abertos-cvm)",
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ao acessar ${url}`);
    }
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timeout);
  }
}

export async function ensureCvmCadastro(forceRefresh = false): Promise<CvmFundCadastro[]> {
  const now = Date.now();
  if (!forceRefresh && cadMemory && now - cadLoadedAt < CAD_CACHE_TTL_MS) {
    return cadMemory;
  }
  if (cadInFlight && !forceRefresh) {
    return cadInFlight;
  }

  cadInFlight = (async () => {
    const cacheFile = path.join(getDataDir(), "cache_cvm_cad_fi.csv");
    const db = getDb();
    let csvText: string | null = null;

    if (!forceRefresh && fs.existsSync(cacheFile)) {
      const stat = fs.statSync(cacheFile);
      if (now - stat.mtimeMs < CAD_CACHE_TTL_MS && stat.size > 10_000) {
        csvText = fs.readFileSync(cacheFile, "latin1");
      }
    }

    if (!csvText) {
      try {
        logEvent("info", "cvm", "Baixando cadastro oficial de fundos da CVM (cad_fi.csv)");
        const buf = await fetchBuffer(CVM_CAD_URL, 55_000);
        csvText = buf.toString("latin1");
        fs.writeFileSync(cacheFile, csvText, "latin1");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (fs.existsSync(cacheFile)) {
          logEvent("warn", "cvm", "Usando cadastro CVM em cache local devido a erro de rede", {
            error: msg,
          });
          csvText = fs.readFileSync(cacheFile, "latin1");
        } else {
          recordCacheMeta(db, {
            cache_key: "cvm_cadastro",
            source_name: "CVM Dados Abertos — Cadastro FI",
            source_url: CVM_CAD_URL,
            status: "error",
            error_message: msg,
          });
          throw new Error(`Falha ao carregar cadastro da CVM: ${msg}`);
        }
      }
    }

    const lines = csvText.split(/\r?\n/);
    if (lines.length < 2) {
      throw new Error("Arquivo cad_fi.csv vazio ou corrompido.");
    }

    const header = lines[0].split(";").map((h) => h.trim());
    const idxCnpj = header.indexOf("CNPJ_FUNDO");
    const idxNome = header.indexOf("DENOM_SOCIAL");
    const idxSit = header.indexOf("SIT");
    const idxClasse = header.indexOf("CLASSE");
    const idxTaxaAdm = header.indexOf("TAXA_ADM");
    const idxPl = header.indexOf("VL_PATRIM_LIQ");
    const idxGestor = header.indexOf("GESTOR");
    const idxAdmin = header.indexOf("ADMIN");
    const idxReg = header.indexOf("DT_REG");

    const map = new Map<string, CvmFundCadastro>();
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const cols = line.split(";");
      const situacao = cols[idxSit]?.trim() ?? "";
      if (situacao !== "EM FUNCIONAMENTO NORMAL") continue;
      const cnpj = cols[idxCnpj]?.trim();
      if (!cnpj) continue;
      const item: CvmFundCadastro = {
        cnpj,
        denominacaoSocial: cols[idxNome]?.trim() || cnpj,
        classe: cols[idxClasse]?.trim() || "Não informada",
        situacao,
        taxaAdm: parseNum(cols[idxTaxaAdm]),
        patrimonioLiquido: parseNum(cols[idxPl]),
        gestor: cols[idxGestor]?.trim() || "—",
        administrador: cols[idxAdmin]?.trim() || "—",
        dataRegistro: cols[idxReg]?.trim() || "",
      };
      // Deduplica mantendo o registro mais recente
      map.set(cnpj, item);
    }

    const list = Array.from(map.values()).sort(
      (a, b) => (b.patrimonioLiquido ?? 0) - (a.patrimonioLiquido ?? 0)
    );
    cadMemory = list;
    cadByCnpj = map;
    cadLoadedAt = Date.now();

    recordCacheMeta(db, {
      cache_key: "cvm_cadastro",
      source_name: "CVM Dados Abertos — Cadastro FI",
      source_url: CVM_CAD_URL,
      last_data_date: new Date().toISOString().slice(0, 10),
      row_count: list.length,
      status: "ok",
    });

    return list;
  })();

  try {
    return await cadInFlight;
  } finally {
    cadInFlight = null;
  }
}

export async function getCvmClasses(): Promise<string[]> {
  const list = await ensureCvmCadastro(false);
  const counts = new Map<string, number>();
  for (const item of list) {
    counts.set(item.classe, (counts.get(item.classe) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([classe]) => classe);
}

export async function searchCvmFunds(params: {
  q?: string;
  classe?: string;
  limit?: number;
}): Promise<CvmFundCadastro[]> {
  const list = await ensureCvmCadastro(false);
  const query = (params.q ?? "").trim().toLowerCase();
  const digitsQuery = query.replace(/\D/g, "");
  const classeFilter = (params.classe ?? "").trim();
  const limit = Math.min(Math.max(1, params.limit ?? 40), 100);

  const out: CvmFundCadastro[] = [];
  for (const f of list) {
    if (classeFilter && classeFilter !== "Todas" && f.classe !== classeFilter) continue;
    if (query) {
      const nameMatch = f.denominacaoSocial.toLowerCase().includes(query);
      const gestorMatch = f.gestor.toLowerCase().includes(query);
      const cnpjMatch =
        f.cnpj.toLowerCase().includes(query) ||
        (digitsQuery.length >= 4 && f.cnpj.replace(/\D/g, "").includes(digitsQuery));
      if (!nameMatch && !gestorMatch && !cnpjMatch) continue;
    }
    out.push(f);
    if (out.length >= limit) break;
  }
  return out;
}

function getRecentMonthsYyyymm(count: number): string[] {
  const months: string[] = [];
  const d = new Date();
  // Começa do mês anterior para evitar tentar meses futuros/incompletos se dia < 3, mas tenta mês atual também
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
    months.push(`${y}${m}`);
  }
  return months;
}

async function getMonthlyInfDiarioZip(yyyymm: string, forceRefresh = false): Promise<Buffer | null> {
  const zipDir = path.join(getDataDir(), "cvm_zips");
  if (!fs.existsSync(zipDir)) {
    fs.mkdirSync(zipDir, { recursive: true });
  }
  const zipPath = path.join(zipDir, `inf_diario_fi_${yyyymm}.zip`);
  const now = Date.now();
  const currentYm = new Date().toISOString().slice(0, 7).replace("-", "");
  const ttl = yyyymm === currentYm ? 6 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;

  if (!forceRefresh && fs.existsSync(zipPath)) {
    const stat = fs.statSync(zipPath);
    if (now - stat.mtimeMs < ttl && stat.size > 1000) {
      return fs.readFileSync(zipPath);
    }
  }

  const url = `${CVM_INF_DIARIO_BASE}/inf_diario_fi_${yyyymm}.zip`;
  try {
    const buf = await fetchBuffer(url, 45_000);
    fs.writeFileSync(zipPath, buf);
    return buf;
  } catch (err) {
    if (fs.existsSync(zipPath)) {
      return fs.readFileSync(zipPath);
    }
    logEvent("warn", "cvm", `Informe diário ${yyyymm} indisponível na CVM`, {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

interface DailyFundPoint {
  date: string;
  quota: number;
  pl: number | null;
  cotistas: number | null;
}

export async function analyzeCvmFunds(params: {
  cnpjs: string[];
  meses?: number;
  forceRefresh?: boolean;
}): Promise<{
  analytics: CvmFundAnalytics[];
  series: Array<{
    cnpj: string;
    nome: string;
    classe: string;
    points: Array<{ date: string; cota: number; base100: number; drawdownPct: number }>;
    monthlyReturns: Array<{ month: string; returnPct: number }>;
  }>;
  cdiComparison: Array<{ date: string; base100: number }>;
  source: string;
  fetchedAt: string;
}> {
  await ensureCvmCadastro(false);

  const normalizedTargets = Array.from(
    new Set(params.cnpjs.map((c) => normalizeCnpj(c)).filter(Boolean))
  ).slice(0, 8);
  const digitsSet = new Set(normalizedTargets.map((c) => c.replace(/\D/g, "")));

  if (normalizedTargets.length === 0) {
    throw new Error("Informe ao menos um CNPJ válido para análise.");
  }

  const monthsCount = Math.min(Math.max(1, params.meses ?? 6), 12);
  const yyyymms = getRecentMonthsYyyymm(monthsCount);

  const dailyByDigits = new Map<string, DailyFundPoint[]>();
  for (const d of digitsSet) dailyByDigits.set(d, []);

  // Faz download em lotes de 3 meses por vez para evitar sobrecarga
  for (let i = 0; i < yyyymms.length; i += 3) {
    const batch = yyyymms.slice(i, i + 3);
    const buffers = await Promise.all(
      batch.map((ym) => getMonthlyInfDiarioZip(ym, Boolean(params.forceRefresh)))
    );

    for (const buf of buffers) {
      if (!buf) continue;
      const zip = new AdmZip(buf);
      const entries = zip.getEntries().filter((e) => e.entryName.toLowerCase().endsWith(".csv"));
      for (const entry of entries) {
        const text = entry.getData().toString("latin1");
        const lines = text.split(/\r?\n/);
        if (lines.length < 2) continue;
        const header = lines[0].split(";").map((h) => h.trim());
        const idxCnpj = header.indexOf("CNPJ_FUNDO_CLASSE") !== -1 ? header.indexOf("CNPJ_FUNDO_CLASSE") : header.indexOf("CNPJ_FUNDO");
        const idxDate = header.indexOf("DT_COMPTC");
        const idxQuota = header.indexOf("VL_QUOTA");
        const idxPl = header.indexOf("VL_PATRIM_LIQ");
        const idxCot = header.indexOf("NR_COTST");

        if (idxCnpj === -1 || idxDate === -1 || idxQuota === -1) continue;

        for (let r = 1; r < lines.length; r++) {
          const line = lines[r];
          if (!line) continue;
          const cols = line.split(";");
          const rawCnpj = cols[idxCnpj]?.trim();
          if (!rawCnpj) continue;
          const digits = rawCnpj.replace(/\D/g, "");
          if (!digitsSet.has(digits)) continue;

          const date = cols[idxDate]?.trim();
          const quota = Number((cols[idxQuota] ?? "").replace(",", "."));
          if (!date || !Number.isFinite(quota) || quota <= 0) continue;

          const pl = parseNum(cols[idxPl]);
          const cotistas = parseNum(cols[idxCot]);
          dailyByDigits.get(digits)?.push({ date, quota, pl, cotistas });
        }
      }
    }
  }

  // Busca CDI real do BCB para Sharpe e comparação
  const macro = await getBcbMacroIndicators(false).catch(() => null);
  const cdiAnnualPct = macro?.cdiAnualizado ?? macro?.selicMeta ?? 0;

  const analytics: CvmFundAnalytics[] = [];
  const series: Array<{
    cnpj: string;
    nome: string;
    classe: string;
    points: Array<{ date: string; cota: number; base100: number; drawdownPct: number }>;
    monthlyReturns: Array<{ month: string; returnPct: number }>;
  }> = [];

  let minDate: string | null = null;
  let maxDate: string | null = null;

  for (const cnpj of normalizedTargets) {
    const digits = cnpj.replace(/\D/g, "");
    const rawPts = dailyByDigits.get(digits) ?? [];
    // Deduplica por data e ordena cronologicamente
    const byDate = new Map<string, DailyFundPoint>();
    for (const p of rawPts) byDate.set(p.date, p);
    const pts = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));

    const meta = cadByCnpj.get(cnpj) ?? cadByCnpj.get(digits);
    const nome = meta?.denominacaoSocial ?? cnpj;
    const classe = meta?.classe ?? "Fundo CVM";

    if (pts.length < 2) {
      analytics.push({
        cnpj,
        nome,
        classe,
        retornoPeriodoPct: 0,
        retornoAnualizadoPct: 0,
        volatilidadeAnualPct: 0,
        sharpeCdi: null,
        maxDrawdownPct: 0,
        patrimonioLiquido: meta?.patrimonioLiquido ?? null,
        cotistas: null,
        diasAnalisados: pts.length,
      });
      continue;
    }

    if (!minDate || pts[0].date < minDate) minDate = pts[0].date;
    const lastPt = pts[pts.length - 1];
    if (!maxDate || lastPt.date > maxDate) maxDate = lastPt.date;

    const firstQuota = pts[0].quota;
    let peak = firstQuota;
    let maxDrawdown = 0;
    const dailyReturns: number[] = [];

    const chartPoints = pts.map((p, idx) => {
      if (idx > 0) {
        const ret = p.quota / pts[idx - 1].quota - 1;
        if (Number.isFinite(ret)) dailyReturns.push(ret);
      }
      if (p.quota > peak) peak = p.quota;
      const dd = ((p.quota - peak) / peak) * 100;
      if (dd < maxDrawdown) maxDrawdown = dd;

      return {
        date: p.date,
        cota: Number(p.quota.toFixed(6)),
        base100: Number(((p.quota / firstQuota) * 100).toFixed(2)),
        drawdownPct: Number(dd.toFixed(2)),
      };
    });

    const totalReturn = lastPt.quota / firstQuota - 1;
    const nObs = Math.max(1, dailyReturns.length);
    const annualizedReturn = Math.pow(1 + totalReturn, 252 / nObs) - 1;

    const meanDaily = dailyReturns.reduce((a, b) => a + b, 0) / nObs;
    const variance =
      nObs > 1
        ? dailyReturns.reduce((acc, r) => acc + Math.pow(r - meanDaily, 2), 0) / (nObs - 1)
        : 0;
    const annualizedVol = Math.sqrt(variance) * Math.sqrt(252);

    const sharpeCdi =
      annualizedVol > 0.0005 && cdiAnnualPct > 0
        ? Number(((annualizedReturn * 100 - cdiAnnualPct) / (annualizedVol * 100)).toFixed(2))
        : null;

    // Retorno mensal
    const byMonth = new Map<string, { first: number; last: number }>();
    for (const p of pts) {
      const ym = p.date.slice(0, 7);
      const cur = byMonth.get(ym);
      if (!cur) {
        byMonth.set(ym, { first: p.quota, last: p.quota });
      } else {
        cur.last = p.quota;
      }
    }
    const monthlyReturns = Array.from(byMonth.entries()).map(([month, v]) => ({
      month,
      returnPct: Number((((v.last - v.first) / v.first) * 100).toFixed(2)),
    }));

    analytics.push({
      cnpj,
      nome,
      classe,
      retornoPeriodoPct: Number((totalReturn * 100).toFixed(2)),
      retornoAnualizadoPct: Number((annualizedReturn * 100).toFixed(2)),
      volatilidadeAnualPct: Number((annualizedVol * 100).toFixed(2)),
      sharpeCdi,
      maxDrawdownPct: Number(maxDrawdown.toFixed(2)),
      patrimonioLiquido: lastPt.pl ?? meta?.patrimonioLiquido ?? null,
      cotistas: lastPt.cotistas,
      diasAnalisados: pts.length,
    });

    series.push({
      cnpj,
      nome,
      classe,
      points: chartPoints,
      monthlyReturns,
    });
  }

  // Constrói série Base 100 do CDI no mesmo recorte de datas
  const cdiComparison: Array<{ date: string; base100: number }> = [];
  if (macro?.cdiSeries.length && minDate) {
    const filteredCdi = macro.cdiSeries.filter((c) => c.date >= minDate! && (!maxDate || c.date <= maxDate));
    if (filteredCdi.length > 0) {
      const baseFactor = filteredCdi[0].accumFactor;
      for (const pt of filteredCdi) {
        cdiComparison.push({
          date: pt.date,
          base100: Number(((pt.accumFactor / baseFactor) * 100).toFixed(2)),
        });
      }
    }
  }

  const db = getDb();
  recordCacheMeta(db, {
    cache_key: "cvm_informes_diarios",
    source_name: "CVM Dados Abertos — Informes Diários FI",
    source_url: CVM_INF_DIARIO_BASE,
    last_data_date: maxDate,
    row_count: analytics.reduce((acc, a) => acc + a.diasAnalisados, 0),
    status: "ok",
  });

  return {
    analytics,
    series,
    cdiComparison,
    source: "CVM Dados Abertos (cad_fi.csv e inf_diario_fi_YYYYMM.zip) + BCB CDI",
    fetchedAt: new Date().toISOString(),
  };
}
