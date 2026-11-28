import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calculateLotTax,
  calculatePortfolioTax,
  redeemLotsFifo,
  roundMoney,
  runInvestmentSimulation,
} from "../src/server/finance/taxAndCustody.ts";
import type { InvestmentLot } from "../src/types/finance.ts";

describe("Motor por Lotes Individuais, Decimal.js e FIFO (PEPS)", () => {
  it("arredonda valores monetários com ROUND_HALF_UP evitando erros de ponto flutuante", () => {
    assert.equal(roundMoney(0.1 + 0.2), 0.3);
    assert.equal(roundMoney(1000.005), 1000.01);
    assert.equal(roundMoney(1000.004), 1000);
  });

  it("calcula IOF + IR independentemente por lote conforme prazo de cada aporte", () => {
    const lotOld: InvestmentLot = {
      id: "LOT-OLD",
      assetId: 1,
      applicationDate: "2024-01-01",
      principal: 10000,
      currentGrossValue: 12000,
      accumulatedProfit: 2000,
      redemptionDate: "2026-06-01",
    };

    const lotRecent: InvestmentLot = {
      id: "LOT-NEW",
      assetId: 1,
      applicationDate: "2026-05-17", // 15 dias até 2026-06-01 -> IOF 50% + IR 22.5%
      principal: 10000,
      currentGrossValue: 10100,
      accumulatedProfit: 100,
      redemptionDate: "2026-06-01",
    };

    const valuation = calculatePortfolioTax([lotOld, lotRecent], {
      redemptionDate: "2026-06-01",
    });

    assert.equal(valuation.lots.length, 2);
    const oldBreakdown = valuation.lots[0];
    const newBreakdown = valuation.lots[1];

    assert.equal(oldBreakdown.iofRate, 0);
    assert.equal(oldBreakdown.irRate, 15);
    assert.equal(oldBreakdown.irAmount, 300);
    assert.equal(oldBreakdown.netValue, 11700);

    assert.equal(newBreakdown.calendarDays, 15);
    assert.equal(newBreakdown.iofRate, 50);
    assert.equal(newBreakdown.iofAmount, 50);
    assert.equal(newBreakdown.irRate, 22.5);
    assert.equal(newBreakdown.irAmount, 11.25);
    assert.equal(newBreakdown.netValue, 10038.75);

    assert.equal(valuation.totalPrincipal, 20000);
    assert.equal(valuation.totalGrossValue, 22100);
    assert.equal(valuation.totalIof, 50);
    assert.equal(valuation.totalIr, 311.25);
    assert.equal(valuation.totalNetValue, 21738.75);
  });

  it("aplica baixa FIFO (PEPS) consumindo primeiro os lotes mais antigos em resgate parcial", () => {
    const lots: InvestmentLot[] = [
      {
        id: "LOT-2",
        assetId: 10,
        applicationDate: "2026-05-15",
        principal: 5000,
        currentGrossValue: 5050,
        accumulatedProfit: 50,
      },
      {
        id: "LOT-1",
        assetId: 10,
        applicationDate: "2023-01-01",
        principal: 4000,
        currentGrossValue: 5200,
        accumulatedProfit: 1200,
      },
    ];

    // Resgata R$ 7.200 brutos: deve zerar LOT-1 (5.200) e consumir R$ 2.000 de LOT-2
    const fifo = redeemLotsFifo(lots, 7200, "2026-06-01");

    assert.equal(fifo.consumedLots.length, 2);
    assert.equal(fifo.consumedLots[0].id, "LOT-1");
    assert.equal(fifo.consumedLots[0].currentGrossValue, 5200);
    assert.equal(fifo.consumedLots[1].id, "LOT-2");
    assert.equal(fifo.consumedLots[1].currentGrossValue, 2000);

    assert.equal(fifo.remainingLots.length, 1);
    assert.equal(fifo.remainingLots[0].id, "LOT-2");
    assert.equal(fifo.remainingLots[0].currentGrossValue, 3050);
    assert.equal(fifo.redeemedGrossAmount, 7200);
    assert.ok(fifo.netProceeds < 7200 && fifo.netProceeds > 6900);
  });

  it("simula aportes recorrentes gerando detalhamento individual por lote no resultado", () => {
    const sim = runInvestmentSimulation({
      valorInicial: 10000,
      aporteMensal: 1000,
      frequenciaAporte: "semestral",
      tipoTitulo: "Tesouro IPCA+",
      taxaContratadaPct: 6.2,
      dataAplicacao: "2026-01-01",
      dataVencimento: "2028-01-01",
      inflacaoAnualPct: 4.5,
      selicAnualPct: 11.25,
      resgateAntecipado: false,
    });

    assert.ok(Array.isArray(sim.lotsBreakdown));
    assert.ok(sim.lotsBreakdown.length >= 4);
    assert.equal(sim.lotsBreakdown[0].id, "LOTE-000");
    assert.equal(sim.lotsBreakdown[0].irRate, 15);

    const lastLot = sim.lotsBreakdown[sim.lotsBreakdown.length - 1];
    assert.ok(lastLot.irRate >= 17.5);
    const singleTax = calculateLotTax({
      id: "LOTE-TEST",
      assetId: 1,
      applicationDate: "2026-01-01",
      principal: 1000,
      currentGrossValue: 1100,
      accumulatedProfit: 100,
      redemptionDate: "2026-06-01",
    });
    assert.equal(singleTax.irRate, 22.5);
  });
});
