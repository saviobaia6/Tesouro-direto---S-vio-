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
