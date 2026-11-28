import Decimal from "decimal.js";
import type {
  ComparatorAssetInput,
  ComparatorResultItem,
  InvestmentLot,
  LotTaxBreakdown,
  MtmAnalysisResult,
  MtmScenarioRow,
  PortfolioLotValuation,
  SimulationInput,
  SimulationResult,
  SimulationStep,
  TesouroHistoryPoint,
} from "../../types/finance.ts";

// Precisão monetária padronizada: 20 dígitos significativos, arredondamento comercial (HALF_UP)
Decimal.set({
  precision: 20,
  rounding: Decimal.ROUND_HALF_UP,
});

export const MONETARY_PRECISION_DOC =
  "Precisão decimal arbitrária (Decimal.js, 20 dígitos, ROUND_HALF_UP): valores em BRL arredondados em 2 casas decimais na consolidação; taxas percentuais em 2 ou 4 casas; quantidades de títulos em 6 casas decimais.";

export function roundMoney(val: Decimal.Value): number {
  return new Decimal(val).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

export function roundRate(val: Decimal.Value, decimals = 2): number {
  return new Decimal(val).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
}

export function roundQty(val: Decimal.Value): number {
  return new Decimal(val).toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toNumber();
}

// Decreto nº 6.306/2007 — Tabela Regressiva de IOF (dias 1 a 29; isento >= 30 dias)
const IOF_TABLE = [
  96, 93, 90, 86, 83, 80, 76, 73, 70, 66,
  63, 60, 56, 53, 50, 46, 43, 40, 36, 33,
  30, 26, 23, 20, 16, 13, 10, 6, 3,
];

export function getIofRate(calendarDays: number): number {
  const days = Math.floor(calendarDays);
  if (days <= 0) return 0.96;
  if (days >= 30) return 0;
  return IOF_TABLE[days - 1] / 100;
}

// Lei nº 11.033/2004 — Tabela Regressiva de Imposto de Renda Renda Fixa
export function getRegressiveIrRate(calendarDays: number): number {
  const days = Math.max(0, Math.floor(calendarDays));
  if (days <= 180) return 0.225;
  if (days <= 360) return 0.2;
  if (days <= 720) return 0.175;
  return 0.15;
}

export function isValidIsoDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function diffCalendarDays(startIso: string, endIso: string): number {
  const sStr = startIso.slice(0, 10);
  const eStr = endIso.slice(0, 10);
  if (!isValidIsoDate(sStr) || !isValidIsoDate(eStr)) return 0;
  const start = new Date(`${sStr}T00:00:00Z`).getTime();
  const end = new Date(`${eStr}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.max(0, Math.round((end - start) / 86_400_000));
}

export function estimateBusinessDays(calendarDays: number): number {
  return Math.max(1, Math.round((Math.max(0, calendarDays) * 252) / 365));
}

export function addMonthsIso(startIso: string, months: number): string {
  const [y, m, d] = startIso.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, d));
  return dt.toISOString().slice(0, 10);
}

/**
 * Classifica a modalidade oficial do Tesouro Direto entre os 7 tipos disponíveis.
 */
export function classifyTesouroModality(tipoTitulo: string): {
  modality:
    | "SELIC"
    | "PREFIXADO"
    | "PREFIXADO_JUROS"
    | "IPCA"
    | "IPCA_JUROS"
    | "RENDA_MAIS"
    | "EDUCA_MAIS"
    | "OUTRO";
  hasSemiannualCoupon: boolean;
  hasAmortizationPhase: boolean;
  semiannualCouponRateDecimal: number;
} {
  const lower = tipoTitulo.toLowerCase();
  const hasCoupon = lower.includes("juros semestrais") || lower.includes("com juros");
  if (lower.includes("selic")) {
    return {
      modality: "SELIC",
      hasSemiannualCoupon: false,
      hasAmortizationPhase: false,
      semiannualCouponRateDecimal: 0,
    };
  }
  if (lower.includes("renda+")) {
    return {
      modality: "RENDA_MAIS",
      hasSemiannualCoupon: false,
      hasAmortizationPhase: true,
      semiannualCouponRateDecimal: 0,
    };
  }
  if (lower.includes("educa+")) {
    return {
      modality: "EDUCA_MAIS",
      hasSemiannualCoupon: false,
      hasAmortizationPhase: true,
      semiannualCouponRateDecimal: 0,
    };
  }
  if (lower.includes("ipca") || lower.includes("igpm")) {
    return {
      modality: hasCoupon ? "IPCA_JUROS" : "IPCA",
      hasSemiannualCoupon: hasCoupon,
      hasAmortizationPhase: false,
      // Cupom real padrão NTN-B: 6,00% a.a. -> (1,06)^0.5 - 1 ≈ 2,9563% ao semestre
      semiannualCouponRateDecimal: hasCoupon ? Math.pow(1.06, 0.5) - 1 : 0,
    };
  }
  if (lower.includes("prefixado")) {
    return {
      modality: hasCoupon ? "PREFIXADO_JUROS" : "PREFIXADO",
      hasSemiannualCoupon: hasCoupon,
      hasAmortizationPhase: false,
      // Cupom nominal padrão NTN-F: 10,00% a.a. -> (1,10)^0.5 - 1 ≈ 4,8809% ao semestre
      semiannualCouponRateDecimal: hasCoupon ? Math.pow(1.1, 0.5) - 1 : 0,
    };
  }
  return {
    modality: "OUTRO",
    hasSemiannualCoupon: false,
    hasAmortizationPhase: false,
    semiannualCouponRateDecimal: 0,
  };
}

/**
 * Calcula a taxa efetiva anual bruta conforme o tipo de título do Tesouro Direto.
 */
export function resolveEffectiveAnnualRate(
  tipoTitulo: string,
  taxaContratadaPct: number,
  selicAnualPct: number,
  inflacaoAnualPct: number
): number {
  const lower = tipoTitulo.toLowerCase();
  if (lower.includes("selic")) {
    return new Decimal(1)
      .plus(new Decimal(selicAnualPct).div(100))
      .times(new Decimal(1).plus(new Decimal(taxaContratadaPct).div(100)))
      .minus(1)
      .times(100)
      .toNumber();
  }
  if (
    lower.includes("ipca") ||
    lower.includes("igpm") ||
    lower.includes("renda+") ||
    lower.includes("educa+")
  ) {
    return new Decimal(1)
      .plus(new Decimal(inflacaoAnualPct).div(100))
      .times(new Decimal(1).plus(new Decimal(taxaContratadaPct).div(100)))
      .minus(1)
      .times(100)
      .toNumber();
  }
  return taxaContratadaPct;
}

export interface B3CustodyRuleResult {
  feeAmount: number;
  annualRateAppliedPct: number;
  description: string;
  ruleSource: string;
  ruleVersion: string;
  consultedAt: string;
}

/**
 * Regras vigentes de custódia da B3 para Tesouro Direto:
 * - Tesouro Selic: isento até R$ 10.000,00 de estoque; 0,20% a.a. apenas sobre o excedente.
 * - Tesouro RendA+ e Educa+: isentos no vencimento (até o teto de 6 salários mínimos/mês no RendA+ e 4 s.m. no Educa+);
 *   no resgate antecipado (após carência de 60 dias), alíquota escalonada:
 *   0,50% a.a. (<= 7 anos), 0,20% a.a. (> 7 e <= 14 anos), 0,10% a.a. (> 14 anos).
 * - Demais títulos (Prefixado, IPCA+, Juros Semestrais): 0,20% a.a. (0,10% semestral) sobre o saldo custodiado.
 * Fonte: B3 / Tesouro Direto — Tabela de Tarifas B3 vigente.
 */
export function calculateB3CustodyRule(
  tipoTitulo: string,
  averageBalance: number,
  years: number,
  earlyRedemption: boolean
): B3CustodyRuleResult {
  const lower = tipoTitulo.toLowerCase();
  const ruleSource = "B3 / Tesouro Direto — Regulamento de Taxa de Custódia";
  const ruleVersion = "2025.1";
  const consultedAt = "2026-11-28";

  if (years <= 0 || averageBalance <= 0) {
    return {
      feeAmount: 0,
      annualRateAppliedPct: 0,
      description: "Sem incidência de custódia para prazo ou saldo nulo.",
      ruleSource,
      ruleVersion,
      consultedAt,
    };
  }

  const bal = new Decimal(averageBalance);
  const yrs = new Decimal(years);

  if (lower.includes("selic")) {
    const excess = Decimal.max(0, bal.minus(10_000));
    const fee = excess.times(0.002).times(yrs);
    return {
      feeAmount: fee.toNumber(),
      annualRateAppliedPct: excess.gt(0) ? 0.2 : 0,
      description: excess.gt(0)
        ? "Tesouro Selic: isento até R$ 10.000,00; 0,20% a.a. aplicado apenas sobre o saldo excedente."
        : "Tesouro Selic: isento de taxa de custódia B3 (estoque até R$ 10.000,00).",
      ruleSource,
      ruleVersion,
      consultedAt,
    };
  }

  if (lower.includes("renda+") || lower.includes("educa+")) {
    if (!earlyRedemption) {
      return {
        feeAmount: 0,
        annualRateAppliedPct: 0,
        description: lower.includes("renda+")
          ? "Tesouro RendA+: isento de custódia B3 quando mantido até o vencimento (até 6 salários mínimos/mês de renda)."
          : "Tesouro Educa+: isento de custódia B3 quando mantido até o vencimento (até 4 salários mínimos/mês de renda).",
        ruleSource,
        ruleVersion,
        consultedAt,
      };
    }

    let rate = new Decimal(0.005);
    if (years > 14) {
      rate = new Decimal(0.001);
    } else if (years > 7) {
      rate = new Decimal(0.002);
    }
    const fee = bal.times(rate).times(yrs);
    return {
      feeAmount: fee.toNumber(),
      annualRateAppliedPct: rate.times(100).toNumber(),
      description: `Resgate antecipado RendA+/Educa+: alíquota B3 escalonada de ${rate.times(100).toFixed(2)}% a.a. sobre o resgate (observando carência inicial de 60 dias).`,
      ruleSource,
      ruleVersion,
      consultedAt,
    };
  }

  const fee = bal.times(0.002).times(yrs);
  return {
    feeAmount: fee.toNumber(),
    annualRateAppliedPct: 0.2,
    description: "Taxa padrão B3 de 0,20% a.a. (0,10% ao semestre) sobre o valor total custodiado.",
    ruleSource,
    ruleVersion,
    consultedAt,
  };
}

// ── Tributação Individual por Lote (IOF + IR + Custódia) ──────────────────────

export interface LotTaxOptions {
  redemptionDate?: string;
  calendarDaysOverride?: number;
  isExempt?: boolean;
  custodyAmount?: number;
}

export function calculateLotIof(
  lot: InvestmentLot,
  referenceDate?: string,
  calendarDaysOverride?: number,
  isExempt = false
): { calendarDays: number; iofRate: number; iofAmount: number } {
  const redDate = lot.redemptionDate || referenceDate || lot.applicationDate;
  const calendarDays =
    calendarDaysOverride !== undefined
      ? Math.max(0, Math.floor(calendarDaysOverride))
      : diffCalendarDays(lot.applicationDate, redDate);

  const principal = new Decimal(Math.max(0, lot.principal));
  const gross = new Decimal(Math.max(0, lot.currentGrossValue));
  const taxableProfit = Decimal.max(0, gross.minus(principal));

  if (isExempt || calendarDays >= 30 || taxableProfit.lte(0)) {
    return { calendarDays, iofRate: 0, iofAmount: 0 };
  }

  const iofRate = getIofRate(calendarDays);
  const iofAmount = taxableProfit.times(iofRate);
  return {
    calendarDays,
    iofRate,
    iofAmount: iofAmount.toNumber(),
  };
}

export function calculateLotIr(
  lot: InvestmentLot,
  iofAmount: number,
  referenceDate?: string,
  calendarDaysOverride?: number,
  isExempt = false
): { calendarDays: number; irRate: number; irAmount: number } {
  const redDate = lot.redemptionDate || referenceDate || lot.applicationDate;
  const calendarDays =
    calendarDaysOverride !== undefined
      ? Math.max(0, Math.floor(calendarDaysOverride))
      : diffCalendarDays(lot.applicationDate, redDate);

  const principal = new Decimal(Math.max(0, lot.principal));
  const gross = new Decimal(Math.max(0, lot.currentGrossValue));
  const profit = Decimal.max(0, gross.minus(principal));
  const netOfIofProfit = Decimal.max(0, profit.minus(Math.max(0, iofAmount)));

  if (isExempt || netOfIofProfit.lte(0)) {
    return { calendarDays, irRate: 0, irAmount: 0 };
  }

  const irRate = getRegressiveIrRate(calendarDays);
  const irAmount = netOfIofProfit.times(irRate);
  return {
    calendarDays,
    irRate,
    irAmount: irAmount.toNumber(),
  };
}

export function calculateLotTax(lot: InvestmentLot, options: LotTaxOptions = {}): LotTaxBreakdown {
  const redDate = lot.redemptionDate || options.redemptionDate || lot.applicationDate;
  const isExempt = Boolean(options.isExempt);
  const custodyAmount = Math.max(0, options.custodyAmount ?? 0);

  const principalD = new Decimal(Math.max(0, lot.principal));
  const grossD = new Decimal(Math.max(0, lot.currentGrossValue));
  const profitD = grossD.minus(principalD);
  const taxableProfitD = Decimal.max(0, profitD);

  const iof = calculateLotIof(lot, redDate, options.calendarDaysOverride, isExempt);
  const ir = calculateLotIr(lot, iof.iofAmount, redDate, options.calendarDaysOverride, isExempt);

  // Custódia é deduzida no resgate; limite para nunca tornar o líquido negativo
  const totalTaxD = new Decimal(iof.iofAmount).plus(ir.irAmount).plus(custodyAmount);
  const netD = Decimal.max(0, grossD.minus(totalTaxD));

  return {
    id: lot.id,
    assetId: lot.assetId,
    applicationDate: lot.applicationDate,
    redemptionDate: redDate,
    calendarDays: iof.calendarDays,
    principal: roundMoney(principalD),
    currentGrossValue: roundMoney(grossD),
    accumulatedProfit: roundMoney(taxableProfitD.gt(0) ? profitD : profitD),
    iofRate: roundRate(iof.iofRate * 100, 2),
    iofAmount: roundMoney(iof.iofAmount),
    irRate: roundRate(ir.irRate * 100, 2),
    irAmount: roundMoney(ir.irAmount),
    custodyAmount: roundMoney(custodyAmount),
    totalTaxAndCustody: roundMoney(totalTaxD),
    netValue: roundMoney(netD),
  };
}

export function calculatePortfolioTax(
  lots: InvestmentLot[],
  options: {
    redemptionDate?: string;
    isExempt?: boolean;
    custodyByLotId?: Record<string, number>;
    totalCustodyFee?: number;
  } = {}
): PortfolioLotValuation {
  const totalGrossSum = lots.reduce(
    (acc, l) => acc.plus(Math.max(0, l.currentGrossValue)),
    new Decimal(0)
  );

  const breakdowns: LotTaxBreakdown[] = lots.map((lot) => {
    let lotCustody = options.custodyByLotId?.[lot.id] ?? 0;
    if (
      lotCustody === 0 &&
      options.totalCustodyFee &&
      options.totalCustodyFee > 0 &&
      totalGrossSum.gt(0)
    ) {
      lotCustody = new Decimal(options.totalCustodyFee)
        .times(Math.max(0, lot.currentGrossValue))
        .div(totalGrossSum)
        .toNumber();
    }
    return calculateLotTax(lot, {
      redemptionDate: options.redemptionDate,
      isExempt: options.isExempt,
      custodyAmount: lotCustody,
    });
  });

  let sumPrincipal = new Decimal(0);
  let sumGross = new Decimal(0);
  let sumProfit = new Decimal(0);
  let sumIof = new Decimal(0);
  let sumIr = new Decimal(0);
  let sumCustody = new Decimal(0);
  let sumNet = new Decimal(0);

  for (const b of breakdowns) {
    sumPrincipal = sumPrincipal.plus(b.principal);
    sumGross = sumGross.plus(b.currentGrossValue);
    sumProfit = sumProfit.plus(b.accumulatedProfit);
    sumIof = sumIof.plus(b.iofAmount);
    sumIr = sumIr.plus(b.irAmount);
    sumCustody = sumCustody.plus(b.custodyAmount);
    sumNet = sumNet.plus(b.netValue);
  }

  return {
    totalPrincipal: roundMoney(sumPrincipal),
    totalGrossValue: roundMoney(sumGross),
    totalProfit: roundMoney(sumProfit),
    totalIof: roundMoney(sumIof),
    totalIr: roundMoney(sumIr),
    totalCustody: roundMoney(sumCustody),
    totalNetValue: roundMoney(sumNet),
    lots: breakdowns,
  };
}

export function calculatePortfolioNetValue(
  lots: InvestmentLot[],
  options: {
    redemptionDate?: string;
    isExempt?: boolean;
    custodyByLotId?: Record<string, number>;
    totalCustodyFee?: number;
  } = {}
): number {
  return calculatePortfolioTax(lots, options).totalNetValue;
}

/**
 * Baixa de lotes por critério FIFO/PEPS (Primeiro a Entrar, Primeiro a Sair),
 * preservando a tributação proporcional sobre o lucro de cada lote consumido.
 */
export function redeemLotsFifo(
  lots: InvestmentLot[],
  redeemGrossAmount: number,
  redemptionDate: string,
  options: { isExempt?: boolean } = {}
): {
  methodology: "FIFO (PEPS - Primeiro a Entrar, Primeiro a Sair)";
  requestedGrossAmount: number;
  redeemedGrossAmount: number;
  redeemedPrincipal: number;
  redeemedProfit: number;
  totalIof: number;
  totalIr: number;
  netProceeds: number;
  consumedLots: LotTaxBreakdown[];
  remainingLots: InvestmentLot[];
} {
  const ordered = [...lots]
    .filter((l) => l.currentGrossValue > 0)
    .sort((a, b) => {
      const cmp = a.applicationDate.localeCompare(b.applicationDate);
      return cmp !== 0 ? cmp : a.id.localeCompare(b.id);
    });

  let remainingToRedeem = new Decimal(Math.max(0, redeemGrossAmount));
  let redeemedGrossSum = new Decimal(0);
  let redeemedPrincipalSum = new Decimal(0);
  let redeemedProfitSum = new Decimal(0);
  let iofSum = new Decimal(0);
  let irSum = new Decimal(0);
  const consumedLots: LotTaxBreakdown[] = [];
  const remainingLots: InvestmentLot[] = [];

  for (const lot of ordered) {
    const lotGross = new Decimal(lot.currentGrossValue);
    const lotPrincipal = new Decimal(lot.principal);

    if (remainingToRedeem.lte(0)) {
      remainingLots.push({ ...lot });
      continue;
    }

    const takeGross = Decimal.min(lotGross, remainingToRedeem);
    const fraction = lotGross.gt(0) ? takeGross.div(lotGross) : new Decimal(0);
    const takePrincipal = lotPrincipal.times(fraction);
    const takeProfit = takeGross.minus(takePrincipal);

    const partialLot: InvestmentLot = {
      id: lot.id,
      assetId: lot.assetId,
      applicationDate: lot.applicationDate,
      principal: takePrincipal.toNumber(),
      currentGrossValue: takeGross.toNumber(),
      accumulatedProfit: takeProfit.toNumber(),
      redemptionDate,
    };

    const tax = calculateLotTax(partialLot, {
      redemptionDate,
      isExempt: options.isExempt,
    });

    consumedLots.push(tax);
    redeemedGrossSum = redeemedGrossSum.plus(takeGross);
    redeemedPrincipalSum = redeemedPrincipalSum.plus(takePrincipal);
    redeemedProfitSum = redeemedProfitSum.plus(Decimal.max(0, takeProfit));
    iofSum = iofSum.plus(tax.iofAmount);
    irSum = irSum.plus(tax.irAmount);

    const leftGross = lotGross.minus(takeGross);
    const leftPrincipal = Decimal.max(0, lotPrincipal.minus(takePrincipal));
    if (leftGross.gt(0.005)) {
      remainingLots.push({
        id: lot.id,
        assetId: lot.assetId,
        applicationDate: lot.applicationDate,
        principal: roundMoney(leftPrincipal),
        currentGrossValue: roundMoney(leftGross),
        accumulatedProfit: roundMoney(leftGross.minus(leftPrincipal)),
      });
    }

    remainingToRedeem = remainingToRedeem.minus(takeGross);
  }

  const netProceeds = Decimal.max(0, redeemedGrossSum.minus(iofSum).minus(irSum));

  return {
    methodology: "FIFO (PEPS - Primeiro a Entrar, Primeiro a Sair)",
    requestedGrossAmount: roundMoney(redeemGrossAmount),
    redeemedGrossAmount: roundMoney(redeemedGrossSum),
    redeemedPrincipal: roundMoney(redeemedPrincipalSum),
    redeemedProfit: roundMoney(redeemedProfitSum),
    totalIof: roundMoney(iofSum),
    totalIr: roundMoney(irSum),
    netProceeds: roundMoney(netProceeds),
    consumedLots,
    remainingLots,
  };
}

function shouldContributeInMonth(
  monthIndex: number,
  freq: SimulationInput["frequenciaAporte"]
): boolean {
  if (monthIndex <= 0 || freq === "unico") return false;
  if (freq === "mensal") return true;
  if (freq === "trimestral") return monthIndex % 3 === 0;
  if (freq === "semestral") return monthIndex % 6 === 0;
  if (freq === "anual") return monthIndex % 12 === 0;
  return false;
}

export function runInvestmentSimulation(input: SimulationInput): SimulationResult {
  const calendarDays = Math.max(1, diffCalendarDays(input.dataAplicacao, input.dataVencimento));
  const businessDays = estimateBusinessDays(calendarDays);
  const years = calendarDays / 365;
  const totalMonths = Math.max(1, Math.round(calendarDays / 30.4375));
  const bondMeta = classifyTesouroModality(input.tipoTitulo);

  const effectiveAnnualPct = resolveEffectiveAnnualRate(
    input.tipoTitulo,
    input.taxaContratadaPct,
    input.selicAnualPct,
    input.inflacaoAnualPct
  );
  const annualDecimal = Math.max(-0.99, effectiveAnnualPct / 100);
  const monthlyRate = new Decimal(Math.pow(1 + annualDecimal, 1 / 12) - 1);
  const monthlyInflation = new Decimal(
    Math.pow(1 + Math.max(-0.5, input.inflacaoAnualPct / 100), 1 / 12) - 1
  );
  const extraAnnualPct = Math.max(0, input.taxaAdicionalAnualPct ?? 0);
  const monthlyExtraFee = new Decimal(Math.pow(1 + extraAnnualPct / 100, 1 / 12) - 1);

  interface SimLotState {
    id: string;
    applicationDate: string;
    principal: Decimal;
    gross: Decimal;
  }

  const activeLots: SimLotState[] = [];
  if (input.valorInicial > 0) {
    activeLots.push({
      id: "LOTE-000",
      applicationDate: input.dataAplicacao,
      principal: new Decimal(input.valorInicial),
      gross: new Decimal(input.valorInicial),
    });
  }

  let totalInvestido = new Decimal(Math.max(0, input.valorInicial));
  let extraFeeTotal = new Decimal(0);
  let couponIrPaid = new Decimal(0);

  const serie: SimulationStep[] = [];

  for (let m = 1; m <= totalMonths; m++) {
    const stepDate = m === totalMonths ? input.dataVencimento : addMonthsIso(input.dataAplicacao, m);

    for (const lot of activeLots) {
      lot.gross = lot.gross.times(new Decimal(1).plus(monthlyRate));
      const feeLot = lot.gross.times(monthlyExtraFee);
      lot.gross = Decimal.max(0, lot.gross.minus(feeLot));
      extraFeeTotal = extraFeeTotal.plus(feeLot);

      // Títulos com Juros Semestrais sofrem tributação periódica de IR sobre o cupom pago semestralmente
      if (bondMeta.hasSemiannualCoupon && m % 6 === 0 && m < totalMonths) {
        const lotDaysAtCoupon = Math.max(1, diffCalendarDays(lot.applicationDate, stepDate));
        const lotProfit = Decimal.max(0, lot.gross.minus(lot.principal));
        if (lotProfit.gt(0)) {
          const couponGross = Decimal.min(
            lotProfit,
            lot.gross.times(bondMeta.semiannualCouponRateDecimal)
          );
          const irCouponRate = getRegressiveIrRate(lotDaysAtCoupon);
          const irCoupon = couponGross.times(irCouponRate);
          // Cupom líquido permanece como novo lote reinvestido ou reduz saldo por IR já retido na fonte
          lot.gross = Decimal.max(lot.principal, lot.gross.minus(irCoupon));
          couponIrPaid = couponIrPaid.plus(irCoupon);
        }
      }
    }

    // Novo lote individual para aporte recorrente (cada aporte com sua própria data de aplicação)
    if (
      m < totalMonths &&
      input.aporteMensal > 0 &&
      shouldContributeInMonth(m, input.frequenciaAporte)
    ) {
      const amt = new Decimal(input.aporteMensal);
      activeLots.push({
        id: `LOTE-${String(m).padStart(3, "0")}`,
        applicationDate: stepDate,
        principal: amt,
        gross: amt,
      });
      totalInvestido = totalInvestido.plus(amt);
    }

    const elapsedDays = Math.min(calendarDays, Math.round((m / totalMonths) * calendarDays));
    const elapsedYears = elapsedDays / 365;
    const saldoBrutoM = activeLots.reduce((acc, l) => acc.plus(l.gross), new Decimal(0));
    const avgBalM = totalInvestido.plus(saldoBrutoM).div(2).toNumber();
    const custodyAtM = calculateB3CustodyRule(
      input.tipoTitulo,
      avgBalM,
      elapsedYears,
      Boolean(input.resgateAntecipado)
    ).feeAmount;

    const lotInputsM: InvestmentLot[] = activeLots.map((l) => ({
      id: l.id,
      assetId: 0,
      applicationDate: l.applicationDate,
      principal: l.principal.toNumber(),
      currentGrossValue: l.gross.toNumber(),
      accumulatedProfit: l.gross.minus(l.principal).toNumber(),
      redemptionDate: stepDate,
    }));

    const lotTaxM = calculatePortfolioTax(lotInputsM, {
      redemptionDate: stepDate,
      totalCustodyFee: custodyAtM,
    });

    const netAtM = Decimal.max(0, new Decimal(lotTaxM.totalNetValue));
    const inflFactorM = new Decimal(1).plus(monthlyInflation).pow(m);
    const realNetM = netAtM.div(inflFactorM);

    serie.push({
      mes: m,
      data: stepDate,
      totalInvestido: roundMoney(totalInvestido),
      saldoBruto: roundMoney(saldoBrutoM),
      custodiaAcumulada: roundMoney(custodyAtM),
      irEstimado: roundMoney(new Decimal(lotTaxM.totalIr).plus(couponIrPaid)),
      iofEstimado: roundMoney(lotTaxM.totalIof),
      saldoLiquido: roundMoney(netAtM),
      ganhoRealLiquido: roundMoney(realNetM.minus(totalInvestido)),
    });
  }

  // Ajuste exato para fração residual de dias quando prazo < 30 dias
  if (calendarDays < 30 && activeLots.length > 0) {
    const exactFactor = new Decimal(Math.pow(1 + annualDecimal, businessDays / 252));
    const principal0 = new Decimal(Math.max(0, input.valorInicial));
    let gross0 = principal0.times(exactFactor);
    const fee0 = gross0.times(extraAnnualPct / 100).times(years);
    gross0 = Decimal.max(0, gross0.minus(fee0));
    activeLots.length = 0;
    activeLots.push({
      id: "LOTE-000",
      applicationDate: input.dataAplicacao,
      principal: principal0,
      gross: gross0,
    });
    totalInvestido = principal0;
    extraFeeTotal = fee0;
  }

  const saldoBrutoFinal = activeLots.reduce((acc, l) => acc.plus(l.gross), new Decimal(0));
  const averageBalance = totalInvestido.plus(saldoBrutoFinal).div(2).toNumber();
  const custody = calculateB3CustodyRule(
    input.tipoTitulo,
    averageBalance,
    years,
    Boolean(input.resgateAntecipado)
  );

  const finalLotInputs: InvestmentLot[] = activeLots.map((l) => ({
    id: l.id,
    assetId: 0,
    applicationDate: l.applicationDate,
    principal: l.principal.toNumber(),
    currentGrossValue: l.gross.toNumber(),
    accumulatedProfit: l.gross.minus(l.principal).toNumber(),
    redemptionDate: input.dataVencimento,
  }));

  const finalLotValuation = calculatePortfolioTax(finalLotInputs, {
    redemptionDate: input.dataVencimento,
    totalCustodyFee: custody.feeAmount,
  });

  const valorIOF = new Decimal(finalLotValuation.totalIof);
  const valorIR = new Decimal(finalLotValuation.totalIr).plus(couponIrPaid);
  const valorLiquidoFinal = Decimal.max(
    0,
    saldoBrutoFinal.minus(valorIOF).minus(finalLotValuation.totalIr).minus(custody.feeAmount)
  );

  const lucroBruto = saldoBrutoFinal.minus(totalInvestido);
  const rentabilidadeBrutaPct = totalInvestido.gt(0)
    ? lucroBruto.div(totalInvestido).times(100)
    : new Decimal(0);
  const rentabilidadeLiquidaReais = valorLiquidoFinal.minus(totalInvestido);
  const rentabilidadeLiquidaPct = totalInvestido.gt(0)
    ? rentabilidadeLiquidaReais.div(totalInvestido).times(100)
    : new Decimal(0);

  const inflacaoAcumuladaFactor = new Decimal(Math.pow(1 + input.inflacaoAnualPct / 100, years));
  const netFactor = totalInvestido.gt(0) ? valorLiquidoFinal.div(totalInvestido) : new Decimal(1);
  const realFactor = netFactor.div(inflacaoAcumuladaFactor);
  const ganhoRealPct = realFactor.minus(1).times(100);
  const ganhoRealReais = valorLiquidoFinal.div(inflacaoAcumuladaFactor).minus(totalInvestido);

  const baseIofRate = getIofRate(calendarDays);
  const baseIrRate = getRegressiveIrRate(calendarDays);

  if (serie.length > 0) {
    const last = serie[serie.length - 1];
    last.saldoBruto = roundMoney(saldoBrutoFinal);
    last.iofEstimado = roundMoney(valorIOF);
    last.irEstimado = roundMoney(valorIR);
    last.custodiaAcumulada = roundMoney(custody.feeAmount);
    last.saldoLiquido = roundMoney(valorLiquidoFinal);
    last.ganhoRealLiquido = roundMoney(ganhoRealReais);
  }

  let cashflowNote =
    "Título bullet (sem cupons intermediários): fluxo principal e juros acumulam até o resgate/vencimento.";
  if (bondMeta.hasSemiannualCoupon) {
    cashflowNote =
      "Título com juros semestrais: cupons semestrais sofrem retenção de IR conforme o prazo de cada lote na data de pagamento.";
  } else if (bondMeta.modality === "RENDA_MAIS") {
    cashflowNote =
      "Tesouro RendA+: fase de acumulação até a data de conversão, seguida por 240 parcelas mensais corrigidas pelo IPCA.";
  } else if (bondMeta.modality === "EDUCA_MAIS") {
    cashflowNote =
      "Tesouro Educa+: fase de acumulação até a data de conversão, seguida por 60 parcelas mensais corrigidas pelo IPCA.";
  }

  return {
    input,
    prazoDiasCorridos: calendarDays,
    prazoDiasUteis: businessDays,
    totalInvestido: roundMoney(totalInvestido),
    valorBrutoFinal: roundMoney(saldoBrutoFinal),
    rentabilidadeBrutaReais: roundMoney(lucroBruto),
    rentabilidadeBrutaPct: roundRate(rentabilidadeBrutaPct, 2),
    aliquotaIOF: roundRate(baseIofRate * 100, 2),
    valorIOF: roundMoney(valorIOF),
    aliquotaIR: roundRate(baseIrRate * 100, 2),
    valorIR: roundMoney(valorIR),
    taxaCustodiaB3: roundMoney(custody.feeAmount),
    taxasAdicionais: roundMoney(extraFeeTotal),
    valorLiquidoFinal: roundMoney(valorLiquidoFinal),
    rentabilidadeLiquidaReais: roundMoney(rentabilidadeLiquidaReais),
    rentabilidadeLiquidaPct: roundRate(rentabilidadeLiquidaPct, 2),
    ganhoRealReais: roundMoney(ganhoRealReais),
    ganhoRealPct: roundRate(ganhoRealPct, 2),
    regraCustodiaAplicada: custody.description,
    regraTributariaAplicada:
      valorIOF.gt(0)
        ? `Tributação individual por lote (${activeLots.length} lote(s)): IOF regressivo aplicado aos lotes < 30 dias + IR regressivo (22,5% a 15%) sobre o rendimento de cada lote.`
        : `Tributação individual por lote (${activeLots.length} lote(s)): IR regressivo (22,5% a 15%, faixa base ${roundRate(baseIrRate * 100, 1)}%) calculado isoladamente sobre o rendimento de cada aporte.`,
    avisoMetodologico:
      "Simulação contratada hipotética (juros compostos 252 d.u. / 365 corridos) com tributação individualizada por lote. Marcação a mercado antecipada pode diferir da curva contratada.",
    serie,
    lotsBreakdown: finalLotValuation.lots,
    precisionNote: MONETARY_PRECISION_DOC,
    cashflowNote,
  };
}

export function runInvestmentComparison(params: {
  valorInicial: number;
  aporteMensal: number;
  prazoDias: number;
  cdiAnualPct: number;
  selicAnualPct: number;
  inflacaoAnualPct: number;
  ativos: ComparatorAssetInput[];
}): ComparatorResultItem[] {
  const { valorInicial, aporteMensal, prazoDias, cdiAnualPct, selicAnualPct, inflacaoAnualPct, ativos } =
    params;
  const days = Math.max(1, Math.round(prazoDias));
  const years = days / 365;
  const totalMonths = Math.max(1, Math.round(days / 30.4375));
  const inflFactor = new Decimal(Math.pow(1 + inflacaoAnualPct / 100, years));
  const startDate = "2026-01-01";
  const endDate = new Date(Date.UTC(2026, 0, 1 + days)).toISOString().slice(0, 10);

  const rawResults = ativos.map((asset) => {
    let annualGrossPct = asset.taxaInformada;

    if (asset.categoria === "poupanca" || asset.modoTaxa === "regra_oficial") {
      annualGrossPct = selicAnualPct > 8.5 ? 6.1678 : selicAnualPct * 0.7;
    } else if (asset.modoTaxa === "pct_cdi") {
      annualGrossPct = cdiAnualPct * (asset.taxaInformada / 100);
    } else if (asset.modoTaxa === "ipca_mais") {
      annualGrossPct = ((1 + inflacaoAnualPct / 100) * (1 + asset.taxaInformada / 100) - 1) * 100;
    } else if (asset.modoTaxa === "selic_mais") {
      annualGrossPct = ((1 + selicAnualPct / 100) * (1 + asset.taxaInformada / 100) - 1) * 100;
    }

    const adminFeePct = Math.max(0, asset.taxaAdminAnualPct ?? 0);
    const monthlyGrossRate = new Decimal(Math.pow(1 + annualGrossPct / 100, 1 / 12) - 1);
    const monthlyAdminFee = new Decimal(Math.pow(1 + adminFeePct / 100, 1 / 12) - 1);

    const isExempt = Boolean(
      asset.isentoIR ||
        asset.categoria === "lci" ||
        asset.categoria === "lca" ||
        asset.categoria === "poupanca" ||
        asset.categoria === "cdi"
    );

    interface CompLot {
      id: string;
      applicationDate: string;
      principal: Decimal;
      gross: Decimal;
    }

    const lots: CompLot[] = [];
    if (valorInicial > 0) {
      lots.push({
        id: "C-0",
        applicationDate: startDate,
        principal: new Decimal(valorInicial),
        gross: new Decimal(valorInicial),
      });
    }

    let investido = new Decimal(valorInicial);
    let adminFeeSum = new Decimal(0);
    const evolucaoMensal: Array<{ mes: number; saldoLiquido: number }> = [];

    for (let m = 1; m <= totalMonths; m++) {
      const stepDate = m === totalMonths ? endDate : addMonthsIso(startDate, m);
      for (const l of lots) {
        l.gross = l.gross.times(new Decimal(1).plus(monthlyGrossRate));
        const feeM = l.gross.times(monthlyAdminFee);
        l.gross = Decimal.max(0, l.gross.minus(feeM));
        adminFeeSum = adminFeeSum.plus(feeM);
      }

      if (m < totalMonths && aporteMensal > 0) {
        const amt = new Decimal(aporteMensal);
        lots.push({
          id: `C-${m}`,
          applicationDate: stepDate,
          principal: amt,
          gross: amt,
        });
        investido = investido.plus(amt);
      }

      const elapsedDays = Math.min(days, Math.round((m / totalMonths) * days));
      const elapsedYears = elapsedDays / 365;
      const saldoM = lots.reduce((acc, l) => acc.plus(l.gross), new Decimal(0));

      let b3M = 0;
      if (asset.categoria === "tesouro_selic") {
        b3M = calculateB3CustodyRule(
          "Tesouro Selic",
          investido.plus(saldoM).div(2).toNumber(),
          elapsedYears,
          false
        ).feeAmount;
      } else if (
        asset.categoria === "tesouro_prefixado" ||
        asset.categoria === "tesouro_ipca"
      ) {
        b3M = calculateB3CustodyRule(
          asset.nome,
          investido.plus(saldoM).div(2).toNumber(),
          elapsedYears,
          false
        ).feeAmount;
      }

      const lotInputsM: InvestmentLot[] = lots.map((l) => ({
        id: l.id,
        assetId: 0,
        applicationDate: l.applicationDate,
        principal: l.principal.toNumber(),
        currentGrossValue: l.gross.toNumber(),
        accumulatedProfit: l.gross.minus(l.principal).toNumber(),
        redemptionDate: stepDate,
      }));
      const valM = calculatePortfolioTax(lotInputsM, {
        redemptionDate: stepDate,
        isExempt,
        totalCustodyFee: b3M,
      });

      evolucaoMensal.push({
        mes: m,
        saldoLiquido: valM.totalNetValue,
      });
    }

    if (days < 30 && lots.length > 0) {
      const bDays = estimateBusinessDays(days);
      const p0 = new Decimal(valorInicial);
      let g0 = p0.times(Math.pow(1 + annualGrossPct / 100, bDays / 252));
      adminFeeSum = g0.times(adminFeePct / 100).times(years);
      g0 = Decimal.max(0, g0.minus(adminFeeSum));
      lots.length = 0;
      lots.push({ id: "C-0", applicationDate: startDate, principal: p0, gross: g0 });
      investido = p0;
    }

    const saldoFinal = lots.reduce((acc, l) => acc.plus(l.gross), new Decimal(0));
    let b3Fee = 0;
    if (asset.categoria === "tesouro_selic") {
      b3Fee = calculateB3CustodyRule(
        "Tesouro Selic",
        investido.plus(saldoFinal).div(2).toNumber(),
        years,
        false
      ).feeAmount;
    } else if (
      asset.categoria === "tesouro_prefixado" ||
      asset.categoria === "tesouro_ipca"
    ) {
      b3Fee = calculateB3CustodyRule(
        asset.nome,
        investido.plus(saldoFinal).div(2).toNumber(),
        years,
        false
      ).feeAmount;
    }

    const finalLotInputs: InvestmentLot[] = lots.map((l) => ({
      id: l.id,
      assetId: 0,
      applicationDate: l.applicationDate,
      principal: l.principal.toNumber(),
      currentGrossValue: l.gross.toNumber(),
      accumulatedProfit: l.gross.minus(l.principal).toNumber(),
      redemptionDate: endDate,
    }));

    const valFinal = calculatePortfolioTax(finalLotInputs, {
      redemptionDate: endDate,
      isExempt,
      totalCustodyFee: b3Fee,
    });

    const resultadoLiquido = new Decimal(valFinal.totalNetValue);
    const ganhoFinanceiroLiquido = resultadoLiquido.minus(investido);
    const rentabilidadeLiquidaPct = investido.gt(0)
      ? ganhoFinanceiroLiquido.div(investido).times(100)
      : new Decimal(0);
    const ganhoRealPct = investido.gt(0)
      ? resultadoLiquido.div(investido).div(inflFactor).minus(1).times(100)
      : new Decimal(0);

    return {
      id: asset.id,
      nome: asset.nome,
      categoria: asset.categoria,
      origemTaxa: asset.origemTaxa,
      taxaEfetivaAnualPct: roundRate(annualGrossPct, 2),
      totalInvestido: roundMoney(investido),
      resultadoBruto: roundMoney(saldoFinal),
      impostoRenda: roundMoney(valFinal.totalIr),
      iof: roundMoney(valFinal.totalIof),
      custodiaETaxas: roundMoney(new Decimal(b3Fee).plus(adminFeeSum)),
      resultadoLiquido: roundMoney(resultadoLiquido),
      ganhoFinanceiroLiquido: roundMoney(ganhoFinanceiroLiquido),
      rentabilidadeLiquidaPct: roundRate(rentabilidadeLiquidaPct, 2),
      ganhoRealPct: roundRate(ganhoRealPct, 2),
      diferencaParaMelhorReais: 0,
      diferencaParaCdiReais: 0,
      evolucaoMensal,
    };
  });

  const bestNet = Math.max(...rawResults.map((r) => r.resultadoLiquido));
  const cdiItem = rawResults.find((r) => r.categoria === "cdi");
  const cdiNet = cdiItem ? cdiItem.resultadoLiquido : bestNet;

  return rawResults
    .map((r) => ({
      ...r,
      diferencaParaMelhorReais: roundMoney(r.resultadoLiquido - bestNet),
      diferencaParaCdiReais: roundMoney(r.resultadoLiquido - cdiNet),
    }))
    .sort((a, b) => b.resultadoLiquido - a.resultadoLiquido);
}

/**
 * Análise matemática de Marcação a Mercado (MtM) usando série histórica real de PU e Taxa.
 */
export function runMarkToMarketAnalysis(params: {
  tipoTitulo: string;
  dataVencimento: string;
  dataAplicacao: string;
  valorAplicado: number;
  history: TesouroHistoryPoint[];
}): MtmAnalysisResult {
  const { tipoTitulo, dataVencimento, dataAplicacao, valorAplicado, history } = params;

  const sorted = [...history]
    .filter((h) => h.puVendaManha !== null || h.puCompraManha !== null)
    .sort((a, b) => a.dataBase.localeCompare(b.dataBase));

  if (sorted.length === 0) {
    throw new Error("Sem histórico de preços disponível para marcação a mercado deste título.");
  }

  const beforeOrEqual = sorted.filter((h) => h.dataBase <= dataAplicacao);
  const entryPoint = beforeOrEqual.length > 0 ? beforeOrEqual[beforeOrEqual.length - 1] : sorted[0];
  const latestPoint = sorted[sorted.length - 1];

  const puCompra = entryPoint.puCompraManha ?? entryPoint.puBaseManha ?? entryPoint.puVendaManha ?? 0;
  const puAtualMercado =
    latestPoint.puVendaManha ?? latestPoint.puBaseManha ?? latestPoint.puCompraManha ?? 0;
  const taxaContratadaPct = entryPoint.taxaCompraManha ?? entryPoint.taxaVendaManha ?? 0;
  const taxaMercadoAtualPct = latestPoint.taxaVendaManha ?? latestPoint.taxaCompraManha ?? 0;

  if (puCompra <= 0 || puAtualMercado <= 0) {
    throw new Error("PU inválido na série histórica para cálculo de marcação a mercado.");
  }

  const quantidadeTitulos = new Decimal(valorAplicado).div(puCompra);
  const valorMercadoBruto = quantidadeTitulos.times(puAtualMercado);

  const diasCorridosDecorridos = Math.max(1, diffCalendarDays(entryPoint.dataBase, latestPoint.dataBase));
  const diasRestantesCorridos = Math.max(1, diffCalendarDays(latestPoint.dataBase, dataVencimento));
  const diasRestantesUteis = estimateBusinessDays(diasRestantesCorridos);
  const anosRestantesUteis = diasRestantesUteis / 252;

  const bondMeta = classifyTesouroModality(tipoTitulo);
  const isSelic = bondMeta.modality === "SELIC";
  const durationMacaulayAnos = isSelic
    ? 0.01
    : bondMeta.hasSemiannualCoupon
      ? Math.max(0.5, anosRestantesUteis * 0.72)
      : anosRestantesUteis;
  const durationModificadaAnos = durationMacaulayAnos / (1 + Math.max(0, taxaMercadoAtualPct) / 100);

  const totalDiasAplicacao = Math.max(1, diffCalendarDays(entryPoint.dataBase, dataVencimento));
  const totalDiasUteis = estimateBusinessDays(totalDiasAplicacao);
  const valorProjetadoVencimentoBruto = new Decimal(valorAplicado).times(
    Math.pow(1 + Math.max(-0.5, taxaContratadaPct / 100), totalDiasUteis / 252)
  );

  const b3Hoje = calculateB3CustodyRule(
    tipoTitulo,
    new Decimal(valorAplicado).plus(valorMercadoBruto).div(2).toNumber(),
    diasCorridosDecorridos / 365,
    true
  ).feeAmount;

  const lotHoje = calculateLotTax(
    {
      id: "MTM-0",
      assetId: 0,
      applicationDate: entryPoint.dataBase,
      principal: valorAplicado,
      currentGrossValue: valorMercadoBruto.toNumber(),
      accumulatedProfit: valorMercadoBruto.minus(valorAplicado).toNumber(),
      redemptionDate: latestPoint.dataBase,
    },
    {
      redemptionDate: latestPoint.dataBase,
      calendarDaysOverride: diasCorridosDecorridos,
      custodyAmount: b3Hoje,
    }
  );

  const shocksBps = [-300, -200, -100, -50, 0, 50, 100, 200, 300];
  const cenarios: MtmScenarioRow[] = shocksBps.map((bps) => {
    const shockPct = bps / 100;
    const novaTaxa = Math.max(0, taxaMercadoAtualPct + shockPct);

    const y0 = 1 + taxaMercadoAtualPct / 100;
    const y1 = 1 + novaTaxa / 100;
    const priceFactor = isSelic
      ? 1 - (shockPct / 100) * 0.01
      : Math.pow(y0 / y1, durationMacaulayAnos);

    const puEstimado = puAtualMercado * priceFactor;
    const variacaoPuPct = (priceFactor - 1) * 100;
    const valorBrutoResgate = quantidadeTitulos.times(puEstimado);
    const b3 = calculateB3CustodyRule(
      tipoTitulo,
      new Decimal(valorAplicado).plus(valorBrutoResgate).div(2).toNumber(),
      diasCorridosDecorridos / 365,
      true
    ).feeAmount;

    const lotScen = calculateLotTax(
      {
        id: `MTM-${bps}`,
        assetId: 0,
        applicationDate: entryPoint.dataBase,
        principal: valorAplicado,
        currentGrossValue: valorBrutoResgate.toNumber(),
        accumulatedProfit: valorBrutoResgate.minus(valorAplicado).toNumber(),
        redemptionDate: latestPoint.dataBase,
      },
      {
        redemptionDate: latestPoint.dataBase,
        calendarDaysOverride: diasCorridosDecorridos,
        custodyAmount: b3,
      }
    );

    const retornoLiquidoPct = ((lotScen.netValue - valorAplicado) / valorAplicado) * 100;

    return {
      choqueBps: bps,
      choquePct: shockPct,
      novaTaxaMercadoPct: roundRate(novaTaxa, 2),
      puEstimado: roundMoney(puEstimado),
      variacaoPuPct: roundRate(variacaoPuPct, 2),
      valorBrutoResgate: roundMoney(valorBrutoResgate),
      irEstimado: lotScen.irAmount,
      iofEstimado: lotScen.iofAmount,
      custodiaB3: lotScen.custodyAmount,
      valorLiquidoResgate: lotScen.netValue,
      retornoLiquidoPct: roundRate(retornoLiquidoPct, 2),
      cenario: bps < 0 ? "Taxa caindo" : bps > 0 ? "Taxa subindo" : "Taxa estável",
    };
  });

  const filteredSeries = sorted.filter((h) => h.dataBase >= entryPoint.dataBase);
  const serieHistorica = filteredSeries.map((pt) => {
    const puPt = pt.puVendaManha ?? pt.puBaseManha ?? pt.puCompraManha;
    const dElapsed = Math.max(0, diffCalendarDays(entryPoint.dataBase, pt.dataBase));
    const duElapsed = (dElapsed * 252) / 365;
    const curvaContratada =
      valorAplicado * Math.pow(1 + taxaContratadaPct / 100, duElapsed / 252);
    return {
      dataBase: pt.dataBase,
      taxaVenda: pt.taxaVendaManha ?? pt.taxaCompraManha,
      puVenda: puPt,
      valorPosicaoMercado: puPt !== null ? roundMoney(quantidadeTitulos.times(puPt)) : null,
      valorCurvaContratada: roundMoney(curvaContratada),
    };
  });

  return {
    tipoTitulo,
    dataVencimento,
    dataAplicacao: entryPoint.dataBase,
    puCompra: roundMoney(puCompra),
    puAtualMercado: roundMoney(puAtualMercado),
    taxaContratadaPct: roundRate(taxaContratadaPct, 2),
    taxaMercadoAtualPct: roundRate(taxaMercadoAtualPct, 2),
    quantidadeTitulos: roundQty(quantidadeTitulos),
    valorAplicado: roundMoney(valorAplicado),
    valorMercadoBruto: roundMoney(valorMercadoBruto),
    valorProjetadoVencimentoBruto: roundMoney(valorProjetadoVencimentoBruto),
    variacaoPuHistoricaPct: roundRate(((puAtualMercado - puCompra) / puCompra) * 100, 2),
    retornoAcumuladoMercadoPct: roundRate(
      valorMercadoBruto.minus(valorAplicado).div(valorAplicado).times(100),
      2
    ),
    valorLiquidoResgateAntecipado: lotHoje.netValue,
    durationMacaulayAnos: roundRate(durationMacaulayAnos, 2),
    durationModificadaAnos: roundRate(durationModificadaAnos, 2),
    cenarios,
    serieHistorica,
    premissas: [
      `PU de entrada (${entryPoint.dataBase}): R$ ${puCompra.toFixed(2)} | Taxa contratada: ${taxaContratadaPct.toFixed(2)}% a.a.`,
      `PU de venda vigente (${latestPoint.dataBase}): R$ ${puAtualMercado.toFixed(2)} | Taxa de mercado: ${taxaMercadoAtualPct.toFixed(2)}% a.a.`,
      "Relação preço × taxa: PU(y + Δy) ≈ PU(y) × [(1 + y) / (1 + y + Δy)]^Duration_Macaulay (convenção 252 d.u.).",
      "A taxa contratada só é garantida caso o título seja mantido até o vencimento; resgates antecipados ocorrem pelo PU de venda vigente.",
      "Tributação calculada pelas regras vigentes de IOF regressivo (< 30 dias), IR regressivo (22,5% a 15%) e custódia B3 com precisão Decimal.",
    ],
  };
}
