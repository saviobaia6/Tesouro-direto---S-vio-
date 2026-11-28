import { Router, type Request, type Response } from "express";
import fs from "fs";
import path from "path";
import type { PortfolioAsset, PortfolioTransaction } from "../types/finance.ts";
import { TECHNICAL_AUDIT_REPORT } from "./auditReport.ts";
import { getAllSettings, getDataDir, getDb, setSetting } from "./db.ts";
import {
  diffCalendarDays,
  runInvestmentComparison,
  runInvestmentSimulation,
  runMarkToMarketAnalysis,
} from "./finance/taxAndCustody.ts";
import { getRecentLogs, logEvent } from "./logger.ts";
import { getBcbMacroIndicators } from "./services/bcbService.ts";
import { analyzeCvmFunds, getCvmClasses, searchCvmFunds } from "./services/cvmService.ts";
import {
  getTesouroAllSeriesKeys,
  getTesouroHistory,
  getTesouroIndexComparison,
  getTesouroOffers,
  runTesouroHistoricalBacktest,
} from "./services/tesouroService.ts";
import { verifyInternetAndRealtime } from "./services/realtimeService.ts";
import { parseTesouroStatementCsv } from "./finance/tesouroImporter.ts";

function isIsoDate(val: unknown): val is string {
  return typeof val === "string" && /^\d{4}-\d{2}-\d{2}$/.test(val);
}

function toFiniteNumber(val: unknown, fallback: number | null = null): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

export function createApiRouter(): Router {
  const router = Router();

  router.get("/health", (_req: Request, res: Response) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  // ── Tesouro Direto ──────────────────────────────────────────────────────────
  router.get("/tesouro/offers", async (req: Request, res: Response) => {
    try {
      const refresh = req.query.refresh === "true";
      const data = await getTesouroOffers(refresh);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao carregar títulos do Tesouro Direto",
      });
    }
  });

  router.get("/tesouro/series-keys", async (_req: Request, res: Response) => {
    try {
      const keys = await getTesouroAllSeriesKeys();
      res.json({ keys });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao listar séries do Tesouro Direto",
      });
    }
  });

  router.get("/tesouro/history", async (req: Request, res: Response) => {
    try {
      const tipo = typeof req.query.tipo === "string" ? req.query.tipo.trim() : "";
      const vencimento = typeof req.query.vencimento === "string" ? req.query.vencimento.trim() : "";
      const inicio = isIsoDate(req.query.inicio) ? req.query.inicio : undefined;
      const fim = isIsoDate(req.query.fim) ? req.query.fim : undefined;

      if (!tipo || !vencimento) {
        res.status(400).json({ error: "Parâmetros 'tipo' e 'vencimento' são obrigatórios." });
        return;
      }

      const data = await getTesouroHistory({
        tipoTitulo: tipo,
        dataVencimento: vencimento,
        inicio,
        fim,
      });
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao consultar histórico do Tesouro Direto",
      });
    }
  });

  router.get("/tesouro/indexes", async (req: Request, res: Response) => {
    try {
      const inicio = isIsoDate(req.query.inicio) ? req.query.inicio : undefined;
      const fim = isIsoDate(req.query.fim) ? req.query.fim : undefined;
      const data = await getTesouroIndexComparison({ inicio, fim });
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao comparar indexadores do Tesouro Direto",
      });
    }
  });

  router.post("/tesouro/mtm", async (req: Request, res: Response) => {
    try {
      const { tipoTitulo, dataVencimento, dataAplicacao, valorAplicado } = req.body ?? {};
      const amount = toFiniteNumber(valorAplicado);
      if (!tipoTitulo || !isIsoDate(dataVencimento) || !isIsoDate(dataAplicacao) || !amount || amount <= 0) {
        res.status(400).json({
          error: "Informe tipoTitulo, dataVencimento, dataAplicacao válidos e valorAplicado > 0.",
        });
        return;
      }

      const { points, source, fetchedAt } = await getTesouroHistory({
        tipoTitulo: String(tipoTitulo),
        dataVencimento,
      });
      const result = runMarkToMarketAnalysis({
        tipoTitulo: String(tipoTitulo),
        dataVencimento,
        dataAplicacao,
        valorAplicado: amount,
        history: points,
      });

      res.json({ ...result, source, fetchedAt });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Erro ao calcular marcação a mercado",
      });
    }
  });

  router.post("/tesouro/backtest", async (req: Request, res: Response) => {
    try {
      const { tipoTitulo, dataVencimento, dataInicio, valorInicial, aporteMensal } = req.body ?? {};
      const initial = toFiniteNumber(valorInicial);
      const monthly = toFiniteNumber(aporteMensal, 0) ?? 0;

      if (
        !tipoTitulo ||
        !isIsoDate(dataVencimento) ||
        !isIsoDate(dataInicio) ||
        !initial ||
        initial <= 0 ||
        monthly < 0
      ) {
        res.status(400).json({
          error: "Parâmetros inválidos para backtest histórico do Tesouro Direto.",
        });
        return;
      }

      const result = await runTesouroHistoricalBacktest({
        tipoTitulo: String(tipoTitulo),
        dataVencimento,
        dataInicio,
        valorInicial: initial,
        aporteMensal: monthly,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Erro no backtest histórico",
      });
    }
  });

  // ── BCB Macroeconomia ───────────────────────────────────────────────────────
  router.get("/bcb/macro", async (req: Request, res: Response) => {
    try {
      const refresh = req.query.refresh === "true";
      const data = await getBcbMacroIndicators(refresh);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao consultar Banco Central (SGS)",
      });
    }
  });

  // ── Simulador & Comparador ──────────────────────────────────────────────────
  router.post("/simulate", (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const valorInicial = toFiniteNumber(body.valorInicial);
      const aporteMensal = toFiniteNumber(body.aporteMensal, 0);
      const taxaContratadaPct = toFiniteNumber(body.taxaContratadaPct);
      const inflacaoAnualPct = toFiniteNumber(body.inflacaoAnualPct, 4.5);
      const selicAnualPct = toFiniteNumber(body.selicAnualPct, 11.25);
      const taxaAdicionalAnualPct = toFiniteNumber(body.taxaAdicionalAnualPct, 0) ?? 0;

      if (
        valorInicial === null ||
        valorInicial < 0 ||
        aporteMensal === null ||
        aporteMensal < 0 ||
        (valorInicial === 0 && aporteMensal === 0) ||
        taxaContratadaPct === null ||
        inflacaoAnualPct === null ||
        selicAnualPct === null ||
        !isIsoDate(body.dataAplicacao) ||
        !isIsoDate(body.dataVencimento) ||
        body.dataVencimento <= body.dataAplicacao
      ) {
        res.status(400).json({
          error: "Verifique os valores informados: aporte > 0 e data de vencimento posterior à aplicação.",
        });
        return;
      }

      const validFreqs = new Set(["mensal", "trimestral", "semestral", "anual", "unico"]);
      const frequenciaAporte = validFreqs.has(body.frequenciaAporte)
        ? body.frequenciaAporte
        : "mensal";

      const result = runInvestmentSimulation({
        valorInicial,
        aporteMensal,
        frequenciaAporte,
        tipoTitulo: String(body.tipoTitulo || "Tesouro Prefixado"),
        taxaContratadaPct,
        dataAplicacao: body.dataAplicacao,
        dataVencimento: body.dataVencimento,
        inflacaoAnualPct,
        selicAnualPct,
        taxaAdicionalAnualPct,
        resgateAntecipado: Boolean(body.resgateAntecipado),
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Erro ao executar simulação",
      });
    }
  });

  router.post("/compare", (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const valorInicial = toFiniteNumber(body.valorInicial);
      const aporteMensal = toFiniteNumber(body.aporteMensal, 0);
      const prazoDias = toFiniteNumber(body.prazoDias);
      const cdiAnualPct = toFiniteNumber(body.cdiAnualPct);
      const selicAnualPct = toFiniteNumber(body.selicAnualPct);
      const inflacaoAnualPct = toFiniteNumber(body.inflacaoAnualPct);

      if (
        valorInicial === null ||
        valorInicial < 0 ||
        aporteMensal === null ||
        aporteMensal < 0 ||
        prazoDias === null ||
        prazoDias < 1 ||
        cdiAnualPct === null ||
        selicAnualPct === null ||
        inflacaoAnualPct === null ||
        !Array.isArray(body.ativos) ||
        body.ativos.length === 0
      ) {
        res.status(400).json({ error: "Parâmetros inválidos para comparação de rentabilidade." });
        return;
      }

      const results = runInvestmentComparison({
        valorInicial,
        aporteMensal,
        prazoDias,
        cdiAnualPct,
        selicAnualPct,
        inflacaoAnualPct,
        ativos: body.ativos,
      });

      res.json({ results });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Erro na comparação de ativos",
      });
    }
  });

  // ── Fundos de Investimento (CVM) ────────────────────────────────────────────
  router.get("/cvm/classes", async (_req: Request, res: Response) => {
    try {
      const classes = await getCvmClasses();
      res.json({ classes });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao carregar classes da CVM",
      });
    }
  });

  router.get("/cvm/search", async (req: Request, res: Response) => {
    try {
      const q = typeof req.query.q === "string" ? req.query.q : "";
      const classe = typeof req.query.classe === "string" ? req.query.classe : "";
      const limit = toFiniteNumber(req.query.limit, 40) ?? 40;
      const funds = await searchCvmFunds({ q, classe, limit });
      res.json({ funds });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao buscar fundos na CVM",
      });
    }
  });

  router.post("/cvm/analyze", async (req: Request, res: Response) => {
    try {
      const { cnpjs, meses, refresh } = req.body ?? {};
      if (!Array.isArray(cnpjs) || cnpjs.length === 0) {
        res.status(400).json({ error: "Selecione pelo menos um fundo para análise." });
        return;
      }
      const data = await analyzeCvmFunds({
        cnpjs: cnpjs.map(String),
        meses: toFiniteNumber(meses, 6) ?? 6,
        forceRefresh: Boolean(refresh),
      });
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao analisar cotas diárias da CVM",
      });
    }
  });

  // ── Minha Carteira (SQLite) ─────────────────────────────────────────────────
  router.get("/portfolio/assets", (_req: Request, res: Response) => {
    const db = getDb();
    const assets = db
      .prepare("SELECT * FROM portfolio_assets ORDER BY updated_at DESC, id DESC")
      .all() as PortfolioAsset[];
    const transactions = db
      .prepare("SELECT * FROM portfolio_transactions ORDER BY tx_date DESC, id DESC")
      .all() as PortfolioTransaction[];
    res.json({ assets, transactions });
  });

  router.post("/portfolio/assets", (req: Request, res: Response) => {
    const body = req.body ?? {};
    const name = String(body.name ?? "").trim();
    const category = String(body.category ?? "").trim();
    const institution = String(body.institution ?? "").trim();
    const investedAmount = toFiniteNumber(body.invested_amount);
    const applicationDate = body.application_date;
    const contractedRate = String(body.contracted_rate ?? "").trim();
    const rateValue = toFiniteNumber(body.rate_value, 0) ?? 0;
    const indexer = String(body.indexer ?? "CDI").trim();
    const maturityDate = body.maturity_date ? String(body.maturity_date).trim() : null;
    const quantity = toFiniteNumber(body.quantity, 1) ?? 1;
    const notes = String(body.notes ?? "").trim();

    if (
      !name ||
      !category ||
      !institution ||
      investedAmount === null ||
      investedAmount <= 0 ||
      !isIsoDate(applicationDate) ||
      !contractedRate ||
      (maturityDate !== null && maturityDate !== "" && !isIsoDate(maturityDate))
    ) {
      res.status(400).json({
        error:
          "Campos obrigatórios inválidos: nome, categoria, instituição, valor > 0, data de aplicação e taxa contratada.",
      });
      return;
    }

    const db = getDb();
    const insertTx = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO portfolio_assets
          (name, category, institution, invested_amount, application_date, contracted_rate, rate_value, indexer, maturity_date, quantity, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          name,
          category,
          institution,
          investedAmount,
          applicationDate,
          contractedRate,
          rateValue,
          indexer,
          maturityDate || null,
          quantity,
          notes
        );

      const assetId = Number(info.lastInsertRowid);
      db.prepare(
        `INSERT INTO portfolio_transactions (asset_id, type, amount, quantity_delta, tx_date, notes)
         VALUES (?, 'APORTE', ?, ?, ?, ?)`
      ).run(assetId, investedAmount, quantity, applicationDate, "Aporte inicial");

      return assetId;
    });

    const newId = insertTx();
    const created = db.prepare("SELECT * FROM portfolio_assets WHERE id = ?").get(newId);
    logEvent("info", "portfolio", "Ativo adicionado à carteira", { id: newId, name });
    res.status(201).json({ asset: created });
  });

  router.put("/portfolio/assets/:id", (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "ID de ativo inválido." });
      return;
    }

    const db = getDb();
    const existing = db.prepare("SELECT * FROM portfolio_assets WHERE id = ?").get(id) as
      | PortfolioAsset
      | undefined;
    if (!existing) {
      res.status(404).json({ error: "Ativo não encontrado." });
      return;
    }

    const body = req.body ?? {};
    const name = String(body.name ?? existing.name).trim();
    const category = String(body.category ?? existing.category).trim();
    const institution = String(body.institution ?? existing.institution).trim();
    const investedAmount = toFiniteNumber(body.invested_amount, existing.invested_amount) ?? existing.invested_amount;
    const applicationDate = isIsoDate(body.application_date)
      ? body.application_date
      : existing.application_date;
    const contractedRate = String(body.contracted_rate ?? existing.contracted_rate).trim();
    const rateValue = toFiniteNumber(body.rate_value, existing.rate_value) ?? existing.rate_value;
    const indexer = String(body.indexer ?? existing.indexer).trim();
    const maturityDate =
      body.maturity_date === null || body.maturity_date === ""
        ? null
        : isIsoDate(body.maturity_date)
          ? body.maturity_date
          : existing.maturity_date;
    const quantity = toFiniteNumber(body.quantity, existing.quantity) ?? existing.quantity;
    const notes = String(body.notes ?? existing.notes).trim();

    if (!name || !category || !institution || investedAmount < 0 || !contractedRate) {
      res.status(400).json({ error: "Dados inválidos para atualização do ativo." });
      return;
    }

    db.prepare(
      `UPDATE portfolio_assets
       SET name = ?, category = ?, institution = ?, invested_amount = ?, application_date = ?,
           contracted_rate = ?, rate_value = ?, indexer = ?, maturity_date = ?, quantity = ?,
           notes = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      name,
      category,
      institution,
      investedAmount,
      applicationDate,
      contractedRate,
      rateValue,
      indexer,
      maturityDate,
      quantity,
      notes,
      id
    );

    const updated = db.prepare("SELECT * FROM portfolio_assets WHERE id = ?").get(id);
    res.json({ asset: updated });
  });

  router.delete("/portfolio/assets/:id", (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "ID de ativo inválido." });
      return;
    }
    const db = getDb();
    const info = db.prepare("DELETE FROM portfolio_assets WHERE id = ?").run(id);
    if (info.changes === 0) {
      res.status(404).json({ error: "Ativo não encontrado." });
      return;
    }
    res.json({ ok: true });
  });

  router.post("/portfolio/transactions", (req: Request, res: Response) => {
    const body = req.body ?? {};
    const assetId = Number(body.asset_id);
    const type = body.type === "RESGATE" ? "RESGATE" : body.type === "APORTE" ? "APORTE" : null;
    const amount = toFiniteNumber(body.amount);
    const quantityDelta = toFiniteNumber(body.quantity_delta, 0) ?? 0;
    const txDate = body.tx_date;
    const notes = String(body.notes ?? "").trim();

    if (!Number.isInteger(assetId) || assetId <= 0 || !type || !amount || amount <= 0 || !isIsoDate(txDate)) {
      res.status(400).json({ error: "Parâmetros inválidos para movimentação da carteira." });
      return;
    }

    const db = getDb();
    const asset = db.prepare("SELECT * FROM portfolio_assets WHERE id = ?").get(assetId) as
      | PortfolioAsset
      | undefined;
    if (!asset) {
      res.status(404).json({ error: "Ativo não encontrado." });
      return;
    }

    if (type === "RESGATE" && amount > asset.invested_amount) {
      res.status(400).json({
        error: "O valor de resgate informado supera o capital aplicado cadastrado neste ativo.",
      });
      return;
    }

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO portfolio_transactions (asset_id, type, amount, quantity_delta, tx_date, notes)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(assetId, type, amount, quantityDelta, txDate, notes);

      const newAmount =
        type === "APORTE"
          ? asset.invested_amount + amount
          : Math.max(0, asset.invested_amount - amount);
      const newQty =
        type === "APORTE"
          ? asset.quantity + Math.max(0, quantityDelta)
          : Math.max(0, asset.quantity - Math.max(0, quantityDelta));

      db.prepare(
        `UPDATE portfolio_assets
         SET invested_amount = ?, quantity = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(newAmount, newQty, assetId);
    });

    tx();
    const updated = db.prepare("SELECT * FROM portfolio_assets WHERE id = ?").get(assetId);
    res.status(201).json({ asset: updated });
  });

  router.get("/portfolio/summary", async (_req: Request, res: Response) => {
    const db = getDb();
    const assets = db.prepare("SELECT * FROM portfolio_assets").all() as PortfolioAsset[];
    const [macro, tdData] = await Promise.all([
      getBcbMacroIndicators(false).catch(() => null),
      getTesouroOffers(false).catch(() => null),
    ]);
    const settings = getAllSettings(db);

    const selicBase = macro?.selicMeta ?? Number(settings.default_selic ?? 11.25);
    const cdiBase = macro?.cdiAnualizado ?? Number(settings.default_cdi ?? 11.15);
    const ipcaBase = macro?.ipca12m ?? Number(settings.default_ipca ?? 4.5);
    const todayIso = new Date().toISOString().slice(0, 10);
    const tdOffers = tdData?.offers ?? [];

    let totalInvested = 0;
    let totalEstimatedGross = 0;
    const byCategoryMap = new Map<string, { category: string; invested: number; estimated: number }>();

    const enrichedAssets = assets.map((asset) => {
      const days = Math.max(0, diffCalendarDays(asset.application_date, todayIso));
      const years = days / 365;

      let annualPct = asset.rate_value > 0 ? asset.rate_value : cdiBase;
      const idxLower = asset.indexer.toLowerCase();
      if (idxLower.includes("cdi")) {
        // Se rate_value >= 30 assume % do CDI (ex: 105% CDI), senão CDI + spread
        annualPct = asset.rate_value >= 30 ? cdiBase * (asset.rate_value / 100) : cdiBase + asset.rate_value;
      } else if (idxLower.includes("ipca")) {
        annualPct = ((1 + ipcaBase / 100) * (1 + asset.rate_value / 100) - 1) * 100;
      } else if (idxLower.includes("selic")) {
        annualPct = ((1 + selicBase / 100) * (1 + asset.rate_value / 100) - 1) * 100;
      } else if (idxLower.includes("poupan")) {
        annualPct = selicBase > 8.5 ? 6.1678 : selicBase * 0.7;
      }

      let grossCurrent = asset.invested_amount * Math.pow(1 + annualPct / 100, years);
      let valuationSource = "Taxa Contratada";
      let livePuVenda: number | null = null;

      // Sincronização automática com PU oficial vigente do Tesouro Transparente quando houver título e quantidade real
      if (asset.category === "Tesouro Direto" && asset.maturity_date && asset.quantity > 0) {
        const assetNameNorm = asset.name.toLowerCase();
        const match = tdOffers.find(
          (o) =>
            o.dataVencimento === asset.maturity_date &&
            (assetNameNorm.includes(o.tipoTitulo.toLowerCase()) ||
              o.tipoTitulo.toLowerCase().includes(assetNameNorm.replace(/\s+\d{4}.*/, "")))
        );
        if (match?.puVendaManha && asset.notes.includes("Sincronizado por quantidade")) {
          livePuVenda = match.puVendaManha;
          grossCurrent = asset.quantity * match.puVendaManha;
          valuationSource = "PU Oficial Tesouro Transparente";
        }
      }

      const gainReais = grossCurrent - asset.invested_amount;
      const gainPct = asset.invested_amount > 0 ? (gainReais / asset.invested_amount) * 100 : 0;

      totalInvested += asset.invested_amount;
      totalEstimatedGross += grossCurrent;

      const catEntry = byCategoryMap.get(asset.category) ?? {
        category: asset.category,
        invested: 0,
        estimated: 0,
      };
      catEntry.invested += asset.invested_amount;
      catEntry.estimated += grossCurrent;
      byCategoryMap.set(asset.category, catEntry);

      return {
        ...asset,
        daysElapsed: days,
        annualRateEstimatedPct: Number(annualPct.toFixed(2)),
        estimatedGrossValue: Number(grossCurrent.toFixed(2)),
        estimatedGainReais: Number(gainReais.toFixed(2)),
        estimatedGainPct: Number(gainPct.toFixed(2)),
        valuationSource,
        livePuVenda,
      };
    });

    // Projeção mensal da carteira total para 36 meses vs CDI
    const weightedAnnualPct =
      enrichedAssets.length > 0 && totalInvested > 0
        ? enrichedAssets.reduce(
            (acc, a) => acc + (a.invested_amount / totalInvested) * a.annualRateEstimatedPct,
            0
          )
        : cdiBase;

    const projectionSeries = [];
    for (let m = 0; m <= 36; m++) {
      const years = m / 12;
      const portGross = totalInvested * Math.pow(1 + weightedAnnualPct / 100, years);
      const cdiGross = totalInvested * Math.pow(1 + cdiBase / 100, years);
      projectionSeries.push({
        mes: m,
        carteiraEstimada: Number(portGross.toFixed(2)),
        cdiBenchmark: Number(cdiGross.toFixed(2)),
        capitalAplicado: Number(totalInvested.toFixed(2)),
      });
    }

    res.json({
      totalInvested: Number(totalInvested.toFixed(2)),
      totalEstimatedGross: Number(totalEstimatedGross.toFixed(2)),
      totalEstimatedGainReais: Number((totalEstimatedGross - totalInvested).toFixed(2)),
      totalEstimatedGainPct:
        totalInvested > 0
          ? Number((((totalEstimatedGross - totalInvested) / totalInvested) * 100).toFixed(2))
          : 0,
      weightedAnnualPct: Number(weightedAnnualPct.toFixed(2)),
      cdiReferencePct: cdiBase,
      distribution: Array.from(byCategoryMap.values()).map((d) => ({
        category: d.category,
        invested: Number(d.invested.toFixed(2)),
        estimated: Number(d.estimated.toFixed(2)),
        sharePct: totalInvested > 0 ? Number(((d.invested / totalInvested) * 100).toFixed(2)) : 0,
      })),
      assets: enrichedAssets,
      projectionSeries,
      methodologyNote:
        "Posições do Tesouro Direto com quantidade sincronizada são avaliadas pelo PU de venda oficial do Tesouro Transparente; demais ativos utilizam capitalização composta pela taxa contratada e indicadores BCB vigentes.",
    });
  });

  router.post("/portfolio/import-tesouro", (req: Request, res: Response) => {
    try {
      const body = req.body ?? {};
      const dryRun = Boolean(body.dryRun);
      const rows =
        typeof body.csvText === "string"
          ? parseTesouroStatementCsv(body.csvText)
          : Array.isArray(body.items)
            ? body.items
            : null;

      if (!rows || rows.length === 0) {
        res.status(400).json({ error: "Envie um arquivo CSV de extrato ou lista de títulos válidos." });
        return;
      }

      if (dryRun) {
        res.json({ preview: rows });
        return;
      }

      const db = getDb();
      const insertTx = db.transaction(() => {
        const insertAsset = db.prepare(
          `INSERT INTO portfolio_assets
          (name, category, institution, invested_amount, application_date, contracted_rate, rate_value, indexer, maturity_date, quantity, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const insertMove = db.prepare(
          `INSERT INTO portfolio_transactions (asset_id, type, amount, quantity_delta, tx_date, notes)
           VALUES (?, 'APORTE', ?, ?, ?, ?)`
        );

        let count = 0;
        for (const r of rows) {
          const amount = Number(r.invested_amount);
          const qty = Number(r.quantity ?? 1);
          if (!r.name || !Number.isFinite(amount) || amount <= 0) continue;
          const appDate = isIsoDate(r.application_date)
            ? r.application_date
            : new Date().toISOString().slice(0, 10);
          const info = insertAsset.run(
            String(r.name),
            "Tesouro Direto",
            String(r.institution || "Tesouro Direto"),
            amount,
            appDate,
            String(r.contracted_rate || "Taxa Oficial"),
            Number(r.rate_value ?? 0),
            String(r.indexer || "IPCA"),
            isIsoDate(r.maturity_date) ? r.maturity_date : null,
            qty > 0 ? qty : 1,
            String(r.notes || "Sincronizado por quantidade · Tesouro Direto")
          );
          insertMove.run(Number(info.lastInsertRowid), amount, qty > 0 ? qty : 1, appDate, "Importado do extrato Tesouro/B3");
          count++;
        }
        return count;
      });

      const importedCount = insertTx();
      logEvent("info", "portfolio", "Posições do Tesouro Direto importadas", { importedCount });
      res.status(201).json({ ok: true, importedCount });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Falha ao importar extrato do Tesouro Direto",
      });
    }
  });

  router.get("/portfolio/backup", (_req: Request, res: Response) => {
    const db = getDb();
    const assets = db.prepare("SELECT * FROM portfolio_assets").all();
    const transactions = db.prepare("SELECT * FROM portfolio_transactions").all();
    const settings = getAllSettings(db);
    res.json({
      exportedAt: new Date().toISOString(),
      version: 1,
      assets,
      transactions,
      settings,
    });
  });

  router.post("/portfolio/restore", (req: Request, res: Response) => {
    const body = req.body ?? {};
    if (!Array.isArray(body.assets)) {
      res.status(400).json({ error: "Arquivo de backup inválido: array 'assets' ausente." });
      return;
    }

    const db = getDb();
    const tx = db.transaction(() => {
      db.prepare("DELETE FROM portfolio_transactions").run();
      db.prepare("DELETE FROM portfolio_assets").run();

      const insertAsset = db.prepare(
        `INSERT INTO portfolio_assets
         (name, category, institution, invested_amount, application_date, contracted_rate, rate_value, indexer, maturity_date, quantity, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertMovement = db.prepare(
        `INSERT INTO portfolio_transactions (asset_id, type, amount, quantity_delta, tx_date, notes)
         VALUES (?, ?, ?, ?, ?, ?)`
      );

      for (const a of body.assets) {
        const amount = toFiniteNumber(a.invested_amount, 0) ?? 0;
        const appDate = isIsoDate(a.application_date)
          ? a.application_date
          : new Date().toISOString().slice(0, 10);
        const info = insertAsset.run(
          String(a.name || "Ativo"),
          String(a.category || "Outros"),
          String(a.institution || "Instituição"),
          Math.max(0, amount),
          appDate,
          String(a.contracted_rate || "100% CDI"),
          toFiniteNumber(a.rate_value, 100) ?? 100,
          String(a.indexer || "CDI"),
          isIsoDate(a.maturity_date) ? a.maturity_date : null,
          toFiniteNumber(a.quantity, 1) ?? 1,
          String(a.notes || "")
        );
        const newId = Number(info.lastInsertRowid);
        insertMovement.run(newId, "APORTE", Math.max(0.01, amount), 1, appDate, "Restaurado via backup");
      }
    });

    tx();
    res.json({ ok: true, restoredCount: body.assets.length });
  });

  // ── Auditoria, Configurações & Diagnósticos ─────────────────────────────────
  router.get("/audit", (_req: Request, res: Response) => {
    res.json(TECHNICAL_AUDIT_REPORT);
  });

  router.get("/settings", (_req: Request, res: Response) => {
    const db = getDb();
    res.json({ settings: getAllSettings(db) });
  });

  router.post("/settings", (req: Request, res: Response) => {
    const body = req.body ?? {};
    const db = getDb();
    const allowedKeys = [
      "default_selic",
      "default_cdi",
      "default_ipca",
      "cache_ttl_minutes",
      "investor_profile",
    ];
    for (const k of allowedKeys) {
      if (body[k] !== undefined) {
        setSetting(db, k, String(body[k]).slice(0, 80));
      }
    }
    res.json({ settings: getAllSettings(db) });
  });

  router.get("/diagnostics", (_req: Request, res: Response) => {
    const db = getDb();
    const caches = db.prepare("SELECT * FROM api_cache_meta ORDER BY fetched_at DESC").all();
    const logs = getRecentLogs(40);
    const dataDir = getDataDir();
    const files = fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : [];
    res.json({
      caches,
      logs,
      cacheFiles: files.map((name) => {
        const full = path.join(dataDir, name);
        const st = fs.statSync(full);
        return {
          name,
          isDir: st.isDirectory(),
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
        };
      }),
    });
  });

  router.post("/diagnostics/refresh-all", async (_req: Request, res: Response) => {
    try {
      const [tesouro, bcb] = await Promise.all([
        getTesouroOffers(true),
        getBcbMacroIndicators(true),
      ]);
      res.json({
        ok: true,
        tesouroOffersCount: tesouro.offers.length,
        tesouroLatestDate: tesouro.latestDate,
        bcbCdiDate: bcb.cdiDate,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao atualizar fontes oficiais",
      });
    }
  });

  router.get("/realtime/verify", async (_req: Request, res: Response) => {
    try {
      const report = await verifyInternetAndRealtime();
      res.json(report);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao verificar acesso à internet",
      });
    }
  });

  return router;
}
