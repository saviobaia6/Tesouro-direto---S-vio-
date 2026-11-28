import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { getDb } from "../src/server/db.ts";
import { evaluateSmartAlerts } from "../src/server/services/alertsService.ts";
import {
  classifyNewsTopics,
  parseRssOrAtomXml,
} from "../src/server/services/marketNewsService.ts";
import {
  AiConfigurationError,
  analyzeNewsWithAi,
  askSavioChat,
  generateDailyBulletinWithAi,
} from "../src/server/services/savioAiService.ts";
import type { MarketNewsItem, PortfolioAsset, TesouroTitleOffer } from "../src/types/finance.ts";

describe("Módulo 11 — Notícias RSS, Classificação, Alertas Inteligentes e SAVIO AI", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "savio-m11-test-"));

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("sanitiza XML RSS/Atom, remove scripts/HTML, limita resumo a 240 caracteres e descarta URLs inseguras", () => {
    const longDesc =
      "<p>Copom avalia <b>taxa Selic</b> e comportamento do IPCA com impacto em títulos do Tesouro Direto e renda fixa. </p><script>alert(1)</script>" +
      "Texto adicional longo para garantir que o truncamento de direitos autorais limite o resumo exibido ao usuário para no máximo duzentos e quarenta caracteres sem copiar artigos inteiros.";

    const xml = `
      <rss version="2.0"><channel>
        <item>
          <title>Copom mantem juros e Tesouro IPCA+ reage</title>
          <link>https://www.bcb.gov.br/noticias/copom-1</link>
          <description><![CDATA[${longDesc}]]></description>
          <pubDate>Tue, 10 Nov 2026 12:00:00 GMT</pubDate>
        </item>
        <item>
          <title>Item malicioso</title>
          <link>javascript:alert('xss')</link>
          <description>Deve ser descartado</description>
        </item>
      </channel></rss>
    `;

    const parsed = parseRssOrAtomXml(
      xml,
      {
        id: "bcb_noticias",
        name: "Banco Central do Brasil",
        url: "https://www.bcb.gov.br/api/feed/sitebcb/sitefeeds/noticias",
        frequency: "Contínua",
        freshness: "DADO INTRADIÁRIO",
      },
      "2026-11-10T12:05:00.000Z"
    );

    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].originalUrl, "https://www.bcb.gov.br/noticias/copom-1");
    assert.ok(parsed[0].summary.length <= 240);
    assert.equal(parsed[0].summary.includes("<script>"), false);
    assert.equal(parsed[0].summary.includes("<b>"), false);
    assert.ok(parsed[0].topics.includes("Taxa Selic"));
    assert.ok(parsed[0].topics.includes("IPCA"));
    assert.ok(parsed[0].topics.includes("Tesouro Direto"));
  });

  it("classifica corretamente todas as 11 categorias temáticas de mercado", () => {
    assert.ok(classifyNewsTopics("Tesouro Selic e NTN-B").includes("Tesouro Direto"));
    assert.ok(classifyNewsTopics("Decisão do Copom sobre Taxa Selic").includes("Taxa Selic"));
    assert.ok(classifyNewsTopics("Pressão inflacionária no Boletim Focus").includes("Inflação"));
    assert.ok(classifyNewsTopics("IPCA-15 sobe acima do esperado").includes("IPCA"));
    assert.ok(classifyNewsTopics("CDB rendendo 110% do CDI").includes("CDI"));
    assert.ok(classifyNewsTopics("Ata de política monetária").includes("Política monetária"));
    assert.ok(classifyNewsTopics("Comunicado do Banco Central").includes("Banco Central"));
    assert.ok(classifyNewsTopics("Novo arcabouço fiscal e orçamento").includes("Fiscal"));
    assert.ok(classifyNewsTopics("Leilão de dívida pública LFT").includes("Dívida pública"));
    assert.ok(classifyNewsTopics("Marcação a mercado na renda fixa").includes("Renda fixa"));
    assert.ok(classifyNewsTopics("B3 e CVM ampliam regras").includes("Mercado de capitais"));
  });

  it("avalia alertas inteligentes determinísticos (taxas, Selic/IPCA, vencimento próximo e notícias na carteira)", () => {
    const db = getDb(path.join(tmpDir, "alerts.db"));
    const tomorrow = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);

    const offers: TesouroTitleOffer[] = [
      {
        tipoTitulo: "Tesouro Prefixado",
        dataVencimento: "2028-01-01",
        dataBase: "2026-11-28",
        taxaCompraManha: 13.5,
        taxaVendaManha: 13.62,
        puCompraManha: 850,
        puVendaManha: 845,
        puBaseManha: 845,
        indexador: "PRE",
        prazoDiasCorridos: 400,
        prazoDiasUteis: 276,
        prazoAnos: 1.1,
        taxaFormatada: "13,50% a.a.",
      },
      {
        tipoTitulo: "Tesouro IPCA+",
        dataVencimento: "2035-05-15",
        dataBase: "2026-11-28",
        taxaCompraManha: 6.8,
        taxaVendaManha: 6.92,
        puCompraManha: 2200,
        puVendaManha: 2180,
        puBaseManha: 2180,
        indexador: "IPCA",
        prazoDiasCorridos: 3090,
        prazoDiasUteis: 2133,
        prazoAnos: 8.46,
        taxaFormatada: "IPCA + 6,80%",
      },
    ];

    const assets: PortfolioAsset[] = [
      {
        id: 1,
        name: "Tesouro IPCA+ 2035",
        category: "Tesouro Direto",
        institution: "Corretora",
        invested_amount: 10000,
        application_date: "2025-01-01",
        contracted_rate: "IPCA + 6,50%",
        rate_value: 6.5,
        indexer: "IPCA",
        maturity_date: tomorrow,
        quantity: 4,
        notes: "",
        created_at: "2025-01-01",
        updated_at: "2025-01-01",
      },
    ];

    const news: MarketNewsItem[] = [
      {
        id: "n1",
        title: "Tesouro IPCA+ registra alta demanda",
        source: "Banco Central",
        publishedAt: "2026-11-28T10:00:00Z",
        updatedAt: "2026-11-28T10:00:00Z",
        fetchedAt: "2026-11-28T10:05:00Z",
        updateFrequency: "Diária",
        originalUrl: "https://www.bcb.gov.br",
        summary: "Resumo",
        topics: ["Tesouro Direto", "IPCA"],
        freshness: "DADO INTRADIÁRIO",
        status: "Atualizado",
      },
    ];

    const result = evaluateSmartAlerts({
      db,
      userId: null,
      offers,
      selicMeta: 11.25,
      ipca12m: 4.8,
      cdiAnual: 11.15,
      assets,
      news,
    });

    assert.ok(result.triggered.some((t) => t.id.startsWith("alert-pre-")));
    assert.ok(result.triggered.some((t) => t.id.startsWith("alert-ipca-")));
    assert.ok(result.triggered.some((t) => t.id === "alert-ipca-12m"));
    assert.ok(result.triggered.some((t) => t.id === "alert-mat-1"));
    assert.ok(result.triggered.some((t) => t.id.startsWith("alert-auto-news-")));
    db.close();
  });

  it("recusa chamadas de IA com AiConfigurationError(503) quando GEMINI_API_KEY não está configurada", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      await assert.rejects(
        () =>
          analyzeNewsWithAi({
            news: [],
            macro: null,
            offers: [],
            assets: [],
          }),
        (err: unknown) => err instanceof AiConfigurationError && err.status === 503
      );

      await assert.rejects(
        () =>
          generateDailyBulletinWithAi({
            macro: null,
            offers: [],
            news: [],
            publications: [],
            assets: [],
          }),
        (err: unknown) => err instanceof AiConfigurationError && err.status === 503
      );

      await assert.rejects(
        () =>
          askSavioChat({
            question: "Como funciona a Selic?",
            history: [],
            macro: null,
            offers: [],
            news: [],
            publications: [],
            assets: [],
          }),
        (err: unknown) => err instanceof AiConfigurationError && err.status === 503
      );
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });
});
