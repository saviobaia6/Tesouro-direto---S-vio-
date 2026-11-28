import { GoogleGenAI, Type } from "@google/genai";
import type {
  DailyMarketBulletin,
  MacroIndicators,
  MarketNewsItem,
  MarketPublicationItem,
  NewsAiAnalysisResult,
  PortfolioAsset,
  TesouroTitleOffer,
} from "../../types/finance.ts";

export class AiConfigurationError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.status = status;
  }
}

export function assertAiConfigured(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw new AiConfigurationError(
      "Chave GEMINI_API_KEY não configurada nos Secrets do ambiente. Configure a chave para habilitar o leitor inteligente e o CHAT SAVIO.",
      503
    );
  }
  return apiKey;
}

function getAiClient(): GoogleGenAI {
  const apiKey = assertAiConfigured();
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

const SAVIO_AI_MODEL = "gemini-4-hydrogen";

function sanitizeContextLine(text: string, maxLen = 280): string {
  return text.replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLen);
}

function buildContextSnapshot(params: {
  macro: MacroIndicators | null;
  offers: TesouroTitleOffer[];
  news: MarketNewsItem[];
  publications?: MarketPublicationItem[];
  assets?: PortfolioAsset[];
}): string {
  const macroBlock = params.macro
    ? `Selic Meta: ${params.macro.selicMeta ?? "N/D"}% (ref ${params.macro.selicMetaDate ?? "N/D"}), CDI anualizado: ${params.macro.cdiAnualizado ?? "N/D"}% (ref ${params.macro.cdiDate ?? "N/D"}), IPCA 12m: ${params.macro.ipca12m ?? "N/D"}% (ref ${params.macro.ipcaDate ?? "N/D"}), PTAX Venda: R$ ${params.macro.ptaxVenda ?? "N/D"} (ref ${params.macro.ptaxDate ?? "N/D"}).`
    : "Indicadores BCB indisponíveis no momento.";

  const offersBlock = params.offers
    .slice(0, 12)
    .map(
      (o) =>
        `- ${o.tipoTitulo} | Venc: ${o.dataVencimento} | Taxa: ${o.taxaFormatada} | PU Compra: R$ ${o.puCompraManha ?? "N/D"}`
    )
    .join("\n");

  const newsBlock = params.news
    .slice(0, 10)
    .map(
      (n) =>
        `- [${n.source} | ${n.publishedAt.slice(0, 10)} | Tópicos: ${n.topics.join(", ")}] ${sanitizeContextLine(n.title, 180)} — ${sanitizeContextLine(n.summary, 200)} (Link: ${n.originalUrl})`
    )
    .join("\n");

  const pubsBlock = (params.publications ?? [])
    .slice(0, 6)
    .map(
      (p) =>
        `- [${p.publisher} | ${p.publishedAt.slice(0, 10)}] ${sanitizeContextLine(p.title, 160)} (${p.originalUrl})`
    )
    .join("\n");

  const portfolioBlock =
    params.assets && params.assets.length > 0
      ? params.assets
          .slice(0, 20)
          .map(
            (a) =>
              `- ${a.name} | Classe: ${a.category} | Indexador: ${a.indexer} | Taxa: ${a.contracted_rate} | Aplicado: R$ ${a.invested_amount.toFixed(2)} | Venc: ${a.maturity_date ?? "Liquidez"}`
          )
          .join("\n")
      : "Carteira privada não fornecida ou vazia.";

  return `
=== INDICADORES OFICIAIS (BCB SGS) ===
${macroBlock}

=== TÍTULOS VIGENTES DO TESOURO DIRETO ===
${offersBlock || "Sem ofertas carregadas."}

=== NOTÍCIAS FINANCEIRAS RECENTES (RESUMOS E FONTES) ===
${newsBlock || "Sem notícias carregadas."}

=== PUBLICAÇÕES E RELATÓRIOS ===
${pubsBlock || "Sem publicações carregadas."}

=== CARTEIRA DO USUÁRIO ===
${portfolioBlock}
`.trim();
}

export async function analyzeNewsWithAi(params: {
  news: MarketNewsItem[];
  macro: MacroIndicators | null;
  offers: TesouroTitleOffer[];
  assets: PortfolioAsset[];
  focusQuestion?: string;
}): Promise<NewsAiAnalysisResult> {
  const ai = getAiClient();
  const snapshot = buildContextSnapshot({
    macro: params.macro,
    offers: params.offers,
    news: params.news,
    assets: params.assets,
  });

  const response = await ai.models.generateContent({
    model: SAVIO_AI_MODEL,
    contents: `${snapshot}\n\nTarefa: Analise as notícias e os indicadores acima.${
      params.focusQuestion ? ` Foco específico: ${sanitizeContextLine(params.focusQuestion, 300)}` : ""
    }`,
    config: {
      systemInstruction:
        "Você é o analista macroeconômico do SAVIO CDI. Regras obrigatórias: (1) Responda em português do Brasil claro; (2) Separe rigorosamente FATOS PUBLICADOS (com fonte e data), INTERPRETAÇÕES e CENÁRIOS HIPOTÉTICOS; (3) Nunca substitua cálculos financeiros nem invente taxas, PUs ou notícias fora do contexto fornecido; (4) Explique possíveis impactos sobre Tesouro Selic, Tesouro Prefixado, Tesouro IPCA+, Marcação a Mercado, Preços dos Títulos e Rentabilidade até o vencimento, relacionando com os ativos reais da carteira quando existirem; (5) Nunca trate previsões como certezas.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          facts: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Fatos objetivos publicados nas fontes oficiais e notícias com atribuição.",
          },
          interpretations: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Interpretações técnicas de mercado baseadas nos fatos.",
          },
          hypotheticalScenarios: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "Cenários hipotéticos condicionais (sem certeza absoluta).",
          },
          portfolioImpacts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                modality: { type: Type.STRING },
                effect: { type: Type.STRING },
                explanation: { type: Type.STRING },
              },
            },
          },
          sourcesUsed: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
      },
    },
  });

  const rawText = (response.text ?? "{}").trim();
  const parsed = JSON.parse(rawText) as Omit<NewsAiAnalysisResult, "generatedAt">;
  return {
    facts: Array.isArray(parsed.facts) ? parsed.facts : [],
    interpretations: Array.isArray(parsed.interpretations) ? parsed.interpretations : [],
    hypotheticalScenarios: Array.isArray(parsed.hypotheticalScenarios)
      ? parsed.hypotheticalScenarios
      : [],
    portfolioImpacts: Array.isArray(parsed.portfolioImpacts) ? parsed.portfolioImpacts : [],
    sourcesUsed: Array.isArray(parsed.sourcesUsed) ? parsed.sourcesUsed : [],
    generatedAt: new Date().toISOString(),
  };
}

export async function generateDailyBulletinWithAi(params: {
  macro: MacroIndicators | null;
  offers: TesouroTitleOffer[];
  news: MarketNewsItem[];
  publications: MarketPublicationItem[];
  assets: PortfolioAsset[];
}): Promise<DailyMarketBulletin> {
  const ai = getAiClient();
  const snapshot = buildContextSnapshot(params);
  const generatedAt = new Date().toISOString();
  const closingRef =
    params.offers[0]?.dataBase ||
    params.macro?.cdiDate ||
    generatedAt.slice(0, 10);

  const response = await ai.models.generateContent({
    model: SAVIO_AI_MODEL,
    contents: `${snapshot}\n\nGere o BOLETIM DIÁRIO SAVIO INVESTIMENTOS usando exclusivamente os dados verificáveis acima.`,
    config: {
      systemInstruction:
        "Você gera o BOLETIM DIÁRIO SAVIO INVESTIMENTOS em português do Brasil. Não invente números, taxas ou datas. Deixe claro quando uma afirmação é cenário condicional e mantenha as 10 seções objetivas, técnicas e rastreáveis.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          cenarioEconomico: { type: Type.STRING },
          selic: { type: Type.STRING },
          cdi: { type: Type.STRING },
          ipca: { type: Type.STRING },
          taxasTitulosPublicos: { type: Type.STRING },
          noticiasRelevantes: { type: Type.ARRAY, items: { type: Type.STRING } },
          publicacoesRecentes: { type: Type.ARRAY, items: { type: Type.STRING } },
          impactosCarteira: { type: Type.STRING },
          oportunidadesIdentificadas: { type: Type.ARRAY, items: { type: Type.STRING } },
          pontosDeAtencao: { type: Type.ARRAY, items: { type: Type.STRING } },
          sourcesUsed: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
      },
    },
  });

  const parsed = JSON.parse((response.text ?? "{}").trim()) as {
    cenarioEconomico?: string;
    selic?: string;
    cdi?: string;
    ipca?: string;
    taxasTitulosPublicos?: string;
    noticiasRelevantes?: string[];
    publicacoesRecentes?: string[];
    impactosCarteira?: string;
    oportunidadesIdentificadas?: string[];
    pontosDeAtencao?: string[];
    sourcesUsed?: string[];
  };

  return {
    title: "BOLETIM DIÁRIO SAVIO INVESTIMENTOS",
    closingReference: `Dados de fechamento até ${closingRef} · Gerado em ${generatedAt}`,
    generatedAt,
    sections: {
      cenarioEconomico: parsed.cenarioEconomico || "Resumo indisponível.",
      selic: parsed.selic || `Selic Meta: ${params.macro?.selicMeta ?? "N/D"}%`,
      cdi: parsed.cdi || `CDI: ${params.macro?.cdiAnualizado ?? "N/D"}%`,
      ipca: parsed.ipca || `IPCA 12m: ${params.macro?.ipca12m ?? "N/D"}%`,
      taxasTitulosPublicos: parsed.taxasTitulosPublicos || "Sem taxas consolidadas.",
      noticiasRelevantes: parsed.noticiasRelevantes ?? [],
      publicacoesRecentes: parsed.publicacoesRecentes ?? [],
      impactosCarteira: parsed.impactosCarteira || "Sem posição privada autenticada.",
      oportunidadesIdentificadas: parsed.oportunidadesIdentificadas ?? [],
      pontosDeAtencao: parsed.pontosDeAtencao ?? [],
    },
    sourcesUsed: parsed.sourcesUsed ?? ["Banco Central do Brasil", "Tesouro Transparente"],
  };
}

export async function askSavioChat(params: {
  question: string;
  history: Array<{ role: "user" | "model"; text: string }>;
  macro: MacroIndicators | null;
  offers: TesouroTitleOffer[];
  news: MarketNewsItem[];
  publications: MarketPublicationItem[];
  assets: PortfolioAsset[];
}): Promise<{
  answer: string;
  sourcesUsed: string[];
  disclaimer: string;
  generatedAt: string;
}> {
  const ai = getAiClient();
  const snapshot = buildContextSnapshot(params);

  const historyText = params.history
    .slice(-6)
    .map((m) => `${m.role === "user" ? "Usuário" : "CHAT SAVIO"}: ${sanitizeContextLine(m.text, 500)}`)
    .join("\n");

  const response = await ai.models.generateContent({
    model: SAVIO_AI_MODEL,
    contents: `${snapshot}\n\n${historyText ? `=== HISTÓRICO RECENTE ===\n${historyText}\n\n` : ""}=== PERGUNTA DO INVESTIDOR ===\n${sanitizeContextLine(params.question, 600)}`,
    config: {
      systemInstruction:
        "Você é o CHAT SAVIO da plataforma SAVIO CDI / SAVIO INVESTIMENTOS. Regras: (1) Responda apenas com base nos dados oficiais, notícias, publicações e carteira fornecidos no contexto; (2) Cite explicitamente as fontes e datas-base utilizadas; (3) Separe fatos publicados, interpretações e cenários hipotéticos — jamais transforme projeções em certezas nem dê recomendação financeira personalizada garantida; (4) Para cálculos tributários exatos, oriente sempre conferir o Simulador Tributário e o motor de cálculo oficial da plataforma.",
    },
  });

  const sourcesUsed = Array.from(
    new Set([
      "Banco Central (BCB SGS)",
      "Tesouro Transparente",
      ...params.news.slice(0, 5).map((n) => n.source),
    ])
  );

  return {
    answer:
      response.text?.trim() ||
      "Não foi possível formular uma resposta a partir dos dados disponíveis.",
    sourcesUsed,
    disclaimer:
      "Conteúdo informativo baseado em fontes oficiais e notícias recentes. Cenários futuros são hipotéticos e não constituem recomendação garantida de investimento.",
    generatedAt: new Date().toISOString(),
  };
}
