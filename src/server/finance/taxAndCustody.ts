import type {
  ComparatorAssetInput,
  ComparatorResultItem,
  MtmAnalysisResult,
  MtmScenarioRow,
  SimulationInput,
  SimulationResult,
  SimulationStep,
  TesouroHistoryPoint,
} from "../../types/finance.ts";

// Decreto nº 6.306/2007 — Tabela Regressiva de IOF (dias 1 a 29)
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

export function diffCalendarDays(startIso: string, endIso: string): number {
  const start = new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime();
  const end = new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime();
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
    // Taxa contratada no Tesouro Selic é o deságio/ágio (% a.a.) somado à Selic
    return ((1 + selicAnualPct / 100) * (1 + taxaContratadaPct / 100) - 1) * 100;
  }
  if (lower.includes("ipca") || lower.includes("igpm") || lower.includes("renda+") || lower.includes("educa+")) {
    // Juro real composto com a premissa de inflação
    return ((1 + inflacaoAnualPct / 100) * (1 + taxaContratadaPct / 100) - 1) * 100;
  }
  // Prefixado
  return taxaContratadaPct;
}

/**
 * Regras vigentes de custódia da B3 para Tesouro Direto:
 * - Tesouro Selic: isento até R$ 10.000,00 de estoque; 0,20% a.a. sobre o excedente.
 * - Tesouro RendA+ e Educa+: isentos no vencimento (até o teto de salários mínimos);
 *   no resgate antecipado, alíquota escalonada (0,50% <=7a, 0,20% 7-14a, 0,10% >14a para RendA+).
 * - Demais títulos: 0,20% a.a. sobre o valor total custodiado.
 */
export function calculateB3CustodyRule(
  tipoTitulo: string,
  averageBalance: number,
  years: number,
  earlyRedemption: boolean
): { feeAmount: number; description: string } {
  const lower = tipoTitulo.toLowerCase();
  if (years <= 0 || averageBalance <= 0) {
    return { feeAmount: 0, description: "Sem incidência para prazo nulo." };
  }

  if (lower.includes("selic")) {
    const excess = Math.max(0, averageBalance - 10_000);
    const fee = excess * 0.002 * years;
    return {
      feeAmount: fee,
      description:
        excess > 0
          ? "Tesouro Selic: isento até R$ 10.000,00; 0,20% a.a. aplicado apenas sobre o excedente."
          : "Tesouro Selic: isento de taxa B3 (estoque médio até R$ 10.000,00).",
    };
  }

  if (lower.includes("renda+") || lower.includes("educa+")) {
    if (!earlyRedemption) {
      return {
        feeAmount: 0,
        description:
          "Tesouro RendA+/Educa+: isento de custódia B3 quando levado ao vencimento (dentro do limite oficial de renda mensal).",
      };
    }
    let rate = 0.005;
    if (years > 14 && lower.includes("renda+")) rate = 0.001;
    else if (years > 7 && lower.includes("renda+")) rate = 0.002;
    return {
      feeAmount: averageBalance * rate * years,
      description: `Resgate antecipado RendA+/Educa+: alíquota B3 escalonada (${(rate * 100).toFixed(2)}% a.a.).`,
    };
  }

  return {
    feeAmount: averageBalance * 0.002 * years,
    description: "Taxa padrão B3 de 0,20% a.a. (0,10% semestral) sobre o saldo custodiado.",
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

  const effectiveAnnualPct = resolveEffectiveAnnualRate(
    input.tipoTitulo,
    input.taxaContratadaPct,
    input.selicAnualPct,
    input.inflacaoAnualPct
  );
  const annualDecimal = Math.max(-0.99, effectiveAnnualPct / 100);
  const monthlyRate = Math.pow(1 + annualDecimal, 1 / 12) - 1;
  const monthlyInflation = Math.pow(1 + Math.max(-0.5, input.inflacaoAnualPct / 100), 1 / 12) - 1;
  const extraAnnualPct = Math.max(0, input.taxaAdicionalAnualPct ?? 0);
  const monthlyExtraFee = Math.pow(1 + extraAnnualPct / 100, 1 / 12) - 1;

  let saldoBruto = Math.max(0, input.valorInicial);
  let totalInvestido = Math.max(0, input.valorInicial);
  let extraFeeTotal = 0;

  const serie: SimulationStep[] = [];

  for (let m = 1; m <= totalMonths; m++) {
    // Rendimento do mês
    saldoBruto *= 1 + monthlyRate;
    const extraFeeMonth = saldoBruto * monthlyExtraFee;
    saldoBruto = Math.max(0, saldoBruto - extraFeeMonth);
    extraFeeTotal += extraFeeMonth;

    // Aporte recorrente (exceto no último dia do vencimento se não for mensal)
    if (m < totalMonths && input.aporteMensal > 0 && shouldContributeInMonth(m, input.frequenciaAporte)) {
      saldoBruto += input.aporteMensal;
      totalInvestido += input.aporteMensal;
    }

    const elapsedDays = Math.min(calendarDays, Math.round((m / totalMonths) * calendarDays));
    const elapsedYears = elapsedDays / 365;
    const avgBal = (totalInvestido + saldoBruto) / 2;
    const custodyAtM = calculateB3CustodyRule(
      input.tipoTitulo,
      avgBal,
      elapsedYears,
      Boolean(input.resgateAntecipado)
    ).feeAmount;

    const grossProfitM = Math.max(0, saldoBruto - totalInvestido);
    const iofRateM = getIofRate(elapsedDays);
    const iofM = grossProfitM * iofRateM;
    const irRateM = getRegressiveIrRate(elapsedDays);
    const irM = Math.max(0, grossProfitM - iofM) * irRateM;
    const netAtM = Math.max(0, saldoBruto - iofM - irM - custodyAtM);
    const inflFactorM = Math.pow(1 + monthlyInflation, m);
    const realNetM = netAtM / inflFactorM;

    serie.push({
      mes: m,
      data: addMonthsIso(input.dataAplicacao, m),
      totalInvestido: Number(totalInvestido.toFixed(2)),
      saldoBruto: Number(saldoBruto.toFixed(2)),
      custodiaAcumulada: Number(custodyAtM.toFixed(2)),
      irEstimado: Number(irM.toFixed(2)),
      iofEstimado: Number(iofM.toFixed(2)),
      saldoLiquido: Number(netAtM.toFixed(2)),
      ganhoRealLiquido: Number((realNetM - totalInvestido).toFixed(2)),
    });
  }

  // Ajuste exato para fração residual de dias quando o prazo é muito curto (< 30 dias)
  if (calendarDays < 30) {
    const exactFactor = Math.pow(1 + annualDecimal, businessDays / 252);
    saldoBruto = input.valorInicial * exactFactor;
    totalInvestido = input.valorInicial;
    extraFeeTotal = saldoBruto * (extraAnnualPct / 100) * years;
    saldoBruto = Math.max(0, saldoBruto - extraFeeTotal);
  }

  const lucroBruto = saldoBruto - totalInvestido;
  const positiveProfit = Math.max(0, lucroBruto);
  const aliquotaIOF = getIofRate(calendarDays);
  const valorIOF = positiveProfit * aliquotaIOF;
  const aliquotaIR = getRegressiveIrRate(calendarDays);
  const valorIR = Math.max(0, positiveProfit - valorIOF) * aliquotaIR;

  const averageBalance = (totalInvestido + saldoBruto) / 2;
  const custody = calculateB3CustodyRule(
    input.tipoTitulo,
    averageBalance,
    years,
    Boolean(input.resgateAntecipado)
  );

  const valorLiquidoFinal = Math.max(0, saldoBruto - valorIOF - valorIR - custody.feeAmount);
  const rentabilidadeBrutaReais = lucroBruto;
  const rentabilidadeBrutaPct = totalInvestido > 0 ? (rentabilidadeBrutaReais / totalInvestido) * 100 : 0;
  const rentabilidadeLiquidaReais = valorLiquidoFinal - totalInvestido;
  const rentabilidadeLiquidaPct = totalInvestido > 0 ? (rentabilidadeLiquidaReais / totalInvestido) * 100 : 0;

  const inflacaoAcumuladaFactor = Math.pow(1 + input.inflacaoAnualPct / 100, years);
  const netFactor = totalInvestido > 0 ? valorLiquidoFinal / totalInvestido : 1;
  const realFactor = netFactor / inflacaoAcumuladaFactor;
  const ganhoRealPct = (realFactor - 1) * 100;
  const ganhoRealReais = valorLiquidoFinal / inflacaoAcumuladaFactor - totalInvestido;

  if (serie.length > 0) {
    const last = serie[serie.length - 1];
    last.saldoBruto = Number(saldoBruto.toFixed(2));
    last.iofEstimado = Number(valorIOF.toFixed(2));
    last.irEstimado = Number(valorIR.toFixed(2));
    last.custodiaAcumulada = Number(custody.feeAmount.toFixed(2));
    last.saldoLiquido = Number(valorLiquidoFinal.toFixed(2));
    last.ganhoRealLiquido = Number(ganhoRealReais.toFixed(2));
  }

  return {
    input,
    prazoDiasCorridos: calendarDays,
    prazoDiasUteis: businessDays,
    totalInvestido: Number(totalInvestido.toFixed(2)),
    valorBrutoFinal: Number(saldoBruto.toFixed(2)),
    rentabilidadeBrutaReais: Number(rentabilidadeBrutaReais.toFixed(2)),
    rentabilidadeBrutaPct: Number(rentabilidadeBrutaPct.toFixed(2)),
    aliquotaIOF: Number((aliquotaIOF * 100).toFixed(2)),
    valorIOF: Number(valorIOF.toFixed(2)),
    aliquotaIR: Number((aliquotaIR * 100).toFixed(2)),
    valorIR: Number(valorIR.toFixed(2)),
    taxaCustodiaB3: Number(custody.feeAmount.toFixed(2)),
    taxasAdicionais: Number(extraFeeTotal.toFixed(2)),
    valorLiquidoFinal: Number(valorLiquidoFinal.toFixed(2)),
    rentabilidadeLiquidaReais: Number(rentabilidadeLiquidaReais.toFixed(2)),
    rentabilidadeLiquidaPct: Number(rentabilidadeLiquidaPct.toFixed(2)),
    ganhoRealReais: Number(ganhoRealReais.toFixed(2)),
    ganhoRealPct: Number(ganhoRealPct.toFixed(2)),
    regraCustodiaAplicada: custody.description,
    regraTributariaAplicada:
      aliquotaIOF > 0
        ? `IOF regressivo (${(aliquotaIOF * 100).toFixed(0)}%) + IR regressivo (${(aliquotaIR * 100).toFixed(1)}%) para ${calendarDays} dias corridos.`
        : `IR regressivo de ${(aliquotaIR * 100).toFixed(1)}% sobre rendimentos (${calendarDays} dias corridos; isento de IOF a partir de 30 dias).`,
    avisoMetodologico:
      "Simulação hipotética baseada em juros compostos (convenção 252 dias úteis / 365 corridos) com premissas de Selic e inflação informadas. Não constitui garantia de rentabilidade futura.",
    serie,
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
  const inflFactor = Math.pow(1 + inflacaoAnualPct / 100, years);

  const rawResults = ativos.map((asset) => {
    let annualGrossPct = asset.taxaInformada;

    if (asset.categoria === "poupanca" || asset.modoTaxa === "regra_oficial") {
      // Regra oficial Poupança (Lei 12.703/2012): Selic > 8,5% -> 0,5% a.m. + TR (~6,17% a.a.); <= 8,5% -> 70% Selic + TR
      annualGrossPct = selicAnualPct > 8.5 ? 6.1678 : selicAnualPct * 0.7;
    } else if (asset.modoTaxa === "pct_cdi") {
      annualGrossPct = cdiAnualPct * (asset.taxaInformada / 100);
    } else if (asset.modoTaxa === "ipca_mais") {
      annualGrossPct = ((1 + inflacaoAnualPct / 100) * (1 + asset.taxaInformada / 100) - 1) * 100;
    } else if (asset.modoTaxa === "selic_mais") {
      annualGrossPct = ((1 + selicAnualPct / 100) * (1 + asset.taxaInformada / 100) - 1) * 100;
    }

    const adminFeePct = Math.max(0, asset.taxaAdminAnualPct ?? 0);
    const monthlyGrossRate = Math.pow(1 + annualGrossPct / 100, 1 / 12) - 1;
    const monthlyAdminFee = Math.pow(1 + adminFeePct / 100, 1 / 12) - 1;

    let saldo = valorInicial;
    let investido = valorInicial;
    let adminFeeSum = 0;
    const evolucaoMensal: Array<{ mes: number; saldoLiquido: number }> = [];

    const isExempt = Boolean(
      asset.isentoIR ||
        asset.categoria === "lci" ||
        asset.categoria === "lca" ||
        asset.categoria === "poupanca"
    );

    for (let m = 1; m <= totalMonths; m++) {
      saldo *= 1 + monthlyGrossRate;
      const feeM = saldo * monthlyAdminFee;
      saldo = Math.max(0, saldo - feeM);
      adminFeeSum += feeM;

      if (m < totalMonths && aporteMensal > 0) {
        saldo += aporteMensal;
        investido += aporteMensal;
      }

      const elapsedDays = Math.min(days, Math.round((m / totalMonths) * days));
      const elapsedYears = elapsedDays / 365;
      const profitM = Math.max(0, saldo - investido);
      const iofM = isExempt || asset.categoria === "cdi" ? 0 : profitM * getIofRate(elapsedDays);
      const irM =
        isExempt || asset.categoria === "cdi"
          ? 0
          : Math.max(0, profitM - iofM) * getRegressiveIrRate(elapsedDays);

      let b3M = 0;
      if (asset.categoria === "tesouro_selic") {
        b3M = calculateB3CustodyRule("Tesouro Selic", (investido + saldo) / 2, elapsedYears, false).feeAmount;
      } else if (asset.categoria === "tesouro_prefixado" || asset.categoria === "tesouro_ipca") {
        b3M = calculateB3CustodyRule(asset.nome, (investido + saldo) / 2, elapsedYears, false).feeAmount;
      }

      evolucaoMensal.push({
        mes: m,
        saldoLiquido: Number(Math.max(0, saldo - iofM - irM - b3M).toFixed(2)),
      });
    }

    if (days < 30) {
      const bDays = estimateBusinessDays(days);
      saldo = valorInicial * Math.pow(1 + annualGrossPct / 100, bDays / 252);
      adminFeeSum = saldo * (adminFeePct / 100) * years;
      saldo = Math.max(0, saldo - adminFeeSum);
      investido = valorInicial;
    }

    const lucroBruto = Math.max(0, saldo - investido);
    const iof = isExempt || asset.categoria === "cdi" ? 0 : lucroBruto * getIofRate(days);
    const ir =
      isExempt || asset.categoria === "cdi"
        ? 0
        : Math.max(0, lucroBruto - iof) * getRegressiveIrRate(days);

    let b3Fee = 0;
    if (asset.categoria === "tesouro_selic") {
      b3Fee = calculateB3CustodyRule("Tesouro Selic", (investido + saldo) / 2, years, false).feeAmount;
    } else if (asset.categoria === "tesouro_prefixado" || asset.categoria === "tesouro_ipca") {
      b3Fee = calculateB3CustodyRule(asset.nome, (investido + saldo) / 2, years, false).feeAmount;
    }

    const resultadoLiquido = Math.max(0, saldo - iof - ir - b3Fee);
    const ganhoFinanceiroLiquido = resultadoLiquido - investido;
    const rentabilidadeLiquidaPct = investido > 0 ? (ganhoFinanceiroLiquido / investido) * 100 : 0;
    const ganhoRealPct = ((resultadoLiquido / investido) / inflFactor - 1) * 100;

    return {
      id: asset.id,
      nome: asset.nome,
      categoria: asset.categoria,
      origemTaxa: asset.origemTaxa,
      taxaEfetivaAnualPct: Number(annualGrossPct.toFixed(2)),
      totalInvestido: Number(investido.toFixed(2)),
      resultadoBruto: Number(saldo.toFixed(2)),
      impostoRenda: Number(ir.toFixed(2)),
      iof: Number(iof.toFixed(2)),
      custodiaETaxas: Number((b3Fee + adminFeeSum).toFixed(2)),
      resultadoLiquido: Number(resultadoLiquido.toFixed(2)),
      ganhoFinanceiroLiquido: Number(ganhoFinanceiroLiquido.toFixed(2)),
      rentabilidadeLiquidaPct: Number(rentabilidadeLiquidaPct.toFixed(2)),
      ganhoRealPct: Number(ganhoRealPct.toFixed(2)),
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
      diferencaParaMelhorReais: Number((r.resultadoLiquido - bestNet).toFixed(2)),
      diferencaParaCdiReais: Number((r.resultadoLiquido - cdiNet).toFixed(2)),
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

  // Ponto de aplicação: última data <= dataAplicacao ou primeira disponível
  const beforeOrEqual = sorted.filter((h) => h.dataBase <= dataAplicacao);
  const entryPoint = beforeOrEqual.length > 0 ? beforeOrEqual[beforeOrEqual.length - 1] : sorted[0];
  const latestPoint = sorted[sorted.length - 1];

  const puCompra = entryPoint.puCompraManha ?? entryPoint.puBaseManha ?? entryPoint.puVendaManha ?? 0;
  const puAtualMercado = latestPoint.puVendaManha ?? latestPoint.puBaseManha ?? latestPoint.puCompraManha ?? 0;
  const taxaContratadaPct = entryPoint.taxaCompraManha ?? entryPoint.taxaVendaManha ?? 0;
  const taxaMercadoAtualPct = latestPoint.taxaVendaManha ?? latestPoint.taxaCompraManha ?? 0;

  if (puCompra <= 0 || puAtualMercado <= 0) {
    throw new Error("PU inválido na série histórica para cálculo de marcação a mercado.");
  }

  const quantidadeTitulos = valorAplicado / puCompra;
  const valorMercadoBruto = quantidadeTitulos * puAtualMercado;

  const diasCorridosDecorridos = Math.max(1, diffCalendarDays(entryPoint.dataBase, latestPoint.dataBase));
  const diasRestantesCorridos = Math.max(1, diffCalendarDays(latestPoint.dataBase, dataVencimento));
  const diasRestantesUteis = estimateBusinessDays(diasRestantesCorridos);
  const anosRestantesUteis = diasRestantesUteis / 252;

  // Duration aproximada: títulos com juros semestrais têm duration menor (~0.78 do prazo);
  // títulos zero-coupon (Prefixado, IPCA+ Principal, RendA+) têm Macaulay Duration igual ao prazo restante (du/252).
  const isCouponBond = tipoTitulo.toLowerCase().includes("juros semestrais");
  const isSelic = tipoTitulo.toLowerCase().includes("selic");
  const durationMacaulayAnos = isSelic
    ? 0.01
    : isCouponBond
      ? Math.max(0.5, anosRestantesUteis * 0.72)
      : anosRestantesUteis;
  const durationModificadaAnos = durationMacaulayAnos / (1 + Math.max(0, taxaMercadoAtualPct) / 100);

  // Valor projetado no vencimento pela taxa contratada na aplicação (aproximação em taxa real ou nominal)
  const totalDiasAplicacao = Math.max(1, diffCalendarDays(entryPoint.dataBase, dataVencimento));
  const totalDiasUteis = estimateBusinessDays(totalDiasAplicacao);
  const valorProjetadoVencimentoBruto =
    valorAplicado * Math.pow(1 + Math.max(-0.5, taxaContratadaPct / 100), totalDiasUteis / 252);

  // Impostos no resgate antecipado hoje
  const lucroBrutoHoje = Math.max(0, valorMercadoBruto - valorAplicado);
  const iofHoje = lucroBrutoHoje * getIofRate(diasCorridosDecorridos);
  const irHoje = Math.max(0, lucroBrutoHoje - iofHoje) * getRegressiveIrRate(diasCorridosDecorridos);
  const b3Hoje = calculateB3CustodyRule(
    tipoTitulo,
    (valorAplicado + valorMercadoBruto) / 2,
    diasCorridosDecorridos / 365,
    true
  ).feeAmount;
  const valorLiquidoResgateAntecipado = Math.max(0, valorMercadoBruto - iofHoje - irHoje - b3Hoje);

  const shocksBps = [-300, -200, -100, -50, 0, 50, 100, 200, 300];
  const cenarios: MtmScenarioRow[] = shocksBps.map((bps) => {
    const shockPct = bps / 100;
    const novaTaxa = Math.max(0, taxaMercadoAtualPct + shockPct);

    // Reapreçamento exato por fator de desconto para títulos sem cupom / duration ajustada para cupom
    const y0 = 1 + taxaMercadoAtualPct / 100;
    const y1 = 1 + novaTaxa / 100;
    const priceFactor = isSelic
      ? 1 - (shockPct / 100) * 0.01
      : Math.pow(y0 / y1, durationMacaulayAnos);

    const puEstimado = puAtualMercado * priceFactor;
    const variacaoPuPct = (priceFactor - 1) * 100;
    const valorBrutoResgate = quantidadeTitulos * puEstimado;
    const lucro = Math.max(0, valorBrutoResgate - valorAplicado);
    const iof = lucro * getIofRate(diasCorridosDecorridos);
    const ir = Math.max(0, lucro - iof) * getRegressiveIrRate(diasCorridosDecorridos);
    const b3 = calculateB3CustodyRule(
      tipoTitulo,
      (valorAplicado + valorBrutoResgate) / 2,
      diasCorridosDecorridos / 365,
      true
    ).feeAmount;
    const valorLiquidoResgate = Math.max(0, valorBrutoResgate - iof - ir - b3);
    const retornoLiquidoPct = ((valorLiquidoResgate - valorAplicado) / valorAplicado) * 100;

    return {
      choqueBps: bps,
      choquePct: shockPct,
      novaTaxaMercadoPct: Number(novaTaxa.toFixed(2)),
      puEstimado: Number(puEstimado.toFixed(2)),
      variacaoPuPct: Number(variacaoPuPct.toFixed(2)),
      valorBrutoResgate: Number(valorBrutoResgate.toFixed(2)),
      irEstimado: Number(ir.toFixed(2)),
      iofEstimado: Number(iof.toFixed(2)),
      custodiaB3: Number(b3.toFixed(2)),
      valorLiquidoResgate: Number(valorLiquidoResgate.toFixed(2)),
      retornoLiquidoPct: Number(retornoLiquidoPct.toFixed(2)),
      cenario: bps < 0 ? "Taxa caindo" : bps > 0 ? "Taxa subindo" : "Taxa estável",
    };
  });

  // Série histórica desde a data de aplicação
  const filteredSeries = sorted.filter((h) => h.dataBase >= entryPoint.dataBase);
  const serieHistorica = filteredSeries.map((pt) => {
    const puPt = pt.puVendaManha ?? pt.puBaseManha ?? pt.puCompraManha;
    const dElapsed = Math.max(0, diffCalendarDays(entryPoint.dataBase, pt.dataBase));
    const duElapsed = (dElapsed * 252) / 365;
    const curvaContratada = valorAplicado * Math.pow(1 + taxaContratadaPct / 100, duElapsed / 252);
    return {
      dataBase: pt.dataBase,
      taxaVenda: pt.taxaVendaManha ?? pt.taxaCompraManha,
      puVenda: puPt,
      valorPosicaoMercado: puPt !== null ? Number((quantidadeTitulos * puPt).toFixed(2)) : null,
      valorCurvaContratada: Number(curvaContratada.toFixed(2)),
    };
  });

  return {
    tipoTitulo,
    dataVencimento,
    dataAplicacao: entryPoint.dataBase,
    puCompra: Number(puCompra.toFixed(2)),
    puAtualMercado: Number(puAtualMercado.toFixed(2)),
    taxaContratadaPct: Number(taxaContratadaPct.toFixed(2)),
    taxaMercadoAtualPct: Number(taxaMercadoAtualPct.toFixed(2)),
    quantidadeTitulos: Number(quantidadeTitulos.toFixed(6)),
    valorAplicado: Number(valorAplicado.toFixed(2)),
    valorMercadoBruto: Number(valorMercadoBruto.toFixed(2)),
    valorProjetadoVencimentoBruto: Number(valorProjetadoVencimentoBruto.toFixed(2)),
    variacaoPuHistoricaPct: Number((((puAtualMercado - puCompra) / puCompra) * 100).toFixed(2)),
    retornoAcumuladoMercadoPct: Number((((valorMercadoBruto - valorAplicado) / valorAplicado) * 100).toFixed(2)),
    valorLiquidoResgateAntecipado: Number(valorLiquidoResgateAntecipado.toFixed(2)),
    durationMacaulayAnos: Number(durationMacaulayAnos.toFixed(2)),
    durationModificadaAnos: Number(durationModificadaAnos.toFixed(2)),
    cenarios,
    serieHistorica,
    premissas: [
      `PU de entrada (${entryPoint.dataBase}): R$ ${puCompra.toFixed(2)} | Taxa contratada: ${taxaContratadaPct.toFixed(2)}% a.a.`,
      `PU de venda vigente (${latestPoint.dataBase}): R$ ${puAtualMercado.toFixed(2)} | Taxa de mercado: ${taxaMercadoAtualPct.toFixed(2)}% a.a.`,
      "Relação preço × taxa: PU(y + Δy) ≈ PU(y) × [(1 + y) / (1 + y + Δy)]^Duration_Macaulay (convenção 252 d.u.).",
      "A taxa contratada só é garantida caso o título seja mantido até o vencimento; resgates antecipados ocorrem pelo PU de venda vigente.",
      "Tributação calculada pelas regras vigentes de IOF regressivo (< 30 dias), IR regressivo (22,5% a 15%) e custódia B3.",
    ],
  };
}
