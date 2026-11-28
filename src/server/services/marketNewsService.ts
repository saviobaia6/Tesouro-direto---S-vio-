import crypto from "crypto";
import type { DataFreshnessType, MarketNewsItem, NewsTopicTag } from "../../types/finance.ts";
import { getAllSettings, getDb, recordCacheMeta } from "../db.ts";
import { logEvent } from "../logger.ts";
import { fetchWithRetry } from "./httpClient.ts";

interface RssSourceConfig {
  id: string;
  name: string;
  url: string;
  frequency: string;
  freshness: DataFreshnessType;
}

const RSS_SOURCES: RssSourceConfig[] = [
  {
    id: "bcb_noticias",
    name: "Banco Central do Brasil (Notícias)",
    url: "https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/noticias",
    frequency: "Atualização contínua (dias úteis)",
    freshness: "DADO INTRADIÁRIO",
  },
  {
    id: "agencia_brasil_economia",
    name: "Agência Brasil — Economia",
    url: "https://agenciabrasil.ebc.com.br/rss/economia/feed.xml",
    frequency: "Atualização contínua",
    freshness: "DADO INTRADIÁRIO",
  },
  {
    id: "infomoney",
    name: "InfoMoney",
    url: "https://www.infomoney.com.br/feed/",
    frequency: "Atualização intradiária (RSS)",
    freshness: "DADO INTRADIÁRIO",
  },
  {
    id: "seu_dinheiro",
    name: "Seu Dinheiro",
    url: "https://www.seudinheiro.com/feed/",
    frequency: "Atualização intradiária (RSS)",
    freshness: "DADO INTRADIÁRIO",
  },
  {
    id: "exame_invest",
    name: "Exame Invest",
    url: "https://exame.com/invest/feed/",
    frequency: "Atualização intradiária (RSS)",
    freshness: "DADO INTRADIÁRIO",
  },
];

const TOPIC_RULES: Array<{ tag: NewsTopicTag; keywords: string[] }> = [
  { tag: "Tesouro Direto", keywords: ["tesouro direto", "tesouro selic", "tesouro ipca", "tesouro prefixado", "título público", "títulos públicos", "tesouro nacional", "renda+", "educa+"] },
  { tag: "Taxa Selic", keywords: ["selic", "copom", "taxa básica", "juros básicos"] },
  { tag: "IPCA", keywords: ["ipca", "ipca-15", "índice de preços"] },
  { tag: "Inflação", keywords: ["inflação", "inflacionário", "carestia", "desinflação", "boletim focus"] },
  { tag: "CDI", keywords: ["cdi", "di ", "certificado de depósito", "cdb", "lci", "lca"] },
  { tag: "Política monetária", keywords: ["política monetária", "comitê de política", "ata do copom", "corte de juros", "alta de juros", "fed", "juros"] },
  { tag: "Banco Central", keywords: ["banco central", "bcb", "bc ", "galípolo", "campos neto", "ptax"] },
  { tag: "Fiscal", keywords: ["fiscal", "arcabouço", "meta fiscal", "orçamento", "receita federal", "gastos públicos", "tributo", "imposto"] },
  { tag: "Dívida pública", keywords: ["dívida pública", "dívida bruta", "leilão do tesouro", "ntn-b", "ltn", "lft"] },
  { tag: "Renda fixa", keywords: ["renda fixa", "debênture", "cri", "cra", "prefixado", "pós-fixado", "marcação a mercado"] },
  { tag: "Mercado de capitais", keywords: ["ibovespa", "b3", "cvm", "fundos", "mercado de capitais", "investidor", "bolsa"] },
];

export function stripHtmlAndDecode(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 31 && n < 65535 ? String.fromCharCode(n) : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

export function sanitizeHttpUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function classifyNewsTopics(text: string): NewsTopicTag[] {
  const lower = text.toLowerCase();
  const matched: NewsTopicTag[] = [];
  for (const rule of TOPIC_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      matched.push(rule.tag);
    }
  }
  return matched.length > 0 ? matched : ["Mercado de capitais"];
}

function extractTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, "i");
  const match = block.match(re);
  return match ? match[1] : "";
}

function extractLink(block: string): string {
  const std = extractTag(block, "link");
  if (std && std.trim()) return stripHtmlAndDecode(std);
  const atomHref = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i);
  return atomHref ? atomHref[1] : "";
}

export function parseRssOrAtomXml(
  xml: string,
  source: RssSourceConfig,
  fetchedAtIso: string
): MarketNewsItem[] {
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? [];
  const items: MarketNewsItem[] = [];

  for (const block of blocks.slice(0, 12)) {
    const title = stripHtmlAndDecode(extractTag(block, "title"));
    const link = sanitizeHttpUrl(extractLink(block));
    if (!title || !link) continue;

    const rawDesc =
      extractTag(block, "description") ||
      extractTag(block, "summary") ||
      extractTag(block, "content");
    const cleanSummary = stripHtmlAndDecode(rawDesc);
    // Respeita direitos autorais: apenas resumo curto original (<= 240 chars) + link original
    const summary =
      cleanSummary.length > 240
        ? `${cleanSummary.slice(0, 237).trimEnd()}...`
        : cleanSummary || "Resumo disponível no veículo oficial de origem.";

    const rawDate =
      stripHtmlAndDecode(extractTag(block, "pubDate")) ||
      stripHtmlAndDecode(extractTag(block, "updated")) ||
      stripHtmlAndDecode(extractTag(block, "dc:date"));
    const parsedDate = rawDate ? new Date(rawDate) : null;
    const publishedAt =
      parsedDate && !Number.isNaN(parsedDate.getTime())
        ? parsedDate.toISOString()
        : fetchedAtIso;

    const topics = classifyNewsTopics(`${title} ${summary}`);
    const id = crypto.createHash("sha256").update(`${source.id}:${link}`).digest("hex").slice(0, 16);

    items.push({
      id,
      title,
      source: source.name,
      publishedAt,
      updatedAt: publishedAt,
      fetchedAt: fetchedAtIso,
      updateFrequency: source.frequency,
      originalUrl: link,
      summary,
      topics,
      freshness: source.freshness,
      status: "Atualizado",
    });
  }

  return items;
}

export interface MarketNewsResponse {
  items: MarketNewsItem[];
  sourcesStatus: Array<{
    id: string;
    name: string;
    url: string;
    status: "Atualizado" | "Cache local" | "Indisponível";
    count: number;
    error?: string;
  }>;
  fetchedAt: string;
  cacheTtlMinutes: number;
}

let memoryNewsCache: { data: MarketNewsResponse; timestampMs: number } | null = null;

export async function getMarketNews(options?: {
  forceRefresh?: boolean;
  topic?: string;
  source?: string;
}): Promise<MarketNewsResponse> {
  const db = getDb();
  const settings = getAllSettings(db);
  const ttlMinutes = Math.min(
    Math.max(5, Number(settings.cache_ttl_minutes ?? 15) || 15),
    1440
  );
  const ttlMs = ttlMinutes * 60_000;
  const now = Date.now();

  let baseData: MarketNewsResponse | null = null;

  if (!options?.forceRefresh && memoryNewsCache && now - memoryNewsCache.timestampMs < ttlMs) {
    baseData = memoryNewsCache.data;
  } else if (!options?.forceRefresh) {
    const dbCache = db
      .prepare("SELECT payload_json, fetched_at FROM market_feed_cache WHERE cache_key = 'market_news'")
      .get() as { payload_json: string; fetched_at: string } | undefined;
    if (dbCache) {
      const age = now - new Date(dbCache.fetched_at).getTime();
      if (Number.isFinite(age) && age < ttlMs) {
        try {
          const parsed = JSON.parse(dbCache.payload_json) as MarketNewsResponse;
          parsed.items = parsed.items.map((it) => ({ ...it, status: "Cache local" }));
          baseData = parsed;
          memoryNewsCache = { data: parsed, timestampMs: new Date(dbCache.fetched_at).getTime() };
        } catch {
          // ignore corrupted cache
        }
      }
    }
  }

  if (!baseData) {
    const fetchedAt = new Date().toISOString();
    const collected: MarketNewsItem[] = [];
    const sourcesStatus: MarketNewsResponse["sourcesStatus"] = [];

    await Promise.all(
      RSS_SOURCES.map(async (src) => {
        try {
          const res = await fetchWithRetry(src.url, "market-news", {
            timeoutMs: 10_000,
            maxRetries: 1,
            headers: {
              Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
            },
          });
          if (!res.ok) {
            sourcesStatus.push({
              id: src.id,
              name: src.name,
              url: src.url,
              status: "Indisponível",
              count: 0,
              error: `HTTP ${res.status}`,
            });
            return;
          }
          const xml = await res.text();
          const parsedItems = parseRssOrAtomXml(xml, src, fetchedAt);
          collected.push(...parsedItems);
          sourcesStatus.push({
            id: src.id,
            name: src.name,
            url: src.url,
            status: parsedItems.length > 0 ? "Atualizado" : "Indisponível",
            count: parsedItems.length,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          logEvent("warn", "market-news", `Feed indisponível: ${src.name}`, { error: msg });
          sourcesStatus.push({
            id: src.id,
            name: src.name,
            url: src.url,
            status: "Indisponível",
            count: 0,
            error: msg,
          });
        }
      })
    );

    collected.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

    // Se todas as fontes falharem temporariamente, recorre ao último cache salvo no SQLite
    if (collected.length === 0) {
      const stale = db
        .prepare("SELECT payload_json FROM market_feed_cache WHERE cache_key = 'market_news'")
        .get() as { payload_json: string } | undefined;
      if (stale) {
        try {
          const parsed = JSON.parse(stale.payload_json) as MarketNewsResponse;
          parsed.items = parsed.items.map((it) => ({ ...it, status: "Cache local" }));
          baseData = parsed;
        } catch {
          // ignore
        }
      }
    }

    if (!baseData) {
      baseData = {
        items: collected,
        sourcesStatus,
        fetchedAt,
        cacheTtlMinutes: ttlMinutes,
      };
      db.prepare(
        `INSERT INTO market_feed_cache (cache_key, payload_json, fetched_at, ttl_seconds)
         VALUES ('market_news', ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           payload_json = excluded.payload_json,
           fetched_at = excluded.fetched_at,
           ttl_seconds = excluded.ttl_seconds`
      ).run(JSON.stringify(baseData), fetchedAt, ttlMinutes * 60);

      recordCacheMeta(db, {
        cache_key: "market_news_rss",
        source_name: "Central de Notícias (BCB / Agência Brasil / Feeds Financeiros)",
        source_url: "https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/noticias",
        last_data_date: fetchedAt.slice(0, 10),
        row_count: collected.length,
        status: collected.length > 0 ? "ok" : "error",
        error_message: collected.length === 0 ? "Nenhuma fonte RSS respondeu." : null,
      });

      memoryNewsCache = { data: baseData, timestampMs: now };
    }
  }

  let items = baseData.items;
  if (options?.topic && options.topic !== "Todos") {
    items = items.filter((it) => it.topics.includes(options.topic as NewsTopicTag));
  }
  if (options?.source && options.source !== "Todas") {
    items = items.filter((it) => it.source === options.source);
  }

  return {
    ...baseData,
    items,
  };
}
