import type { EconomicCalendarEvent, MarketIndicatorItem } from "../../types/finance.ts";
import { brl, num, pct } from "../../utils/formatters.ts";
import { getBcbMacroIndicators } from "./bcbService.ts";
import { verifyInternetAndRealtime } from "./realtimeService.ts";
import { getTesouroOffers } from "./tesouroService.ts";

export interface MarketIndicatorsSummary {
  indicators: MarketIndicatorItem[];
  calendar: EconomicCalendarEvent[];
  fetchedAt: string;
}

function buildOfficialCalendar(): EconomicCalendarEvent[] {
  const now = new Date();
  const year = now.getUTCFullYear();
  const todayIso = now.toISOString().slice(0, 10);

  // Datas recorrentes de referência institucional (Copom BCB, IBGE IPCA, Tesouro Nacional)
  const rawEvents: Array<{
    date: string;
    event: string;
    institution: string;
    impact: "Alto" | "Médio" | "Informativo";
    frequency: string;
    originalUrl: string;
  }> = [
    {
      date: `${year}-03-19`,
      event: "Reunião do Copom — Decisão da Taxa Selic Meta",
      institution: "Banco Central do Brasil (Copom)",
      impact: "Alto",
      frequency: "A cada 45 dias",
      originalUrl: "https://www.bcb.gov.br/controleinflacao/calendariocopom",
    },
    {
      date: `${year}-05-07`,
      event: "Reunião do Copom — Decisão da Taxa Selic Meta",
      institution: "Banco Central do Brasil (Copom)",
      impact: "Alto",
      frequency: "A cada 45 dias",
      originalUrl: "https://www.bcb.gov.br/controleinflacao/calendariocopom",
    },
    {
      date: `${year}-06-18`,
      event: "Reunião do Copom — Decisão da Taxa Selic Meta",
      institution: "Banco Central do Brasil (Copom)",
      impact: "Alto",
      frequency: "A cada 45 dias",
      originalUrl: "https://www.bcb.gov.br/controleinflacao/calendariocopom",
    },
    {
      date: `${year}-07-30`,
      event: "Reunião do Copom — Decisão da Taxa Selic Meta",
      institution: "Banco Central do Brasil (Copom)",
      impact: "Alto",
      frequency: "A cada 45 dias",
      originalUrl: "https://www.bcb.gov.br/controleinflacao/calendariocopom",
    },
    {
      date: `${year}-09-17`,
      event: "Reunião do Copom — Decisão da Taxa Selic Meta",
      institution: "Banco Central do Brasil (Copom)",
      impact: "Alto",
      frequency: "A cada 45 dias",
      originalUrl: "https://www.bcb.gov.br/controleinflacao/calendariocopom",
    },
    {
      date: `${year}-11-05`,
      event: "Reunião do Copom — Decisão da Taxa Selic Meta",
      institution: "Banco Central do Brasil (Copom)",
      impact: "Alto",
      frequency: "A cada 45 dias",
      originalUrl: "https://www.bcb.gov.br/controleinflacao/calendariocopom",
    },
    {
      date: `${year}-12-10`,
      event: "Reunião do Copom — Decisão da Taxa Selic Meta",
      institution: "Banco Central do Brasil (Copom)",
      impact: "Alto",
      frequency: "A cada 45 dias",
      originalUrl: "https://www.bcb.gov.br/controleinflacao/calendariocopom",
    },
    {
      date: `${year}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-10`,
      event: "Divulgação do IPCA Mensal Oficial",
      institution: "IBGE — Sistema Nacional de Índices de Preços",
      impact: "Alto",
      frequency: "Mensal",
      originalUrl: "https://www.ibge.gov.br/calendario-indicadores.html",
    },
    {
      date: todayIso,
      event: "Boletim Focus — Expectativas de Mercado (Selic, IPCA, PIB, Câmbio)",
      institution: "Banco Central do Brasil",
      impact: "Médio",
      frequency: "Semanal (segundas-feiras)",
      originalUrl: "https://www.bcb.gov.br/publicacoes/focus",
    },
    {
      date: todayIso,
      event: "Leilões e Preços Unitários (PU) do Tesouro Direto",
      institution: "Secretaria do Tesouro Nacional",
      impact: "Médio",
      frequency: "Diário em dias úteis",
      originalUrl: "https://www.tesourodireto.com.br/titulos/precos-e-taxas.htm",
    },
  ];

  return rawEvents
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((ev, idx) => ({
      id: `cal-${idx}-${ev.date}`,
      ...ev,
      freshness: "DADO DIÁRIO",
      status: ev.date < todayIso ? "Divulgado" : "Agendado",
    }));
}

export async function getMarketIndicatorsSummary(
  forceRefresh = false
): Promise<MarketIndicatorsSummary> {
  const fetchedAt = new Date().toISOString();
  const [macro, tesouro, realtime] = await Promise.all([
    getBcbMacroIndicators(forceRefresh).catch(() => null),
    getTesouroOffers(forceRefresh).catch(() => null),
    verifyInternetAndRealtime().catch(() => null),
  ]);

  const indicators: MarketIndicatorItem[] = [];

  indicators.push({
    id: "selic_meta",
    name: "Taxa Selic Meta",
    valueFormatted: pct(macro?.selicMeta),
    numericValue: macro?.selicMeta ?? null,
    unit: "% a.a.",
    source: "Banco Central do Brasil (SGS 432)",
    publishedAt: macro?.selicMetaDate ?? fetchedAt.slice(0, 10),
    updatedAt: macro?.fetchedAt ?? fetchedAt,
    fetchedAt,
    updateFrequency: "Por reunião do Copom (a cada 45 dias)",
    originalUrl: "https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/10?formato=json",
    freshness: "DADO DIÁRIO",
    status: macro?.selicMeta !== null && macro?.selicMeta !== undefined ? "Atualizado" : "Indisponível",
  });

  indicators.push({
    id: "cdi_anual",
    name: "Taxa CDI (DI-Over Anualizada)",
    valueFormatted: pct(macro?.cdiAnualizado),
    numericValue: macro?.cdiAnualizado ?? null,
    unit: "% a.a.",
    source: "Banco Central / B3 (SGS 12)",
    publishedAt: macro?.cdiDate ?? fetchedAt.slice(0, 10),
    updatedAt: macro?.fetchedAt ?? fetchedAt,
    fetchedAt,
    updateFrequency: "Diária em dias úteis (D+1)",
    originalUrl: "https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados/ultimos/10?formato=json",
    freshness: "DADO DIÁRIO",
    status: macro?.cdiAnualizado !== null && macro?.cdiAnualizado !== undefined ? "Atualizado" : "Indisponível",
  });

  indicators.push({
    id: "ipca_12m",
    name: "IPCA Acumulado 12 Meses",
    valueFormatted: pct(macro?.ipca12m),
    numericValue: macro?.ipca12m ?? null,
    unit: "% a.a.",
    source: "IBGE / BCB SGS 433",
    publishedAt: macro?.ipcaDate ?? fetchedAt.slice(0, 10),
    updatedAt: macro?.fetchedAt ?? fetchedAt,
    fetchedAt,
    updateFrequency: "Mensal (divulgação ~dia 10)",
    originalUrl: "https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados/ultimos/12?formato=json",
    freshness: "DADO COM DEFASAGEM",
    status: macro?.ipca12m !== null && macro?.ipca12m !== undefined ? "Atualizado" : "Indisponível",
  });

  indicators.push({
    id: "ptax_intraday",
    name: "Dólar PTAX (Boletim Intraday BCB)",
    valueFormatted:
      realtime?.ptaxIntraday?.venda !== null && realtime?.ptaxIntraday?.venda !== undefined
        ? `R$ ${num(realtime.ptaxIntraday.venda, 4)}`
        : brl(macro?.ptaxVenda),
    numericValue: realtime?.ptaxIntraday?.venda ?? macro?.ptaxVenda ?? null,
    unit: "BRL/USD",
    source: "Banco Central Olinda PTAX",
    publishedAt: realtime?.ptaxIntraday?.dataHora ?? macro?.ptaxDate ?? fetchedAt.slice(0, 10),
    updatedAt: realtime?.checkedAt ?? fetchedAt,
    fetchedAt,
    updateFrequency: "4 prévias intradiárias (10h, 11h, 12h, 13h)",
    originalUrl: "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/",
    freshness: realtime?.ptaxIntraday?.venda ? "DADO INTRADIÁRIO" : "DADO DIÁRIO",
    status:
      realtime?.ptaxIntraday?.venda || macro?.ptaxVenda ? "Atualizado" : "Indisponível",
  });

  const bestPref = tesouro?.offers
    ?.filter((o) => o.tipoTitulo === "Tesouro Prefixado" && o.taxaCompraManha !== null)
    .sort((a, b) => (b.taxaCompraManha ?? 0) - (a.taxaCompraManha ?? 0))[0];

  if (bestPref) {
    indicators.push({
      id: "tesouro_pref_max",
      name: `Tesouro Prefixado ${bestPref.dataVencimento.slice(0, 4)} (Maior Taxa)`,
      valueFormatted: bestPref.taxaFormatada,
      numericValue: bestPref.taxaCompraManha,
      unit: "% a.a.",
      source: "Tesouro Transparente (CKAN)",
      publishedAt: tesouro?.latestDate ?? bestPref.dataBase,
      updatedAt: tesouro?.fetchedAt ?? fetchedAt,
      fetchedAt,
      updateFrequency: "Diária em dias úteis",
      originalUrl: "https://www.tesourotransparente.gov.br/ckan/dataset/taxas-dos-titulos-ofertados-pelo-tesouro-direto",
      freshness: tesouro?.usingStaleCache ? "DADO COM DEFASAGEM" : "DADO DIÁRIO",
      status: tesouro?.usingStaleCache ? "Cache local" : "Atualizado",
    });
  }

  const bestIpca = tesouro?.offers
    ?.filter((o) => o.tipoTitulo === "Tesouro IPCA+" && o.taxaCompraManha !== null)
    .sort((a, b) => (b.taxaCompraManha ?? 0) - (a.taxaCompraManha ?? 0))[0];

  if (bestIpca) {
    indicators.push({
      id: "tesouro_ipca_max",
      name: `Tesouro IPCA+ ${bestIpca.dataVencimento.slice(0, 4)} (Maior Juro Real)`,
      valueFormatted: bestIpca.taxaFormatada,
      numericValue: bestIpca.taxaCompraManha,
      unit: "IPCA + % a.a.",
      source: "Tesouro Transparente (CKAN)",
      publishedAt: tesouro?.latestDate ?? bestIpca.dataBase,
      updatedAt: tesouro?.fetchedAt ?? fetchedAt,
      fetchedAt,
      updateFrequency: "Diária em dias úteis",
      originalUrl: "https://www.tesourotransparente.gov.br/ckan/dataset/taxas-dos-titulos-ofertados-pelo-tesouro-direto",
      freshness: tesouro?.usingStaleCache ? "DADO COM DEFASAGEM" : "DADO DIÁRIO",
      status: tesouro?.usingStaleCache ? "Cache local" : "Atualizado",
    });
  }

  return {
    indicators,
    calendar: buildOfficialCalendar(),
    fetchedAt,
  };
}
