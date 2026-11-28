import crypto from "crypto";
import type { DataFreshnessType, MarketPublicationItem } from "../../types/finance.ts";
import { getAllSettings, getDb, recordCacheMeta } from "../db.ts";
import { logEvent } from "../logger.ts";
import { fetchWithRetry } from "./httpClient.ts";
import { sanitizeHttpUrl, stripHtmlAndDecode } from "./marketNewsService.ts";

interface PublicationFeedConfig {
  id: string;
  publisher: string;
  category: MarketPublicationItem["category"];
  url: string;
  frequency: string;
  freshness: DataFreshnessType;
}

const PUBLICATION_FEEDS: PublicationFeedConfig[] = [
  {
    id: "bcb_copom_atas",
    publisher: "Banco Central do Brasil — Copom",
    category: "Relatórios",
    url: "https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/atasCopom",
    frequency: "A cada reunião do Copom (45 dias)",
    freshness: "DADO COM DEFASAGEM",
  },
  {
    id: "bcb_relatorio_inflacao",
    publisher: "Banco Central — Relatório de Inflação",
    category: "Relatórios",
    url: "https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/relatorioInflacao",
    frequency: "Trimestral",
    freshness: "DADO COM DEFASAGEM",
  },
  {
    id: "b3_bora_investir",
    publisher: "B3 Educação — Bora Investir",
    category: "Revistas digitais",
    url: "https://borainvestir.b3.com.br/feed/",
    frequency: "Diária / Semanal",
    freshness: "DADO DIÁRIO",
  },
];

// Referências oficiais permanentes (sem copiar conteúdo de terceiros; apenas ficha bibliográfica e link oficial)
function getOfficialReferenceCatalog(fetchedAt: string): MarketPublicationItem[] {
  return [
    {
      id: "ref-tesouro-transparente",
      category: "Publicações",
      title: "Portal Tesouro Transparente — Relatórios de Dívida Pública e Taxas Oficiais",
      publisher: "Secretaria do Tesouro Nacional",
      publishedAt: fetchedAt.slice(0, 10),
      updatedAt: fetchedAt,
      fetchedAt,
      updateFrequency: "Diária / Mensal",
      originalUrl: "https://www.tesourotransparente.gov.br/",
      summary:
        "Portal oficial de dados abertos e relatórios mensais da Dívida Pública Federal (DPF) e estoque do Tesouro Direto.",
      freshness: "DADO DIÁRIO",
      status: "Atualizado",
    },
    {
      id: "ref-anbima-ima",
      category: "Análises de mercado",
      title: "ANBIMA — Índices de Mercado (IMA-B, IRF-M, IMA-S) e Curvas de Juros",
      publisher: "ANBIMA",
      publishedAt: fetchedAt.slice(0, 10),
      updatedAt: fetchedAt,
      fetchedAt,
      updateFrequency: "Diária em dias úteis",
      originalUrl: "https://www.anbima.com.br/pt_br/informar/tabela-de-indicadores.htm",
      summary:
        "Indicadores oficiais de referência da renda fixa brasileira (IMA-B para títulos indexados ao IPCA, IRF-M para prefixados e IMA-S para pós-fixados Selic).",
      freshness: "DADO DIÁRIO",
      status: "Atualizado",
    },
    {
      id: "ref-cvm-estudos",
      category: "Publicações",
      title: "CVM — Portal Dados Abertos e Caderno de Educação Financeira",
      publisher: "Comissão de Valores Mobiliários (CVM)",
      publishedAt: fetchedAt.slice(0, 10),
      updatedAt: fetchedAt,
      fetchedAt,
      updateFrequency: "Diária / Periódica",
      originalUrl: "https://dados.cvm.gov.br/",
      summary:
        "Acesso direto às bases cadastrais de fundos de investimento, informes diários e materiais educativos da autarquia reguladora.",
      freshness: "DADO COM DEFASAGEM",
      status: "Atualizado",
    },
    {
      id: "ref-bcb-focus",
      category: "Relatórios",
      title: "Relatório Focus — Estatísticas e Expectativas de Mercado",
      publisher: "Banco Central do Brasil",
      publishedAt: fetchedAt.slice(0, 10),
      updatedAt: fetchedAt,
      fetchedAt,
      updateFrequency: "Semanal (segundas-feiras)",
      originalUrl: "https://www.bcb.gov.br/publicacoes/focus",
      summary:
        "Consolidação semanal das medianas de projeções do mercado para IPCA, Selic, PIB e câmbio coletadas pelo Banco Central.",
      freshness: "DADO COM DEFASAGEM",
      status: "Atualizado",
    },
  ];
}

function parsePubFeed(xml: string, cfg: PublicationFeedConfig, fetchedAt: string): MarketPublicationItem[] {
  const blocks = xml.match(/<(item|entry)\b[\s\S]*?<\/\1>/gi) ?? [];
  const out: MarketPublicationItem[] = [];
  for (const block of blocks.slice(0, 8)) {
    const titleMatch = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkTag = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const atomHref = block.match(/<link[^>]+href=["']([^"']+)["']/i);
    const descMatch =
      block.match(/<description[^>]*>([\s\S]*?)<\/description>/i) ||
      block.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
    const dateMatch =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) ||
      block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i);

    const title = stripHtmlAndDecode(titleMatch?.[1] ?? "");
    const url = sanitizeHttpUrl(stripHtmlAndDecode(linkTag?.[1] ?? atomHref?.[1] ?? ""));
    if (!title || !url) continue;

    const rawSum = stripHtmlAndDecode(descMatch?.[1] ?? "");
    const summary =
      rawSum.length > 220 ? `${rawSum.slice(0, 217).trimEnd()}...` : rawSum || "Publicação oficial disponível no link de origem.";

    const dt = dateMatch?.[1] ? new Date(stripHtmlAndDecode(dateMatch[1])) : null;
    const publishedAt = dt && !Number.isNaN(dt.getTime()) ? dt.toISOString() : fetchedAt;
    const id = crypto.createHash("sha256").update(`${cfg.id}:${url}`).digest("hex").slice(0, 16);

    out.push({
      id,
      category: cfg.category,
      title,
      publisher: cfg.publisher,
      publishedAt,
      updatedAt: publishedAt,
      fetchedAt,
      updateFrequency: cfg.frequency,
      originalUrl: url,
      summary,
      freshness: cfg.freshness,
      status: "Atualizado",
    });
  }
  return out;
}

export interface PublicationsResponse {
  items: MarketPublicationItem[];
  fetchedAt: string;
}

let memoryPubCache: { data: PublicationsResponse; timestampMs: number } | null = null;

export async function getMarketPublications(options?: {
  forceRefresh?: boolean;
  category?: string;
}): Promise<PublicationsResponse> {
  const db = getDb();
  const settings = getAllSettings(db);
  const ttlMinutes = Math.min(
    Math.max(5, Number(settings.cache_ttl_minutes ?? 30) || 30),
    1440
  );
  const ttlMs = ttlMinutes * 60_000;
  const now = Date.now();

  let baseData: PublicationsResponse | null = null;
  if (!options?.forceRefresh && memoryPubCache && now - memoryPubCache.timestampMs < ttlMs) {
    baseData = memoryPubCache.data;
  }

  if (!baseData) {
    const fetchedAt = new Date().toISOString();
    const collected: MarketPublicationItem[] = [...getOfficialReferenceCatalog(fetchedAt)];

    await Promise.all(
      PUBLICATION_FEEDS.map(async (cfg) => {
        try {
          const res = await fetchWithRetry(cfg.url, "publications", {
            timeoutMs: 10_000,
            maxRetries: 1,
          });
          if (!res.ok) return;
          const xml = await res.text();
          collected.push(...parsePubFeed(xml, cfg, fetchedAt));
        } catch (err) {
          logEvent("warn", "publications", `Feed institucional indisponível: ${cfg.publisher}`, {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })
    );

    collected.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    baseData = { items: collected, fetchedAt };
    memoryPubCache = { data: baseData, timestampMs: now };

    recordCacheMeta(db, {
      cache_key: "market_publications",
      source_name: "Publicações & Revistas (BCB, B3, ANBIMA, CVM, Tesouro)",
      source_url: "https://www.bcb.gov.br/publicacoes",
      last_data_date: fetchedAt.slice(0, 10),
      row_count: collected.length,
      status: "ok",
    });
  }

  const items =
    options?.category && options.category !== "Todas"
      ? baseData.items.filter((i) => i.category === options.category)
      : baseData.items;

  return {
    items,
    fetchedAt: baseData.fetchedAt,
  };
}
