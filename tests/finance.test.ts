import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { getDb } from "../src/server/db.ts";
import {
  calculateB3CustodyRule,
  getIofRate,
  getRegressiveIrRate,
  runInvestmentComparison,
  runInvestmentSimulation,
  runMarkToMarketAnalysis,
} from "../src/server/finance/taxAndCustody.ts";
import { parseTesouroCsv } from "../src/server/services/tesouroService.ts";
import { parseTesouroStatementCsv } from "../src/server/finance/tesouroImporter.ts";

describe("Motor Tributário e Financeiro Brasileiro", () => {
  it("aplica tabela regressiva oficial de IOF (dias 1 a 29 e isenção no dia 30+)", () => {
    assert.equal(getIofRate(1), 0.96);
    assert.equal(getIofRate(15), 0.5);
    assert.equal(getIofRate(29), 0.03);
    assert.equal(getIofRate(30), 0);
    assert.equal(getIofRate(180), 0);
  });

  it("aplica tabela regressiva oficial de IR de renda fixa (22,5% a 15%)", () => {
    assert.equal(getRegressiveIrRate(90), 0.225);
    assert.equal(getRegressiveIrRate(180), 0.225);
    assert.equal(getRegressiveIrRate(181), 0.2);
    assert.equal(getRegressiveIrRate(360), 0.2);
    assert.equal(getRegressiveIrRate(500), 0.175);
    assert.equal(getRegressiveIrRate(721), 0.15);
  });

  it("aplica regras vigentes de custódia B3 (isenção Selic até R$ 10 mil e RendA+ no vencimento)", () => {
    const selicIsento = calculateB3CustodyRule("Tesouro Selic", 9500, 2, false);
    assert.equal(selicIsento.feeAmount, 0);

    const selicExcedente = calculateB3CustodyRule("Tesouro Selic", 20000, 1, false);
    assert.equal(Number(selicExcedente.feeAmount.toFixed(2)), 20); // 0,20% sobre R$ 10.000 excedentes

    const rendaVencimento = calculateB3CustodyRule("Tesouro Renda+ Aposentadoria Extra", 50000, 10, false);
    assert.equal(rendaVencimento.feeAmount, 0);

    const rendaAntecipado = calculateB3CustodyRule("Tesouro Renda+ Aposentadoria Extra", 50000, 5, true);
    assert.ok(rendaAntecipado.feeAmount > 0);
  });

  it("executa simulação de investimentos com aportes recorrentes e cálculo líquido/real", () => {
    const res = runInvestmentSimulation({
      valorInicial: 10000,
      aporteMensal: 500,
      frequenciaAporte: "mensal",
      tipoTitulo: "Tesouro Prefixado",
      taxaContratadaPct: 12.0,
      dataAplicacao: "2026-01-01",
      dataVencimento: "2029-01-01",
      inflacaoAnualPct: 4.5,
      selicAnualPct: 11.25,
      resgateAntecipado: false,
    });

    assert.equal(res.aliquotaIOF, 0);
    assert.equal(res.aliquotaIR, 15);
    assert.ok(res.totalInvestido > 10000);
    assert.ok(res.valorBrutoFinal > res.totalInvestido);
    assert.ok(res.valorLiquidoFinal < res.valorBrutoFinal);
    assert.ok(res.ganhoRealPct > 0);
    assert.ok(res.serie.length >= 35);
  });

  it("compara múltiplas modalidades respeitando isenção de IR em LCI/LCA e regra da Poupança", () => {
    const results = runInvestmentComparison({
      valorInicial: 20000,
      aporteMensal: 0,
      prazoDias: 365,
      cdiAnualPct: 11.15,
      selicAnualPct: 11.25,
      inflacaoAnualPct: 4.5,
      ativos: [
        {
          id: "cdb",
          nome: "CDB 100% CDI",
          categoria: "cdb",
          taxaInformada: 100,
          modoTaxa: "pct_cdi",
          origemTaxa: "usuario",
        },
        {
          id: "lci",
          nome: "LCI 95% CDI",
          categoria: "lci",
          taxaInformada: 95,
          modoTaxa: "pct_cdi",
          isentoIR: true,
          origemTaxa: "usuario",
        },
        {
          id: "poup",
          nome: "Poupança",
          categoria: "poupanca",
          taxaInformada: 0,
          modoTaxa: "regra_oficial",
          isentoIR: true,
          origemTaxa: "mercado_oficial",
        },
      ],
    });

    const cdb = results.find((r) => r.id === "cdb")!;
    const lci = results.find((r) => r.id === "lci")!;
    const poup = results.find((r) => r.id === "poup")!;

    assert.equal(lci.impostoRenda, 0);
    assert.ok(cdb.impostoRenda > 0);
    assert.ok(lci.resultadoLiquido > cdb.resultadoLiquido);
    assert.equal(poup.taxaEfetivaAnualPct, 6.17);
  });
});

describe("Parser Oficial do Tesouro Transparente & Marcação a Mercado", () => {
  // Fixture sintética reproduzindo exatamente o formato CSV do Tesouro Transparente (exclusiva para teste unitário)
  const syntheticCsv = [
    "Tipo Titulo;Data Vencimento;Data Base;Taxa Compra Manha;Taxa Venda Manha;PU Compra Manha;PU Venda Manha;PU Base Manha",
    "Tesouro IPCA+;15/05/2035;02/01/2025;6,80;6,92;2100,50;2080,10;2080,10",
    "Tesouro IPCA+;15/05/2035;02/06/2025;6,10;6,22;2350,00;2325,40;2325,40",
    "Tesouro Selic;01/03/2029;02/06/2025;0,08;0,09;16500,12;16490,00;16490,00",
  ].join("\n");

  it("interpreta CSV PT-BR com separador ';' e vírgula decimal corretamente", () => {
    const parsed = parseTesouroCsv(syntheticCsv);
    assert.equal(parsed.totalRows, 3);
    assert.equal(parsed.latestDate, "2025-06-02");
    const ipcaHist = parsed.byKey.get("Tesouro IPCA+||2035-05-15");
    assert.ok(ipcaHist && ipcaHist.length === 2);
    assert.equal(ipcaHist[0].puCompraManha, 2100.5);
    assert.equal(ipcaHist[1].taxaVendaManha, 6.22);
  });

  it("calcula marcação a mercado e relação inversa entre choque de taxa e PU", () => {
    const parsed = parseTesouroCsv(syntheticCsv);
    const history = parsed.byKey.get("Tesouro IPCA+||2035-05-15")!;
    const mtm = runMarkToMarketAnalysis({
      tipoTitulo: "Tesouro IPCA+",
      dataVencimento: "2035-05-15",
      dataAplicacao: "2025-01-02",
      valorAplicado: 10000,
      history,
    });

    assert.equal(mtm.puCompra, 2100.5);
    assert.equal(mtm.puAtualMercado, 2325.4);
    assert.ok(mtm.valorMercadoBruto > 10000);
    assert.ok(mtm.durationModificadaAnos > 0);

    const dropScenario = mtm.cenarios.find((c) => c.choqueBps === -200)!;
    const baseScenario = mtm.cenarios.find((c) => c.choqueBps === 0)!;
    const hikeScenario = mtm.cenarios.find((c) => c.choqueBps === 200)!;

    assert.ok(dropScenario.puEstimado > baseScenario.puEstimado);
    assert.ok(hikeScenario.puEstimado < baseScenario.puEstimado);
  });
});

describe("Persistência SQLite da Carteira", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "radar-test-"));
  const dbPath = path.join(tmpDir, "test_portfolio.db");

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("cria ativo, registra aporte/resgate e atualiza saldo no SQLite", () => {
    const db = getDb(dbPath);
    const insert = db
      .prepare(
        `INSERT INTO portfolio_assets
        (name, category, institution, invested_amount, application_date, contracted_rate, rate_value, indexer)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run("CDB Teste", "CDB / RDB", "Banco Exemplo", 5000, "2026-01-10", "110% CDI", 110, "CDI");

    const id = Number(insert.lastInsertRowid);
    assert.ok(id > 0);

    db.prepare(
      `INSERT INTO portfolio_transactions (asset_id, type, amount, tx_date, notes) VALUES (?, 'APORTE', ?, ?, ?)`
    ).run(id, 1500, "2026-02-10", "Segundo aporte");

    db.prepare("UPDATE portfolio_assets SET invested_amount = invested_amount + ? WHERE id = ?").run(
      1500,
      id
    );

    const row = db.prepare("SELECT invested_amount FROM portfolio_assets WHERE id = ?").get(id) as {
      invested_amount: number;
    };
    assert.equal(row.invested_amount, 6500);
    db.close();
  });

  it("interpreta extrato CSV exportado do Portal do Tesouro / B3", () => {
    const sampleStatement = [
      "Título;Instituição;Vencimento;Quantidade;Valor Aplicado;Data Aplicação;Taxa",
      "Tesouro IPCA+ 2035;XP Investimentos;15/05/2035;2,5;R$ 5.420,10;10/01/2025;6,45%",
      "Tesouro Selic 2029;Banco Inter;01/03/2029;0,50;R$ 8.100,00;05/03/2025;0,08%",
    ].join("\n");

    const parsed = parseTesouroStatementCsv(sampleStatement);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].name, "Tesouro IPCA+ 2035");
    assert.equal(parsed[0].institution, "XP Investimentos");
    assert.equal(parsed[0].quantity, 2.5);
    assert.equal(parsed[0].invested_amount, 5420.1);
    assert.equal(parsed[0].maturity_date, "2035-05-15");
    assert.equal(parsed[0].indexer, "IPCA");
    assert.equal(parsed[1].indexer, "SELIC");
  });
});
