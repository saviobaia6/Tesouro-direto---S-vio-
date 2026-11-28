import fs from "fs";
import path from "path";
import type { MacroIndicators } from "../../types/finance.ts";
import { getDataDir, getDb, recordCacheMeta } from "../db.ts";
import { logEvent } from "../logger.ts";

const BCB_BASE_URL = "https://api.bcb.gov.br/dados/serie/bcdata.sgs";
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hora

interface BcbRawPoint {
  data: string; // DD/MM/YYYY
  valor: string;
}

let memoryMacro: MacroIndicators | null = null;
let memoryLoadedAt = 0;

function brToIso(br: string): string {
  const [dd, mm, yyyy] = br.split("/");
  return `${yyyy}-${mm}-${dd}`;
}

function formatBrDate(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

async function fetchSgsRange(code: number, yearsBack: number): Promise<BcbRawPoint[]> {
  const end = new Date();
  const start = new Date(end);
  start.setUTCFullYear(start.getUTCFullYear() - yearsBack);
  const url = `${BCB_BASE_URL}.${code}/dados?formato=json&dataInicial=${formatBrDate(start)}&dataFinal=${formatBrDate(end)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "RadarDeInvestimentos/2.0",
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} na série BCB ${code}`);
    }
    const json = (await res.json()) as unknown;
    if (!Array.isArray(json)) {
      throw new Error(`Resposta inesperada da série BCB ${code}`);
    }
    return json as BcbRawPoint[];
  } finally {
    clearTimeout(timeout);
  }
}

function annualizeDailyPct(dailyPct: number): number {
  const factor = Math.pow(1 + dailyPct / 100, 252) - 1;
  return Number((factor * 100).toFixed(2));
}

function getCacheFile(): string {
  return path.join(getDataDir(), "cache_bcb_macro.json");
}

export async function getBcbMacroIndicators(forceRefresh = false): Promise<MacroIndicators> {
  const now = Date.now();
  if (!forceRefresh && memoryMacro && now - memoryLoadedAt < CACHE_TTL_MS) {
    return memoryMacro;
  }

  const cacheFile = getCacheFile();
  const db = getDb();

  if (!forceRefresh && fs.existsSync(cacheFile)) {
    const stat = fs.statSync(cacheFile);
    if (now - stat.mtimeMs < CACHE_TTL_MS && stat.size > 200) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, "utf-8")) as MacroIndicators;
      memoryMacro = cached;
      memoryLoadedAt = now;
      return cached;
    }
  }

  try {
    logEvent("info", "bcb", "Consultando séries oficiais no Banco Central do Brasil (SGS)");
    const [selicMetaRaw, cdiDailyRaw, selicDailyRaw, ipcaRaw, ptaxRaw] = await Promise.all([
      fetchSgsRange(432, 1),
      fetchSgsRange(12, 2),
      fetchSgsRange(11, 2),
      fetchSgsRange(433, 3),
      fetchSgsRange(1, 2),
    ]);

    let accumCdi = 100;
    const cdiSeries = cdiDailyRaw.map((pt, idx) => {
      const dailyPct = Number(pt.valor);
      if (idx > 0 && Number.isFinite(dailyPct)) {
        accumCdi *= 1 + dailyPct / 100;
      }
      return {
        date: brToIso(pt.data),
        dailyPct,
        annualPct: annualizeDailyPct(dailyPct),
        accumFactor: Number(accumCdi.toFixed(4)),
      };
    });

    const selicSeries = selicDailyRaw.map((pt) => {
      const dailyPct = Number(pt.valor);
      return {
        date: brToIso(pt.data),
        dailyPct,
        annualPct: annualizeDailyPct(dailyPct),
      };
    });

    const ipcaNumeric = ipcaRaw.map((pt) => ({
      date: brToIso(pt.data),
      monthlyPct: Number(pt.valor),
    }));

    const ipcaSeries = ipcaNumeric.map((item, idx) => {
      const windowStart = Math.max(0, idx - 11);
      const slice = ipcaNumeric.slice(windowStart, idx + 1);
      const prod = slice.reduce((acc, cur) => acc * (1 + cur.monthlyPct / 100), 1);
      return {
        date: item.date,
        monthlyPct: item.monthlyPct,
        accum12mPct: Number(((prod - 1) * 100).toFixed(2)),
      };
    });

    const ptaxSeries = ptaxRaw.map((pt) => ({
      date: brToIso(pt.data),
      value: Number(pt.valor),
    }));

    const latestMeta = selicMetaRaw[selicMetaRaw.length - 1];
    const latestCdi = cdiSeries[cdiSeries.length - 1];
    const latestIpca = ipcaSeries[ipcaSeries.length - 1];
    const latestPtax = ptaxSeries[ptaxSeries.length - 1];

    const result: MacroIndicators = {
      selicMeta: latestMeta ? Number(latestMeta.valor) : null,
      selicMetaDate: latestMeta ? brToIso(latestMeta.data) : null,
      cdiAnualizado: latestCdi ? latestCdi.annualPct : null,
      cdiDate: latestCdi ? latestCdi.date : null,
      ipca12m: latestIpca ? latestIpca.accum12mPct : null,
      ipcaDate: latestIpca ? latestIpca.date : null,
      ptaxVenda: latestPtax ? latestPtax.value : null,
      ptaxDate: latestPtax ? latestPtax.date : null,
      cdiSeries,
      selicSeries,
      ipcaSeries,
      ptaxSeries,
      source: "Banco Central do Brasil — API SGS (Séries 432, 12, 11, 433 e 1)",
      fetchedAt: new Date().toISOString(),
    };

    fs.writeFileSync(cacheFile, JSON.stringify(result), "utf-8");
    recordCacheMeta(db, {
      cache_key: "bcb_sgs",
      source_name: result.source,
      source_url: `${BCB_BASE_URL}.432/dados`,
      last_data_date: result.cdiDate || result.selicMetaDate,
      row_count: cdiSeries.length + ipcaSeries.length + ptaxSeries.length,
      status: "ok",
    });

    memoryMacro = result;
    memoryLoadedAt = now;
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logEvent("warn", "bcb", "Erro ao consultar BCB SGS, tentando cache local", { error: msg });
    if (fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, "utf-8")) as MacroIndicators;
      memoryMacro = cached;
      memoryLoadedAt = now;
      return cached;
    }
    recordCacheMeta(db, {
      cache_key: "bcb_sgs",
      source_name: "Banco Central do Brasil — API SGS",
      source_url: `${BCB_BASE_URL}.432/dados`,
      status: "error",
      error_message: msg,
    });
    throw new Error(`Indisponibilidade na API do Banco Central (SGS): ${msg}`);
  }
}
