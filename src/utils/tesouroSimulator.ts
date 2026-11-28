import Decimal from "decimal.js";
import {
  calculateB3CustodyRule,
  calculateLotTax,
  classifyTesouroModality,
  diffCalendarDays,
  estimateBusinessDays,
  resolveEffectiveAnnualRate,
  roundMoney,
  roundRate,
} from "../server/finance/taxAndCustody.ts";
import type { LotTaxBreakdown, TesouroTitleOffer } from "../types/finance.ts";

export type RedemptionHorizon = "1d" | "90d" | "180d" | "365d" | "vencimento";

export const REDEMPTION_HORIZONS: Array<{
  id: RedemptionHorizon;
  label: string;
  shortLabel: string;
  daysHint: string;
}> = [
  { id: "1d", label: "1 Dia", shortLabel: "1 Dia", daysHint: "1 dia (IOF 96%)" },
  { id: "90d", label: "3 Meses (90d)", shortLabel: "3 Meses", daysHint: "90 dias" },
  { id: "180d", label: "6 Meses (180d)", shortLabel: "6 Meses", daysHint: "180 dias" },
  { id: "365d", label: "1 Ano (365d)", shortLabel: "1 Ano", daysHint: "365 dias" },
  { id: "vencimento", label: "No Vencimento", shortLabel: "Vencimento", daysHint: "Até o vencimento" },
];

export interface OfferHorizonSimulation {
  offerKey: string;
  horizon: RedemptionHorizon;
  amountApplied: number;
  effectiveAnnualRatePct: number;
  effectiveDays: number;
  businessDays: number;
  maturityDays: number;
  isEarlyRedemption: boolean;
  grossValue: number;
  grossProfit: number;
  iofRatePct: number;
  iofAmount: number;
  irRatePct: number;
  irAmount: number;
  custodyFee: number;
  custodyAnnualRatePct: number;
  custodyDescription: string;
  totalCosts: number;
  netValue: number;
  netProfit: number;
  netReturnPct: number;
  realNetValue: number;
  realReturnPct: number;
  realAnnualizedPct: number;
  iofAlert: string | null;
  lotBreakdown: LotTaxBreakdown;
}

export function getOfferKey(offer: Pick<TesouroTitleOffer, "tipoTitulo" | "dataVencimento">): string {
  return `${offer.tipoTitulo}||${offer.dataVencimento}`;
}

export function simulateOfferAtHorizon(params: {
  offer: TesouroTitleOffer;
  amount: number;
  horizon: RedemptionHorizon;
  selicAnnualPct: number;
  ipcaAnnualPct: number;
}): OfferHorizonSimulation {
  const { offer, horizon, selicAnnualPct, ipcaAnnualPct } = params;
  const amountApplied = Math.max(0, Number.isFinite(params.amount) ? params.amount : 0);
  const todayIso = offer.dataBase || new Date().toISOString().slice(0, 10);
  const maturityDays = Math.max(
    1,
    offer.prazoDiasCorridos || diffCalendarDays(todayIso, offer.dataVencimento)
  );

  const requestedDays =
    horizon === "1d"
      ? 1
      : horizon === "90d"
        ? 90
        : horizon === "180d"
          ? 180
          : horizon === "365d"
            ? 365
            : maturityDays;

  const effectiveDays = Math.min(requestedDays, maturityDays);
  const isEarlyRedemption = horizon !== "vencimento" && effectiveDays < maturityDays;
  const businessDays =
    horizon === "1d"
      ? 1
      : horizon === "vencimento" && offer.prazoDiasUteis > 0
        ? offer.prazoDiasUteis
        : estimateBusinessDays(effectiveDays);
  const years = effectiveDays / 365;

  const effectiveAnnualRatePct = resolveEffectiveAnnualRate(
    offer.tipoTitulo,
    offer.taxaCompraManha ?? 0,
    selicAnnualPct,
    ipcaAnnualPct
  );

  const annualDecimal = Math.max(-0.99, effectiveAnnualRatePct / 100);
  const factor = Math.pow(1 + annualDecimal, businessDays / 252);
  const grossD = new Decimal(amountApplied).times(factor);
  const avgBalance = new Decimal(amountApplied).plus(grossD).div(2).toNumber();

  const custody = calculateB3CustodyRule(offer.tipoTitulo, avgBalance, years, isEarlyRedemption);

  const lotBreakdown = calculateLotTax(
    {
      id: `SIM-${offer.dataVencimento}`,
      assetId: 0,
      applicationDate: todayIso,
      principal: amountApplied,
      currentGrossValue: grossD.toNumber(),
      accumulatedProfit: grossD.minus(amountApplied).toNumber(),
    },
    {
      calendarDaysOverride: effectiveDays,
      custodyAmount: custody.feeAmount,
    }
  );

  const grossValue = roundMoney(grossD);
  const grossProfit = roundMoney(grossD.minus(amountApplied));
  const netValue = lotBreakdown.netValue;
  const netProfit = roundMoney(new Decimal(netValue).minus(amountApplied));
  const netReturnPct =
    amountApplied > 0 ? roundRate(new Decimal(netProfit).div(amountApplied).times(100), 2) : 0;

  const inflFactor = Math.pow(1 + Math.max(-0.5, ipcaAnnualPct / 100), years);
  const realNetValue = inflFactor > 0 ? roundMoney(new Decimal(netValue).div(inflFactor)) : netValue;
  const realReturnPct =
    amountApplied > 0 && inflFactor > 0
      ? roundRate(
          new Decimal(netValue).div(amountApplied).div(inflFactor).minus(1).times(100),
          2
        )
      : 0;
  const realAnnualizedPct =
    years > 0 && amountApplied > 0 && netValue > 0 && inflFactor > 0
      ? roundRate((Math.pow(netValue / amountApplied / inflFactor, 1 / years) - 1) * 100, 2)
      : 0;

  const iofAlert =
    effectiveDays < 30 && amountApplied > 0
      ? effectiveDays === 1
        ? "IOF de 96% sobre o rendimento no 1º dia"
        : `IOF regressivo de ${lotBreakdown.iofRate}% sobre o rendimento (${effectiveDays} dias < 30d)`
      : null;

  return {
    offerKey: getOfferKey(offer),
    horizon,
    amountApplied: roundMoney(amountApplied),
    effectiveAnnualRatePct: roundRate(effectiveAnnualRatePct, 2),
    effectiveDays,
    businessDays,
    maturityDays,
    isEarlyRedemption,
    grossValue,
    grossProfit,
    iofRatePct: lotBreakdown.iofRate,
    iofAmount: lotBreakdown.iofAmount,
    irRatePct: lotBreakdown.irRate,
    irAmount: lotBreakdown.irAmount,
    custodyFee: lotBreakdown.custodyAmount,
    custodyAnnualRatePct: custody.annualRateAppliedPct,
    custodyDescription: custody.description,
    totalCosts: lotBreakdown.totalTaxAndCustody,
    netValue,
    netProfit,
    netReturnPct,
    realNetValue,
    realReturnPct,
    realAnnualizedPct,
    iofAlert,
    lotBreakdown,
  };
}

export type SemaphoreTone = "emerald" | "amber" | "blue" | "purple";

export interface OfferSemaphoreBadge {
  tone: SemaphoreTone;
  badgeText: string;
  goalLabel: string;
  mtmWarning: string | null;
}

export function resolveOfferSemaphore(params: {
  offer: TesouroTitleOffer;
  horizon: RedemptionHorizon;
  isLongTermFilter: boolean;
  isTopNetAbsolute: boolean;
  isTopRealReturn: boolean;
}): OfferSemaphoreBadge {
  const { offer, horizon, isLongTermFilter, isTopNetAbsolute, isTopRealReturn } = params;
  const meta = classifyTesouroModality(offer.tipoTitulo);
  const isSelic = meta.modality === "SELIC";
  const isIpca = meta.modality === "IPCA" || meta.modality === "IPCA_JUROS";
  const isPre = meta.modality === "PREFIXADO" || meta.modality === "PREFIXADO_JUROS";
  const isRendaEduca = meta.modality === "RENDA_MAIS" || meta.modality === "EDUCA_MAIS";
  const isEarlyHorizon = horizon !== "vencimento";

  const mtmWarning =
    !isSelic && isEarlyHorizon
      ? "Risco de Marcação a Mercado: pode haver perda se resgatado antes do vencimento"
      : !isSelic
        ? "Sujeito à marcação a mercado caso decida resgatar antes do vencimento."
        : null;

  // Regra 1: Em horizontes antecipados (1 Dia a 1 Ano), Tesouro Selic é Verde Esmeralda e os demais são Âmbar
  if (isEarlyHorizon) {
    if (isSelic) {
      return {
        tone: "emerald",
        badgeText: "Melhor Escolha para Resgate Antecipado - Sem Risco de Perda",
        goalLabel: "Ideal para Reserva / Liquidez Diária",
        mtmWarning: null,
      };
    }

    const goalLabel = isIpca
      ? "Proteção contra Inflação"
      : isPre
        ? "Taxa Travada"
        : isRendaEduca
          ? "Renda Futura"
          : "Objetivo Específico";

    return {
      tone: "amber",
      badgeText: "Risco de Marcação a Mercado: pode haver perda se resgatado antes do vencimento",
      goalLabel,
      mtmWarning,
    };
  }

  // Regra 2: No Vencimento ou Longo Prazo
  if (isTopNetAbsolute) {
    return {
      tone: "purple",
      badgeText: "Maior Retorno Líquido em R$ para o Valor Simulado",
      goalLabel: isPre ? "Taxa Travada" : isIpca ? "Proteção contra Inflação" : isRendaEduca ? "Renda Futura" : "Reserva",
      mtmWarning,
    };
  }

  if (isTopRealReturn && (horizon === "vencimento" || isLongTermFilter)) {
    return {
      tone: "blue",
      badgeText: "Maior Retorno Real Acima da Inflação",
      goalLabel: isIpca ? "Proteção contra Inflação" : "Ganho Real Líquido",
      mtmWarning,
    };
  }

  if (isSelic) {
    return {
      tone: "emerald",
      badgeText: "Ideal para Reserva / Liquidez Diária",
      goalLabel: "Ideal para Reserva / Liquidez Diária",
      mtmWarning: null,
    };
  }

  if (isIpca) {
    return {
      tone: "blue",
      badgeText: "Proteção contra Inflação",
      goalLabel: "Proteção contra Inflação",
      mtmWarning,
    };
  }

  if (isPre) {
    return {
      tone: "purple",
      badgeText: "Taxa Travada",
      goalLabel: "Taxa Travada",
      mtmWarning,
    };
  }

  return {
    tone: "amber",
    badgeText: isRendaEduca ? "Renda Futura" : "Título Público Federal",
    goalLabel: isRendaEduca ? "Renda Futura" : "Renda Fixa Pública",
    mtmWarning,
  };
}
