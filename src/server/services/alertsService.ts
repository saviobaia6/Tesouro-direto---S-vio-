import type Database from "better-sqlite3";
import type {
  MarketNewsItem,
  PortfolioAsset,
  SmartAlertRule,
  TesouroTitleOffer,
  TriggeredAlert,
} from "../../types/finance.ts";
import { diffCalendarDays } from "../finance/taxAndCustody.ts";

export function evaluateSmartAlerts(params: {
  db: Database.Database;
  userId?: number | null;
  offers: TesouroTitleOffer[];
  selicMeta: number | null;
  ipca12m: number | null;
  cdiAnual: number | null;
  assets: PortfolioAsset[];
  news: MarketNewsItem[];
}): { rules: SmartAlertRule[]; triggered: TriggeredAlert[] } {
  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);

  const rules: SmartAlertRule[] = params.userId
    ? (params.db
        .prepare("SELECT * FROM alert_rules WHERE user_id = ? ORDER BY id DESC")
        .all(params.userId) as SmartAlertRule[])
    : [];

  // Limites padrão quando o usuário ainda não personalizou regras
  const effectiveRules: Array<{
    id?: number;
    name: string;
    rule_type: SmartAlertRule["rule_type"];
    threshold_value: number;
  }> =
    rules.length > 0
      ? rules.filter((r) => r.enabled === 1)
      : [
          {
            name: "Tesouro Prefixado acima do patamar de referência",
            rule_type: "TESOURO_PRE_TAXA",
            threshold_value: 13.0,
          },
          {
            name: "Tesouro IPCA+ acima de IPCA + 6,50%",
            rule_type: "TESOURO_IPCA_TAXA",
            threshold_value: 6.5,
          },
          {
            name: "IPCA 12m acima do teto da meta (4,50%)",
            rule_type: "IPCA_LIMITE",
            threshold_value: 4.5,
          },
          {
            name: "Vencimento de título nos próximos 90 dias",
            rule_type: "VENCIMENTO_PROXIMO",
            threshold_value: 90,
          },
        ];

  const triggered: TriggeredAlert[] = [];

  for (const rule of effectiveRules) {
    if (rule.rule_type === "TESOURO_PRE_TAXA") {
      const matches = params.offers.filter(
        (o) =>
          o.tipoTitulo.includes("Prefixado") &&
          o.taxaCompraManha !== null &&
          o.taxaCompraManha >= rule.threshold_value
      );
      if (matches.length > 0) {
        const top = matches.sort((a, b) => (b.taxaCompraManha ?? 0) - (a.taxaCompraManha ?? 0))[0];
        triggered.push({
          id: `alert-pre-${top.dataVencimento}`,
          ruleId: rule.id,
          severity: "Alta",
          title: `${rule.name}: ${top.tipoTitulo} (${top.taxaFormatada})`,
          detail: `Encontrados ${matches.length} título(s) prefixado(s) com taxa >= ${rule.threshold_value.toFixed(2)}% a.a. (vencimento ${top.dataVencimento}).`,
          source: "Tesouro Transparente",
          triggeredAt: nowIso,
        });
      }
    } else if (rule.rule_type === "TESOURO_IPCA_TAXA") {
      const matches = params.offers.filter(
        (o) =>
          o.indexador === "IPCA" &&
          o.taxaCompraManha !== null &&
          o.taxaCompraManha >= rule.threshold_value
      );
      if (matches.length > 0) {
        const top = matches.sort((a, b) => (b.taxaCompraManha ?? 0) - (a.taxaCompraManha ?? 0))[0];
        triggered.push({
          id: `alert-ipca-${top.dataVencimento}`,
          ruleId: rule.id,
          severity: "Alta",
          title: `${rule.name}: ${top.tipoTitulo} (${top.taxaFormatada})`,
          detail: `Taxa real ofertada de ${top.taxaFormatada}, superando seu gatilho de IPCA + ${rule.threshold_value.toFixed(2)}%.`,
          source: "Tesouro Transparente",
          triggeredAt: nowIso,
        });
      }
    } else if (rule.rule_type === "SELIC_MUDANCA" && params.selicMeta !== null) {
      if (params.selicMeta >= rule.threshold_value) {
        triggered.push({
          id: "alert-selic-level",
          ruleId: rule.id,
          severity: "Média",
          title: `Selic Meta em ${params.selicMeta.toFixed(2)}% a.a.`,
          detail: `A taxa Selic Meta vigente (${params.selicMeta.toFixed(2)}%) atingiu ou superou o patamar configurado de ${rule.threshold_value.toFixed(2)}%.`,
          source: "Banco Central SGS 432",
          triggeredAt: nowIso,
        });
      }
    } else if (rule.rule_type === "IPCA_LIMITE" && params.ipca12m !== null) {
      if (params.ipca12m >= rule.threshold_value) {
        triggered.push({
          id: "alert-ipca-12m",
          ruleId: rule.id,
          severity: "Média",
          title: `Inflação IPCA 12m em ${params.ipca12m.toFixed(2)}%`,
          detail: `O IPCA acumulado em 12 meses superou o limite monitorado de ${rule.threshold_value.toFixed(2)}% a.a.`,
          source: "IBGE / BCB SGS 433",
          triggeredAt: nowIso,
        });
      }
    } else if (rule.rule_type === "VENCIMENTO_PROXIMO") {
      for (const a of params.assets) {
        if (!a.maturity_date || a.maturity_date < todayIso) continue;
        const days = diffCalendarDays(todayIso, a.maturity_date);
        if (days <= rule.threshold_value) {
          triggered.push({
            id: `alert-mat-${a.id}`,
            ruleId: rule.id,
            severity: days <= 30 ? "Alta" : "Média",
            title: `Vencimento próximo: ${a.name} (${days} dias)`,
            detail: `O ativo em ${a.institution} vence em ${a.maturity_date}. Avalie reinvestimento antecipadamente.`,
            source: "Minha Carteira SQLite",
            triggeredAt: nowIso,
          });
        }
      }
    } else if (rule.rule_type === "NOTICIA_CARTEIRA" && params.assets.length > 0) {
      const assetTerms = params.assets.map((a) => `${a.name} ${a.indexer} ${a.category}`.toLowerCase());
      const relevantNews = params.news.filter((n) =>
        n.topics.some((t) => assetTerms.some((at) => at.includes(t.toLowerCase()) || t === "Taxa Selic" || t === "Tesouro Direto"))
      );
      if (relevantNews.length > 0) {
        triggered.push({
          id: `alert-news-${relevantNews[0].id}`,
          ruleId: rule.id,
          severity: "Informativa",
          title: `Notícia relevante para sua carteira: ${relevantNews[0].title}`,
          detail: `Fonte: ${relevantNews[0].source}. Tópicos: ${relevantNews[0].topics.join(", ")}.`,
          source: relevantNews[0].source,
          triggeredAt: nowIso,
        });
      }
    } else if (rule.rule_type === "OPORTUNIDADE_CDI" && params.cdiAnual !== null) {
      const preBeats = params.offers.find(
        (o) =>
          o.tipoTitulo === "Tesouro Prefixado" &&
          o.taxaCompraManha !== null &&
          o.taxaCompraManha >= params.cdiAnual! + rule.threshold_value
      );
      if (preBeats) {
        triggered.push({
          id: `alert-opp-${preBeats.dataVencimento}`,
          ruleId: rule.id,
          severity: "Informativa",
          title: `Oportunidade vs CDI: ${preBeats.tipoTitulo} (${preBeats.taxaFormatada})`,
          detail: `Taxa nominal supera o CDI vigente (${params.cdiAnual.toFixed(2)}%) em mais de ${rule.threshold_value.toFixed(2)} p.p.`,
          source: "Tesouro Transparente + BCB",
          triggeredAt: nowIso,
        });
      }
    }
  }

  // ── Alertas Inteligentes de Imposto de Renda e Taxas (Lotes Ativos) ───────
  // Verifica automaticamente se algum investimento está a menos de 15 dias de mudar
  // para uma alíquota menor na tabela regressiva de IR (22,5% -> 20%, 20% -> 17,5%, 17,5% -> 15%)
  // ou da isenção total de IOF (dia 30).
  let lotsToInspect: Array<{
    id: string;
    asset_name: string;
    application_date: string;
    category: string;
    remaining_principal: number;
  }> = [];

  if (params.userId) {
    try {
      const rows = params.db
        .prepare(
          `SELECT l.id, l.application_date, l.remaining_principal,
                  COALESCE(a.name, 'Ativo #' || l.asset_id) as asset_name,
                  COALESCE(a.category, 'Outros') as category
           FROM investment_lots l
           LEFT JOIN portfolio_assets a ON a.id = l.asset_id
           WHERE l.user_id = ? AND l.remaining_principal > 0`
        )
        .all(params.userId) as typeof lotsToInspect;
      lotsToInspect = rows;
    } catch {
      // Ignora erro se tabelas ainda não foram inicializadas
    }
  }

  // Fallback quando não há lotes isolados ou usuário anônimo em testes
  if (lotsToInspect.length === 0 && params.assets.length > 0) {
    lotsToInspect = params.assets.map((a) => ({
      id: `ASSET-${a.id}`,
      asset_name: a.name,
      application_date: a.application_date,
      category: a.category,
      remaining_principal: a.invested_amount,
    }));
  }

  for (const lot of lotsToInspect) {
    if (!lot.application_date) continue;
    const cat = (lot.category || "").toLowerCase();
    const isExempt =
      cat.includes("lci") || cat.includes("lca") || cat.includes("poupan") || cat.includes("fii");
    if (isExempt) continue;

    const daysElapsed = Math.max(0, diffCalendarDays(lot.application_date, todayIso));

    // Marcos de virada da tabela regressiva de IR oficial:
    // Dia 181: 22,5% -> 20,0%
    // Dia 361: 20,0% -> 17,5%
    // Dia 721: 17,5% -> 15,0% (mínima)
    const irMilestones = [
      { targetDay: 181, currentRate: "22,5%", nextRate: "20,0%", windowStart: 166 },
      { targetDay: 361, currentRate: "20,0%", nextRate: "17,5%", windowStart: 346 },
      { targetDay: 721, currentRate: "17,5%", nextRate: "15,0% (alíquota mínima)", windowStart: 706 },
    ];

    for (const m of irMilestones) {
      if (daysElapsed >= m.windowStart && daysElapsed < m.targetDay) {
        const daysLeft = m.targetDay - daysElapsed;
        const appDateObj = new Date(lot.application_date + "T00:00:00Z");
        appDateObj.setUTCDate(appDateObj.getUTCDate() + m.targetDay);
        const viradaDateStr = appDateObj.toISOString().slice(0, 10);

        triggered.push({
          id: `alert-ir-virada-${lot.id}-${m.targetDay}`,
          severity: "Alta",
          title: `Virada de IR em ${daysLeft} dia(s): ${lot.asset_name}`,
          detail: `Seu investimento (${lot.asset_name}) aplicado em ${lot.application_date} reduz a alíquota de IR de ${m.currentRate} para ${m.nextRate} em ${viradaDateStr}. Não resgate antes desta data para economizar no Imposto de Renda.`,
          source: "Tabela Regressiva de Renda Fixa (Receita Federal)",
          triggeredAt: nowIso,
        });
        break;
      }
    }

    // Virada do IOF regressivo (dia 30 zera o IOF)
    if (daysElapsed >= 15 && daysElapsed < 30) {
      const daysUntilIofZero = 30 - daysElapsed;
      const appDateObj = new Date(lot.application_date + "T00:00:00Z");
      appDateObj.setUTCDate(appDateObj.getUTCDate() + 30);
      const iofZeroDateStr = appDateObj.toISOString().slice(0, 10);

      triggered.push({
        id: `alert-iof-virada-${lot.id}`,
        severity: "Alta",
        title: `Isenção Total de IOF em ${daysUntilIofZero} dia(s): ${lot.asset_name}`,
        detail: `Faltam ${daysUntilIofZero} dia(s) para a isenção de 100% do IOF (em ${iofZeroDateStr}). Resgates antes de 30 dias sofrem cobrança de IOF regressivo de até 96% sobre o rendimento.`,
        source: "Tabela Regressiva de IOF (Receita Federal)",
        triggeredAt: nowIso,
      });
    }
  }

  // Verifica também impacto automático de notícias quando carteira possui ativos
  if (rules.length === 0 && params.assets.length > 0 && params.news.length > 0) {
    const first = params.news[0];
    triggered.push({
      id: `alert-auto-news-${first.id}`,
      severity: "Informativa",
      title: `Monitoramento de Notícias: ${first.title}`,
      detail: `Publicação recente (${first.source}) relacionada a ${first.topics.join(", ")}.`,
      source: first.source,
      triggeredAt: nowIso,
    });
  }

  return { rules, triggered };
}
