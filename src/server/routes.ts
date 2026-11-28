import crypto from "crypto";
import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import fs from "fs";
import path from "path";
import { z } from "zod";
import type { InvestmentLot, PortfolioAsset, PortfolioTransaction } from "../types/finance.ts";
import { TECHNICAL_AUDIT_REPORT } from "./auditReport.ts";
import {
  authenticateUser,
  confirmRecoveryToken,
  createRecoveryToken,
  ensureEnvAdminUser,
  needsInitialSetup,
  registerStandardUser,
  setupInitialAdmin,
} from "./authService.ts";
import { getAllSettings, getDataDir, getDb, setSetting, writeAuditLog } from "./db.ts";
import {
  calculateB3CustodyRule,
  calculatePortfolioTax,
  diffCalendarDays,
  isValidIsoDate,
  redeemLotsFifo,
  roundMoney,
  roundRate,
  runInvestmentComparison,
  runInvestmentSimulation,
  runMarkToMarketAnalysis,
} from "./finance/taxAndCustody.ts";
import { parseTesouroStatementCsv } from "./finance/tesouroImporter.ts";
import { getRecentLogs, logEvent } from "./logger.ts";
import {
  ensureCsrfToken,
  getClientIp,
  isHttpsRequest,
  requireAdmin,
  requireAuth,
  resolveSessionFromRequest,
  signSessionToken,
  verifyCsrf,
} from "./middleware/auth.ts";
import { evaluateSmartAlerts } from "./services/alertsService.ts";
import { getBcbMacroIndicators } from "./services/bcbService.ts";
import { analyzeCvmFunds, getCvmClasses, searchCvmFunds } from "./services/cvmService.ts";
import { getMarketIndicatorsSummary } from "./services/marketIndicatorsService.ts";
import { getMarketNews } from "./services/marketNewsService.ts";
import { getMarketPublications } from "./services/publicationsService.ts";
import { verifyInternetAndRealtime } from "./services/realtimeService.ts";
import {
  AiConfigurationError,
  analyzeNewsWithAi,
  askSavioChat,
  assertAiConfigured,
  generateDailyBulletinWithAi,
} from "./services/savioAiService.ts";
import {
  getTesouroAllSeriesKeys,
  getTesouroHistory,
  getTesouroIndexComparison,
  getTesouroOffers,
  runTesouroHistoricalBacktest,
} from "./services/tesouroService.ts";

const isoDateSchema = z
  .string()
  .refine((v) => isValidIsoDate(v), { message: "Data inválida (esperado YYYY-MM-DD real)." });

const authCredentialsSchema = z.object({
  email: z.string().trim().email("E-mail inválido.").max(180),
  password: z.string().min(8, "A senha deve ter pelo menos 8 caracteres.").max(128),
  name: z.string().trim().min(2, "Informe o nome.").max(120).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email("E-mail inválido.").max(180),
  password: z.string().min(1, "Informe a senha.").max(128),
});

const recoveryRequestSchema = z.object({
  email: z.string().trim().email("E-mail inválido.").max(180),
});

const recoveryConfirmSchema = z.object({
  email: z.string().trim().email("E-mail inválido.").max(180),
  token: z.string().trim().min(16).max(128),
  newPassword: z.string().min(8, "A nova senha deve ter pelo menos 8 caracteres.").max(128),
});

const mtmSchema = z.object({
  tipoTitulo: z.string().trim().min(2).max(120),
  dataVencimento: isoDateSchema,
  dataAplicacao: isoDateSchema,
  valorAplicado: z.coerce.number().finite().positive().max(1_000_000_000),
});

const backtestSchema = z.object({
  tipoTitulo: z.string().trim().min(2).max(120),
  dataVencimento: isoDateSchema,
  dataInicio: isoDateSchema,
  valorInicial: z.coerce.number().finite().positive().max(1_000_000_000),
  aporteMensal: z.coerce.number().finite().min(0).max(100_000_000).default(0),
});

const simulateSchema = z
  .object({
    valorInicial: z.coerce.number().finite().min(0).max(1_000_000_000),
    aporteMensal: z.coerce.number().finite().min(0).max(100_000_000).default(0),
    frequenciaAporte: z
      .enum(["mensal", "trimestral", "semestral", "anual", "unico"])
      .default("mensal"),
    tipoTitulo: z.string().trim().min(2).max(120).default("Tesouro Prefixado"),
    taxaContratadaPct: z.coerce.number().finite().min(-50).max(200),
    dataAplicacao: isoDateSchema,
    dataVencimento: isoDateSchema,
    inflacaoAnualPct: z.coerce.number().finite().min(-20).max(200).default(4.5),
    selicAnualPct: z.coerce.number().finite().min(0).max(200).default(11.25),
    taxaAdicionalAnualPct: z.coerce.number().finite().min(0).max(50).default(0),
    resgateAntecipado: z.boolean().default(false),
  })
  .refine((d) => d.valorInicial > 0 || d.aporteMensal > 0, {
    message: "Informe valor inicial ou aporte recorrente maior que zero.",
  })
  .refine((d) => d.dataVencimento > d.dataAplicacao, {
    message: "A data de vencimento deve ser posterior à data de aplicação.",
  });

const compareSchema = z.object({
  valorInicial: z.coerce.number().finite().min(0).max(1_000_000_000),
  aporteMensal: z.coerce.number().finite().min(0).max(100_000_000).default(0),
  prazoDias: z.coerce.number().finite().int().min(1).max(36500),
  cdiAnualPct: z.coerce.number().finite().min(0).max(200),
  selicAnualPct: z.coerce.number().finite().min(0).max(200),
  inflacaoAnualPct: z.coerce.number().finite().min(-20).max(200),
  ativos: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        nome: z.string().min(1).max(140),
        categoria: z.enum([
          "tesouro_selic",
          "tesouro_prefixado",
          "tesouro_ipca",
          "cdb",
          "lci",
          "lca",
          "poupanca",
          "fundo_rf",
          "cdi",
        ]),
        taxaInformada: z.coerce.number().finite().min(-50).max(1000),
        modoTaxa: z.enum([
          "pct_cdi",
          "prefixado_aa",
          "ipca_mais",
          "selic_mais",
          "regra_oficial",
        ]),
        taxaAdminAnualPct: z.coerce.number().finite().min(0).max(20).optional(),
        isentoIR: z.boolean().optional(),
        origemTaxa: z.enum(["mercado_oficial", "usuario"]),
      })
    )
    .min(1)
    .max(20),
});

const portfolioAssetCreateSchema = z.object({
  name: z.string().trim().min(1, "Nome obrigatório.").max(140),
  category: z.string().trim().min(1, "Categoria obrigatória.").max(80),
  institution: z.string().trim().min(1, "Instituição obrigatória.").max(120),
  invested_amount: z.coerce.number().finite().positive("Valor aplicado deve ser > 0."),
  application_date: isoDateSchema,
  contracted_rate: z.string().trim().min(1, "Taxa contratada obrigatória.").max(80),
  rate_value: z.coerce.number().finite().min(-50).max(1000).default(0),
  indexer: z.string().trim().min(1).max(40).default("CDI"),
  maturity_date: z
    .union([isoDateSchema, z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v)),
  quantity: z.coerce.number().finite().min(0).max(1_000_000_000).default(1),
  notes: z.string().trim().max(500).default(""),
});

const portfolioAssetUpdateSchema = portfolioAssetCreateSchema.partial();

const portfolioTransactionSchema = z.object({
  asset_id: z.coerce.number().int().positive(),
  type: z.enum(["APORTE", "RESGATE"]),
  amount: z.coerce.number().finite().positive(),
  quantity_delta: z.coerce.number().finite().min(0).default(0),
  tx_date: isoDateSchema,
  notes: z.string().trim().max(300).default(""),
});

const restoreBackupSchema = z.object({
  confirmReplace: z.literal(true, {
    message: "Confirmação explícita obrigatória para restauração destrutiva.",
  }),
  checksumSha256: z.string().length(64).optional(),
  assets: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(140),
        category: z.string().trim().min(1).max(80).default("Outros"),
        institution: z.string().trim().min(1).max(120).default("Instituição"),
        invested_amount: z.coerce.number().finite().min(0),
        application_date: isoDateSchema,
        contracted_rate: z.string().trim().min(1).max(80).default("100% CDI"),
        rate_value: z.coerce.number().finite().min(-50).max(1000).default(100),
        indexer: z.string().trim().min(1).max(40).default("CDI"),
        maturity_date: z
          .union([isoDateSchema, z.literal(""), z.null()])
          .optional()
          .transform((v) => (v === "" || v === undefined ? null : v)),
        quantity: z.coerce.number().finite().min(0).default(1),
        notes: z.string().trim().max(500).default(""),
      })
    )
    .max(5000),
  settings: z.record(z.string(), z.string().max(80)).optional(),
});

const clearPortfolioSchema = z
  .object({
    confirmClear: z.literal(true, {
      message: "Confirmação explícita obrigatória para limpar a carteira.",
    }),
    scope: z.enum(["all", "category", "selected"]).default("all"),
    category: z.string().trim().min(1).max(80).optional(),
    assetIds: z.array(z.coerce.number().int().positive()).max(500).optional(),
  })
  .refine((d) => d.scope !== "category" || Boolean(d.category), {
    message: "Informe a categoria para limpeza.",
  })
  .refine((d) => d.scope !== "selected" || (Array.isArray(d.assetIds) && d.assetIds.length > 0), {
    message: "Selecione ao menos um ativo para limpar.",
  });

const settingsSchema = z.object({
  default_selic: z.coerce.number().finite().min(0).max(100).optional(),
  default_cdi: z.coerce.number().finite().min(0).max(100).optional(),
  default_ipca: z.coerce.number().finite().min(-20).max(100).optional(),
  cache_ttl_minutes: z.coerce.number().finite().int().min(5).max(1440).optional(),
  investor_profile: z.enum(["Conservador", "Moderado", "Arrojado"]).optional(),
});

const alertRuleCreateSchema = z.object({
  name: z.string().trim().min(3, "Informe um nome para a regra de alerta.").max(140),
  rule_type: z.enum([
    "TESOURO_PRE_TAXA",
    "TESOURO_IPCA_TAXA",
    "SELIC_MUDANCA",
    "IPCA_LIMITE",
    "VENCIMENTO_PROXIMO",
    "NOTICIA_CARTEIRA",
    "OPORTUNIDADE_CDI",
  ]),
  threshold_value: z.coerce.number().finite().min(-20).max(1000),
  notes: z.string().trim().max(300).default(""),
});

const alertRulePatchSchema = z.object({
  enabled: z.boolean().optional(),
  threshold_value: z.coerce.number().finite().min(-20).max(1000).optional(),
});

const marketCompareSchema = z.object({
  valorInicial: z.coerce.number().finite().positive().max(1_000_000_000).default(10000),
  aporteMensal: z.coerce.number().finite().min(0).max(100_000_000).default(0),
  prazoDias: z.coerce.number().finite().int().min(30).max(18250).default(730),
  includePortfolio: z.boolean().default(true),
});

const aiNewsAnalysisSchema = z.object({
  newsId: z.string().trim().max(64).optional(),
  focusQuestion: z.string().trim().max(400).optional(),
});

const aiChatSchema = z.object({
  question: z.string().trim().min(2, "Digite uma pergunta para o CHAT SAVIO.").max(600),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "model"]),
        text: z.string().max(1200),
      })
    )
    .max(10)
    .default([]),
});

function setSessionCookieSecurity(req: Request): void {
  const isHttps = isHttpsRequest(req);
  req.session.cookie.httpOnly = true;
  req.session.cookie.secure = isHttps;
  req.session.cookie.sameSite = isHttps ? "none" : "lax";
  req.session.cookie.maxAge = 8 * 60 * 60 * 1000;
}

function saveSessionAsync(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve()));
  });
}

function regenerateSessionAsync(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => (err ? reject(err) : resolve()));
  });
}

function computeAssetProjection(
  asset: PortfolioAsset,
  macro: { selicBase: number; cdiBase: number; ipcaBase: number },
  tdOffers: Array<{
    tipoTitulo: string;
    dataVencimento: string;
    puVendaManha: number | null;
  }>,
  todayIso: string
) {
  const days = Math.max(0, diffCalendarDays(asset.application_date, todayIso));
  const years = days / 365;

  let annualPct = asset.rate_value > 0 ? asset.rate_value : macro.cdiBase;
  const idxLower = asset.indexer.toLowerCase();
  if (idxLower.includes("cdi")) {
    annualPct =
      asset.rate_value >= 30 ? macro.cdiBase * (asset.rate_value / 100) : macro.cdiBase + asset.rate_value;
  } else if (idxLower.includes("ipca")) {
    annualPct = ((1 + macro.ipcaBase / 100) * (1 + asset.rate_value / 100) - 1) * 100;
  } else if (idxLower.includes("selic")) {
    annualPct = ((1 + macro.selicBase / 100) * (1 + asset.rate_value / 100) - 1) * 100;
  } else if (idxLower.includes("poupan")) {
    annualPct = macro.selicBase > 8.5 ? 6.1678 : macro.selicBase * 0.7;
  }

  let grossCurrent = asset.invested_amount * Math.pow(1 + annualPct / 100, years);
  let valuationSource = "Taxa Contratada";
  let livePuVenda: number | null = null;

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

  return { days, years, annualPct, grossCurrent, valuationSource, livePuVenda };
}

export function createApiRouter(options?: { disableRateLimit?: boolean }): Router {
  const router = Router();
  const db = getDb();
  ensureEnvAdminUser(db);

  const authLimiter = options?.disableRateLimit
    ? (_req: Request, _res: Response, next: () => void) => next()
    : rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 25,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: "Muitas tentativas de autenticação. Aguarde 15 minutos." },
      });

  router.get("/health", (_req: Request, res: Response) => {
    res.json({ ok: true, brand: "SAVIO CDI", timestamp: new Date().toISOString() });
  });

  // ── Autenticação & Sessões (SAVIO CDI) ──────────────────────────────────────
  router.get("/auth/me", async (req: Request, res: Response) => {
    const currentDb = getDb();
    ensureEnvAdminUser(currentDb);
    const setupNeeded = needsInitialSetup(currentDb);
    const resolved = resolveSessionFromRequest(req);
    const csrfToken = resolved?.csrfToken || ensureCsrfToken(req);

    if (!resolved) {
      await saveSessionAsync(req).catch(() => {});
      res.json({
        authenticated: false,
        needsSetup: setupNeeded,
        user: null,
        csrfToken,
      });
      return;
    }

    const user = currentDb
      .prepare("SELECT id, email, name, role FROM users WHERE id = ?")
      .get(resolved.userId) as
      | { id: number; email: string; name: string; role: "admin" | "user" }
      | undefined;

    if (!user) {
      res.json({
        authenticated: false,
        needsSetup: setupNeeded,
        user: null,
        csrfToken,
      });
      return;
    }

    await saveSessionAsync(req).catch(() => {});
    res.json({
      authenticated: true,
      needsSetup: false,
      user,
      csrfToken,
      sessionToken: signSessionToken(resolved.sid),
    });
  });

  router.post("/auth/setup", authLimiter, async (req: Request, res: Response) => {
    const parsed = authCredentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Dados inválidos." });
      return;
    }

    try {
      const currentDb = getDb();
      if (!needsInitialSetup(currentDb)) {
        res.status(409).json({ error: "A conta administradora inicial já foi configurada." });
        return;
      }

      const user = await setupInitialAdmin(currentDb, {
        email: parsed.data.email,
        name: parsed.data.name || "Administrador SAVIO CDI",
        password: parsed.data.password,
        ipAddress: getClientIp(req),
        requestId: req.requestId,
      });

      await regenerateSessionAsync(req);
      req.session.userId = user.id;
      req.session.userRole = user.role;
      const csrfToken = ensureCsrfToken(req);
      setSessionCookieSecurity(req);
      await saveSessionAsync(req);
      const sessionToken = signSessionToken(req.sessionID);

      res.status(201).json({ ok: true, user, csrfToken, sessionToken });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Não foi possível concluir a configuração inicial.",
      });
    }
  });

  router.post("/auth/register", authLimiter, async (req: Request, res: Response) => {
    const parsed = authCredentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Dados inválidos." });
      return;
    }

    try {
      const currentDb = getDb();
      const user = await registerStandardUser(currentDb, {
        email: parsed.data.email,
        name: parsed.data.name || parsed.data.email.split("@")[0],
        password: parsed.data.password,
        ipAddress: getClientIp(req),
        requestId: req.requestId,
      });

      await regenerateSessionAsync(req);
      req.session.userId = user.id;
      req.session.userRole = user.role;
      const csrfToken = ensureCsrfToken(req);
      setSessionCookieSecurity(req);
      await saveSessionAsync(req);
      const sessionToken = signSessionToken(req.sessionID);

      res.status(201).json({ ok: true, user, csrfToken, sessionToken });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Falha ao criar usuário.",
      });
    }
  });

  router.post("/auth/login", authLimiter, async (req: Request, res: Response) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Credenciais inválidas." });
      return;
    }

    const currentDb = getDb();
    ensureEnvAdminUser(currentDb);
    const result = await authenticateUser(currentDb, {
      email: parsed.data.email,
      password: parsed.data.password,
      ipAddress: getClientIp(req),
      requestId: req.requestId,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }

    await regenerateSessionAsync(req);
    req.session.userId = result.user.id;
    req.session.userRole = result.user.role;
    const csrfToken = ensureCsrfToken(req);
    setSessionCookieSecurity(req);
    await saveSessionAsync(req);
    const sessionToken = signSessionToken(req.sessionID);

    res.json({ ok: true, user: result.user, csrfToken, sessionToken });
  });

  router.post("/auth/logout", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const currentDb = getDb();
    if (req.authUser) {
      writeAuditLog(currentDb, {
        userId: req.authUser.id,
        action: "LOGOUT",
        entity: "users",
        entityId: req.authUser.id,
        ipAddress: getClientIp(req),
        requestId: req.requestId,
      });
    }

    const sidToDelete = req.resolvedSession?.sid || req.sessionID;
    if (sidToDelete) {
      currentDb.prepare("DELETE FROM sessions WHERE sid = ?").run(sidToDelete);
    }

    if (req.session) {
      req.session.destroy(() => {
        res.clearCookie("savio_cdi.sid");
        res.json({ ok: true });
      });
      return;
    }
    res.clearCookie("savio_cdi.sid");
    res.json({ ok: true });
  });

  router.post("/auth/recovery/request", authLimiter, (req: Request, res: Response) => {
    const parsed = recoveryRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "E-mail inválido." });
      return;
    }
    const currentDb = getDb();
    const token = createRecoveryToken(
      currentDb,
      parsed.data.email,
      getClientIp(req),
      req.requestId
    );
    if (token) {
      logEvent("info", "auth", "Token de recuperação gerado no servidor (uso administrativo local)", {
        email: parsed.data.email,
        expiresInMinutes: 15,
      });
    }
    res.json({
      ok: true,
      message:
        "Se a conta existir, o token temporário de recuperação (15 min) foi gerado nos registros seguros do servidor.",
    });
  });

  router.post("/auth/recovery/confirm", authLimiter, async (req: Request, res: Response) => {
    const parsed = recoveryConfirmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Dados de recuperação inválidos." });
      return;
    }

    const currentDb = getDb();
    const ok = await confirmRecoveryToken(currentDb, {
      email: parsed.data.email,
      token: parsed.data.token,
      newPassword: parsed.data.newPassword,
      ipAddress: getClientIp(req),
      requestId: req.requestId,
    });

    if (!ok) {
      res.status(400).json({ error: "Token de recuperação inválido ou expirado." });
      return;
    }

    res.json({ ok: true, message: "Senha redefinida com sucesso." });
  });

  // ── Tesouro Direto (Público / Leitura Oficial) ──────────────────────────────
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
      const inicio =
        typeof req.query.inicio === "string" && isValidIsoDate(req.query.inicio)
          ? req.query.inicio
          : undefined;
      const fim =
        typeof req.query.fim === "string" && isValidIsoDate(req.query.fim)
          ? req.query.fim
          : undefined;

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
      const inicio =
        typeof req.query.inicio === "string" && isValidIsoDate(req.query.inicio)
          ? req.query.inicio
          : undefined;
      const fim =
        typeof req.query.fim === "string" && isValidIsoDate(req.query.fim)
          ? req.query.fim
          : undefined;
      const data = await getTesouroIndexComparison({ inicio, fim });
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao comparar indexadores do Tesouro Direto",
      });
    }
  });

  router.post("/tesouro/mtm", async (req: Request, res: Response) => {
    const parsed = mtmSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Parâmetros inválidos para marcação a mercado.",
      });
      return;
    }

    try {
      const { points, source, fetchedAt } = await getTesouroHistory({
        tipoTitulo: parsed.data.tipoTitulo,
        dataVencimento: parsed.data.dataVencimento,
      });
      const result = runMarkToMarketAnalysis({
        tipoTitulo: parsed.data.tipoTitulo,
        dataVencimento: parsed.data.dataVencimento,
        dataAplicacao: parsed.data.dataAplicacao,
        valorAplicado: parsed.data.valorAplicado,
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
    const parsed = backtestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Parâmetros inválidos para backtest histórico.",
      });
      return;
    }

    try {
      const result = await runTesouroHistoricalBacktest(parsed.data);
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
    const parsed = simulateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Parâmetros inválidos para simulação.",
      });
      return;
    }

    try {
      const result = runInvestmentSimulation(parsed.data);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Erro ao executar simulação",
      });
    }
  });

  router.post("/compare", (req: Request, res: Response) => {
    const parsed = compareSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Parâmetros inválidos para comparação.",
      });
      return;
    }

    try {
      const results = runInvestmentComparison(parsed.data);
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
      const q = typeof req.query.q === "string" ? req.query.q.slice(0, 80) : "";
      const classe = typeof req.query.classe === "string" ? req.query.classe.slice(0, 80) : "";
      const limitNum = Number(req.query.limit ?? 40);
      const limit = Number.isFinite(limitNum) ? Math.min(Math.max(1, limitNum), 100) : 40;
      const funds = await searchCvmFunds({ q, classe, limit });
      res.json({ funds });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao buscar fundos na CVM",
      });
    }
  });

  router.post("/cvm/analyze", async (req: Request, res: Response) => {
    const schema = z.object({
      cnpjs: z.array(z.string().trim().min(8).max(24)).min(1).max(8),
      meses: z.coerce.number().int().min(1).max(12).default(6),
      refresh: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Selecione entre 1 e 8 fundos válidos para análise." });
      return;
    }

    try {
      const data = await analyzeCvmFunds({
        cnpjs: parsed.data.cnpjs,
        meses: parsed.data.meses,
        forceRefresh: parsed.data.refresh,
      });
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao analisar cotas diárias da CVM",
      });
    }
  });

  // ── Minha Carteira (Protegida por Autenticação + Isolamento por Usuário) ───
  router.get("/portfolio/assets", requireAuth, (req: Request, res: Response) => {
    const currentDb = getDb();
    const userId = req.authUser!.id;
    const assets = currentDb
      .prepare(
        "SELECT * FROM portfolio_assets WHERE user_id = ? ORDER BY updated_at DESC, id DESC"
      )
      .all(userId) as PortfolioAsset[];
    const transactions = currentDb
      .prepare(
        `SELECT t.* FROM portfolio_transactions t
         INNER JOIN portfolio_assets a ON a.id = t.asset_id
         WHERE a.user_id = ?
         ORDER BY t.tx_date DESC, t.id DESC`
      )
      .all(userId) as PortfolioTransaction[];
    const lots = currentDb
      .prepare(
        `SELECT l.* FROM investment_lots l
         INNER JOIN portfolio_assets a ON a.id = l.asset_id
         WHERE a.user_id = ? AND l.remaining_principal > 0
         ORDER BY l.application_date ASC`
      )
      .all(userId);
    res.json({ assets, transactions, lots });
  });

  router.get("/portfolio/lots", requireAuth, (req: Request, res: Response) => {
    const currentDb = getDb();
    const userId = req.authUser!.id;
    const todayIso = new Date().toISOString().slice(0, 10);
    const rows = currentDb
      .prepare(
        `SELECT l.*, a.name as asset_name, a.category, a.indexer, a.rate_value, a.maturity_date, a.notes as asset_notes
         FROM investment_lots l
         INNER JOIN portfolio_assets a ON a.id = l.asset_id
         WHERE a.user_id = ? AND l.remaining_principal > 0
         ORDER BY l.application_date ASC`
      )
      .all(userId) as Array<{
      id: string;
      asset_id: number;
      application_date: string;
      remaining_principal: number;
      remaining_quantity: number;
      asset_name: string;
      category: string;
      indexer: string;
      rate_value: number;
    }>;

    const settings = getAllSettings(currentDb);
    const cdiBase = Number(settings.default_cdi ?? 11.15);
    const ipcaBase = Number(settings.default_ipca ?? 4.5);
    const selicBase = Number(settings.default_selic ?? 11.25);

    const lotInputs: InvestmentLot[] = rows.map((r) => {
      const days = Math.max(0, diffCalendarDays(r.application_date, todayIso));
      const years = days / 365;
      let annualPct = r.rate_value > 0 ? r.rate_value : cdiBase;
      const idx = r.indexer.toLowerCase();
      if (idx.includes("cdi")) {
        annualPct = r.rate_value >= 30 ? cdiBase * (r.rate_value / 100) : cdiBase + r.rate_value;
      } else if (idx.includes("ipca")) {
        annualPct = ((1 + ipcaBase / 100) * (1 + r.rate_value / 100) - 1) * 100;
      } else if (idx.includes("selic")) {
        annualPct = ((1 + selicBase / 100) * (1 + r.rate_value / 100) - 1) * 100;
      }
      const gross = r.remaining_principal * Math.pow(1 + annualPct / 100, years);
      return {
        id: r.id,
        assetId: r.asset_id,
        applicationDate: r.application_date,
        principal: r.remaining_principal,
        currentGrossValue: gross,
        accumulatedProfit: gross - r.remaining_principal,
        redemptionDate: todayIso,
      };
    });

    const valuation = calculatePortfolioTax(lotInputs, { redemptionDate: todayIso });
    res.json({ valuation, lotsMeta: rows });
  });

  router.post("/portfolio/assets", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const parsed = portfolioAssetCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Campos inválidos para cadastro do ativo.",
      });
      return;
    }

    const data = parsed.data;
    const userId = req.authUser!.id;
    const currentDb = getDb();

    const insertTx = currentDb.transaction(() => {
      const info = currentDb
        .prepare(
          `INSERT INTO portfolio_assets
          (user_id, name, category, institution, invested_amount, application_date, contracted_rate, rate_value, indexer, maturity_date, quantity, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          userId,
          data.name,
          data.category,
          data.institution,
          data.invested_amount,
          data.application_date,
          data.contracted_rate,
          data.rate_value,
          data.indexer,
          data.maturity_date ?? null,
          data.quantity,
          data.notes
        );

      const assetId = Number(info.lastInsertRowid);
      const lotId = `LOT-${assetId}-${crypto.randomBytes(4).toString("hex")}`;
      const qty = data.quantity > 0 ? data.quantity : 1;

      currentDb
        .prepare(
          `INSERT INTO investment_lots
           (id, asset_id, user_id, application_date, principal, remaining_principal, quantity, remaining_quantity, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          lotId,
          assetId,
          userId,
          data.application_date,
          data.invested_amount,
          data.invested_amount,
          qty,
          qty,
          "Aporte inicial"
        );

      currentDb
        .prepare(
          `INSERT INTO portfolio_transactions (asset_id, user_id, lot_id, type, amount, quantity_delta, tx_date, notes)
           VALUES (?, ?, ?, 'APORTE', ?, ?, ?, ?)`
        )
        .run(assetId, userId, lotId, data.invested_amount, qty, data.application_date, "Aporte inicial");

      writeAuditLog(currentDb, {
        userId,
        action: "ASSET_CREATE",
        entity: "portfolio_assets",
        entityId: assetId,
        newData: { name: data.name, invested_amount: data.invested_amount, lotId },
        ipAddress: getClientIp(req),
        requestId: req.requestId,
      });

      return assetId;
    });

    const newId = insertTx();
    const created = currentDb.prepare("SELECT * FROM portfolio_assets WHERE id = ?").get(newId);
    logEvent("info", "portfolio", "Ativo adicionado à carteira", { id: newId, userId });
    res.status(201).json({ asset: created });
  });

  router.put("/portfolio/assets/:id", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "ID de ativo inválido." });
      return;
    }

    const parsed = portfolioAssetUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Dados inválidos para atualização do ativo.",
      });
      return;
    }

    const userId = req.authUser!.id;
    const currentDb = getDb();
    const existing = currentDb
      .prepare("SELECT * FROM portfolio_assets WHERE id = ? AND user_id = ?")
      .get(id, userId) as PortfolioAsset | undefined;
    if (!existing) {
      res.status(404).json({ error: "Ativo não encontrado para este usuário." });
      return;
    }

    const patch = parsed.data;
    const next = {
      name: patch.name ?? existing.name,
      category: patch.category ?? existing.category,
      institution: patch.institution ?? existing.institution,
      invested_amount: patch.invested_amount ?? existing.invested_amount,
      application_date: patch.application_date ?? existing.application_date,
      contracted_rate: patch.contracted_rate ?? existing.contracted_rate,
      rate_value: patch.rate_value ?? existing.rate_value,
      indexer: patch.indexer ?? existing.indexer,
      maturity_date: patch.maturity_date !== undefined ? patch.maturity_date : existing.maturity_date,
      quantity: patch.quantity ?? existing.quantity,
      notes: patch.notes ?? existing.notes,
    };

    currentDb
      .prepare(
        `UPDATE portfolio_assets
         SET name = ?, category = ?, institution = ?, invested_amount = ?, application_date = ?,
             contracted_rate = ?, rate_value = ?, indexer = ?, maturity_date = ?, quantity = ?,
             notes = ?, updated_at = datetime('now')
         WHERE id = ? AND user_id = ?`
      )
      .run(
        next.name,
        next.category,
        next.institution,
        next.invested_amount,
        next.application_date,
        next.contracted_rate,
        next.rate_value,
        next.indexer,
        next.maturity_date,
        next.quantity,
        next.notes,
        id,
        userId
      );

    writeAuditLog(currentDb, {
      userId,
      action: "ASSET_UPDATE",
      entity: "portfolio_assets",
      entityId: id,
      previousData: existing,
      newData: next,
      ipAddress: getClientIp(req),
      requestId: req.requestId,
    });

    const updated = currentDb.prepare("SELECT * FROM portfolio_assets WHERE id = ?").get(id);
    res.json({ asset: updated });
  });

  router.delete("/portfolio/assets/:id", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "ID de ativo inválido." });
      return;
    }

    const userId = req.authUser!.id;
    const currentDb = getDb();
    const existing = currentDb
      .prepare("SELECT * FROM portfolio_assets WHERE id = ? AND user_id = ?")
      .get(id, userId) as PortfolioAsset | undefined;

    if (!existing) {
      res.status(404).json({ error: "Ativo não encontrado para este usuário." });
      return;
    }

    currentDb.prepare("DELETE FROM portfolio_assets WHERE id = ? AND user_id = ?").run(id, userId);

    writeAuditLog(currentDb, {
      userId,
      action: "ASSET_DELETE",
      entity: "portfolio_assets",
      entityId: id,
      previousData: existing,
      ipAddress: getClientIp(req),
      requestId: req.requestId,
    });

    res.json({ ok: true });
  });

  router.post("/portfolio/transactions", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const parsed = portfolioTransactionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Parâmetros inválidos para movimentação.",
      });
      return;
    }

    const { asset_id: assetId, type, amount, quantity_delta: quantityDelta, tx_date: txDate, notes } =
      parsed.data;
    const userId = req.authUser!.id;
    const currentDb = getDb();

    const asset = currentDb
      .prepare("SELECT * FROM portfolio_assets WHERE id = ? AND user_id = ?")
      .get(assetId, userId) as PortfolioAsset | undefined;

    if (!asset) {
      res.status(404).json({ error: "Ativo não encontrado para este usuário." });
      return;
    }

    if (type === "RESGATE" && amount > asset.invested_amount) {
      res.status(400).json({
        error: "O valor de resgate informado supera o capital aplicado cadastrado neste ativo.",
      });
      return;
    }

    const tx = currentDb.transaction(() => {
      if (type === "APORTE") {
        const lotId = `LOT-${assetId}-${crypto.randomBytes(4).toString("hex")}`;
        const qty = quantityDelta > 0 ? quantityDelta : 0;
        currentDb
          .prepare(
            `INSERT INTO investment_lots
             (id, asset_id, user_id, application_date, principal, remaining_principal, quantity, remaining_quantity, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(lotId, assetId, userId, txDate, amount, amount, qty, qty, notes || "Novo aporte");

        currentDb
          .prepare(
            `INSERT INTO portfolio_transactions (asset_id, user_id, lot_id, type, amount, quantity_delta, tx_date, notes)
             VALUES (?, ?, ?, 'APORTE', ?, ?, ?, ?)`
          )
          .run(assetId, userId, lotId, amount, qty, txDate, notes);
      } else {
        // Baixa FIFO nos lotes do ativo
        const dbLots = currentDb
          .prepare(
            `SELECT * FROM investment_lots
             WHERE asset_id = ? AND user_id = ? AND remaining_principal > 0
             ORDER BY application_date ASC, id ASC`
          )
          .all(assetId, userId) as Array<{
          id: string;
          asset_id: number;
          application_date: string;
          remaining_principal: number;
          remaining_quantity: number;
        }>;

        const lotInputs: InvestmentLot[] = dbLots.map((l) => ({
          id: l.id,
          assetId: l.asset_id,
          applicationDate: l.application_date,
          principal: l.remaining_principal,
          currentGrossValue: l.remaining_principal,
          accumulatedProfit: 0,
        }));

        const fifo = redeemLotsFifo(lotInputs, amount, txDate);
        const remainingMap = new Map(fifo.remainingLots.map((l) => [l.id, l.principal]));

        for (const l of dbLots) {
          const nextRem = remainingMap.get(l.id) ?? 0;
          const ratio = l.remaining_principal > 0 ? nextRem / l.remaining_principal : 0;
          currentDb
            .prepare(
              `UPDATE investment_lots
               SET remaining_principal = ?, remaining_quantity = ?, updated_at = datetime('now')
               WHERE id = ?`
            )
            .run(nextRem, roundMoney(l.remaining_quantity * ratio), l.id);
        }

        currentDb
          .prepare(
            `INSERT INTO portfolio_transactions (asset_id, user_id, lot_id, type, amount, quantity_delta, tx_date, notes)
             VALUES (?, ?, ?, 'RESGATE', ?, ?, ?, ?)`
          )
          .run(
            assetId,
            userId,
            fifo.consumedLots[0]?.id ?? null,
            amount,
            quantityDelta,
            txDate,
            notes || "Resgate FIFO (PEPS)"
          );
      }

      const newAmount =
        type === "APORTE"
          ? roundMoney(asset.invested_amount + amount)
          : roundMoney(Math.max(0, asset.invested_amount - amount));
      const newQty =
        type === "APORTE"
          ? asset.quantity + Math.max(0, quantityDelta)
          : Math.max(0, asset.quantity - Math.max(0, quantityDelta));

      currentDb
        .prepare(
          `UPDATE portfolio_assets
           SET invested_amount = ?, quantity = ?, updated_at = datetime('now')
           WHERE id = ? AND user_id = ?`
        )
        .run(newAmount, newQty, assetId, userId);

      writeAuditLog(currentDb, {
        userId,
        action: `TRANSACTION_${type}`,
        entity: "portfolio_transactions",
        entityId: assetId,
        previousData: { invested_amount: asset.invested_amount },
        newData: { type, amount, txDate, new_invested_amount: newAmount },
        ipAddress: getClientIp(req),
        requestId: req.requestId,
      });
    });

    tx();
    const updated = currentDb.prepare("SELECT * FROM portfolio_assets WHERE id = ?").get(assetId);
    res.status(201).json({ asset: updated });
  });

  router.get("/portfolio/summary", requireAuth, async (req: Request, res: Response) => {
    const currentDb = getDb();
    const userId = req.authUser!.id;
    const assets = currentDb
      .prepare("SELECT * FROM portfolio_assets WHERE user_id = ?")
      .all(userId) as PortfolioAsset[];
    const dbLots = currentDb
      .prepare(
        "SELECT * FROM investment_lots WHERE user_id = ? AND remaining_principal > 0 ORDER BY application_date ASC"
      )
      .all(userId) as Array<{
      id: string;
      asset_id: number;
      application_date: string;
      remaining_principal: number;
      remaining_quantity: number;
    }>;

    const forceRefresh = req.query.refresh === "true";
    const [macro, tdData] = await Promise.all([
      getBcbMacroIndicators(forceRefresh).catch(() => null),
      getTesouroOffers(forceRefresh).catch(() => null),
    ]);
    const settings = getAllSettings(currentDb);

    const selicBase = macro?.selicMeta ?? Number(settings.default_selic ?? 11.25);
    const cdiBase = macro?.cdiAnualizado ?? Number(settings.default_cdi ?? 11.15);
    const ipcaBase = macro?.ipca12m ?? Number(settings.default_ipca ?? 4.5);
    const todayIso = new Date().toISOString().slice(0, 10);
    const tdOffers = tdData?.offers ?? [];

    let totalInvested = 0;
    let totalEstimatedGross = 0;
    let totalEstimatedNet = 0;
    let totalEstimatedTaxAndCustody = 0;

    const byCategoryMap = new Map<string, { category: string; invested: number; estimated: number }>();
    const byInstitutionMap = new Map<
      string,
      { institution: string; invested: number; estimated: number }
    >();

    const allLotInputs: InvestmentLot[] = [];

    const enrichedAssets = assets.map((asset) => {
      const proj = computeAssetProjection(
        asset,
        { selicBase, cdiBase, ipcaBase },
        tdOffers,
        todayIso
      );

      // Valoração por lote individual pertencente a este ativo
      const assetLots = dbLots.filter((l) => l.asset_id === asset.id);
      const sumLotPrincipal = assetLots.reduce((acc, l) => acc + l.remaining_principal, 0);
      const isExempt =
        asset.category.toLowerCase().includes("lci") ||
        asset.category.toLowerCase().includes("lca") ||
        asset.category.toLowerCase().includes("poupan");

      const assetLotInputs: InvestmentLot[] =
        assetLots.length > 0 && sumLotPrincipal > 0
          ? assetLots.map((l) => {
              const lDays = Math.max(0, diffCalendarDays(l.application_date, todayIso));
              const lYears = lDays / 365;
              const lGross =
                proj.valuationSource === "PU Oficial Tesouro Transparente"
                  ? proj.grossCurrent * (l.remaining_principal / sumLotPrincipal)
                  : l.remaining_principal * Math.pow(1 + proj.annualPct / 100, lYears);
              return {
                id: l.id,
                assetId: asset.id,
                applicationDate: l.application_date,
                principal: l.remaining_principal,
                currentGrossValue: lGross,
                accumulatedProfit: lGross - l.remaining_principal,
                redemptionDate: todayIso,
              };
            })
          : [
              {
                id: `ASSET-${asset.id}`,
                assetId: asset.id,
                applicationDate: asset.application_date,
                principal: asset.invested_amount,
                currentGrossValue: proj.grossCurrent,
                accumulatedProfit: proj.grossCurrent - asset.invested_amount,
                redemptionDate: todayIso,
              },
            ];

      allLotInputs.push(...assetLotInputs);

      const custodyFee =
        asset.category === "Tesouro Direto"
          ? calculateB3CustodyRule(
              asset.name,
              (asset.invested_amount + proj.grossCurrent) / 2,
              proj.years,
              true
            ).feeAmount
          : 0;

      const lotVal = calculatePortfolioTax(assetLotInputs, {
        redemptionDate: todayIso,
        isExempt,
        totalCustodyFee: custodyFee,
      });

      const gainReais = proj.grossCurrent - asset.invested_amount;
      const gainPct = asset.invested_amount > 0 ? (gainReais / asset.invested_amount) * 100 : 0;

      totalInvested += asset.invested_amount;
      totalEstimatedGross += proj.grossCurrent;
      totalEstimatedNet += lotVal.totalNetValue;
      totalEstimatedTaxAndCustody += lotVal.totalIof + lotVal.totalIr + lotVal.totalCustody;

      const catEntry = byCategoryMap.get(asset.category) ?? {
        category: asset.category,
        invested: 0,
        estimated: 0,
      };
      catEntry.invested += asset.invested_amount;
      catEntry.estimated += proj.grossCurrent;
      byCategoryMap.set(asset.category, catEntry);

      const instEntry = byInstitutionMap.get(asset.institution) ?? {
        institution: asset.institution,
        invested: 0,
        estimated: 0,
      };
      instEntry.invested += asset.invested_amount;
      instEntry.estimated += proj.grossCurrent;
      byInstitutionMap.set(asset.institution, instEntry);

      return {
        ...asset,
        daysElapsed: proj.days,
        annualRateEstimatedPct: roundRate(proj.annualPct, 2),
        estimatedGrossValue: roundMoney(proj.grossCurrent),
        estimatedNetValue: lotVal.totalNetValue,
        estimatedTaxAndCustody: roundMoney(
          lotVal.totalIof + lotVal.totalIr + lotVal.totalCustody
        ),
        estimatedGainReais: roundMoney(gainReais),
        estimatedGainPct: roundRate(gainPct, 2),
        valuationSource: proj.valuationSource,
        livePuVenda: proj.livePuVenda,
        lotsCount: assetLotInputs.length,
      };
    });

    const weightedAnnualPct =
      enrichedAssets.length > 0 && totalInvested > 0
        ? enrichedAssets.reduce(
            (acc, a) => acc + (a.invested_amount / totalInvested) * a.annualRateEstimatedPct,
            0
          )
        : 0;

    const monthlyEquivalentPct =
      weightedAnnualPct > 0
        ? (Math.pow(1 + weightedAnnualPct / 100, 1 / 12) - 1) * 100
        : 0;

    const projectionSeries = [];
    const projRate = weightedAnnualPct > 0 ? weightedAnnualPct : cdiBase;
    for (let m = 0; m <= 36; m++) {
      const years = m / 12;
      const portGross = totalInvested * Math.pow(1 + projRate / 100, years);
      const cdiGross = totalInvested * Math.pow(1 + cdiBase / 100, years);
      projectionSeries.push({
        mes: m,
        carteiraEstimada: roundMoney(portGross),
        cdiBenchmark: roundMoney(cdiGross),
        capitalAplicado: roundMoney(totalInvested),
      });
    }

    const upcomingMaturities = enrichedAssets
      .filter((a) => a.maturity_date && a.maturity_date >= todayIso)
      .sort((a, b) => (a.maturity_date ?? "").localeCompare(b.maturity_date ?? ""))
      .slice(0, 8)
      .map((a) => ({
        id: a.id,
        name: a.name,
        institution: a.institution,
        maturityDate: a.maturity_date!,
        daysRemaining: diffCalendarDays(todayIso, a.maturity_date!),
        estimatedGrossValue: a.estimatedGrossValue,
      }));

    // Série histórica real de movimentações (aportes e resgates) e evolução mensal determinística
    const transactions = currentDb
      .prepare(
        `SELECT t.*, a.name as asset_name
         FROM portfolio_transactions t
         INNER JOIN portfolio_assets a ON a.id = t.asset_id
         WHERE a.user_id = ?
         ORDER BY t.tx_date ASC, t.id ASC`
      )
      .all(userId) as Array<PortfolioTransaction & { asset_name: string }>;

    let runningNetInvested = 0;
    const transactionsHistory = transactions.map((t) => {
      runningNetInvested =
        t.type === "APORTE"
          ? roundMoney(runningNetInvested + t.amount)
          : roundMoney(Math.max(0, runningNetInvested - t.amount));
      return {
        id: t.id,
        assetId: t.asset_id,
        assetName: t.asset_name,
        type: t.type,
        amount: roundMoney(t.amount),
        txDate: t.tx_date,
        cumulativeInvested: runningNetInvested,
        notes: t.notes,
      };
    });

    // Constrói meses reais desde o aporte mais antigo até o mês atual
    const monthlyHistory: Array<{
      month: string;
      investedCapital: number;
      estimatedGross: number;
      monthlyReturnPct: number;
      cdiMonthlyPct: number;
      selicMonthlyPct: number;
      ipcaMonthlyPct: number;
    }> = [];

    if (enrichedAssets.length > 0) {
      const earliestDate = enrichedAssets
        .map((a) => a.application_date)
        .sort()[0];
      const startParts = earliestDate.split("-").map(Number);
      const endParts = todayIso.split("-").map(Number);
      let y = startParts[0];
      let m = startParts[1];
      const maxMonths = 60;
      const monthsList: string[] = [];
      while (y < endParts[0] || (y === endParts[0] && m <= endParts[1])) {
        monthsList.push(`${y}-${String(m).padStart(2, "0")}`);
        m += 1;
        if (m > 12) {
          m = 1;
          y += 1;
        }
        if (monthsList.length >= maxMonths) break;
      }

      const cdiM = (Math.pow(1 + cdiBase / 100, 1 / 12) - 1) * 100;
      const selicM = (Math.pow(1 + selicBase / 100, 1 / 12) - 1) * 100;
      const ipcaM = (Math.pow(1 + ipcaBase / 100, 1 / 12) - 1) * 100;

      let prevGross = 0;
      let prevInvested = 0;
      for (const ym of monthsList) {
        const [yy, mm] = ym.split("-").map(Number);
        const lastDayNum = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
        const monthEndIso = `${ym}-${String(lastDayNum).padStart(2, "0")}`;
        const evalIso = monthEndIso > todayIso ? todayIso : monthEndIso;

        let monthInvested = 0;
        let monthGross = 0;
        for (const a of enrichedAssets) {
          if (a.application_date > evalIso) continue;
          const d = Math.max(0, diffCalendarDays(a.application_date, evalIso));
          const grossAtDate =
            a.invested_amount * Math.pow(1 + a.annualRateEstimatedPct / 100, d / 365);
          monthInvested += a.invested_amount;
          monthGross += grossAtDate;
        }

        const netNewCash = monthInvested - prevInvested;
        const base = prevGross + Math.max(0, netNewCash);
        const mRetPct =
          base > 0 ? roundRate(((monthGross - prevGross - netNewCash) / base) * 100, 2) : 0;

        monthlyHistory.push({
          month: ym,
          investedCapital: roundMoney(monthInvested),
          estimatedGross: roundMoney(monthGross),
          monthlyReturnPct: mRetPct,
          cdiMonthlyPct: roundRate(cdiM, 2),
          selicMonthlyPct: roundRate(selicM, 2),
          ipcaMonthlyPct: roundRate(ipcaM, 2),
        });
        prevGross = monthGross;
        prevInvested = monthInvested;
      }
    }

    const annualMap = new Map<
      string,
      { year: string; compoundedFactor: number; cdiFactor: number; selicFactor: number; ipcaFactor: number }
    >();
    for (const mh of monthlyHistory) {
      const yr = mh.month.slice(0, 4);
      const cur = annualMap.get(yr) ?? {
        year: yr,
        compoundedFactor: 1,
        cdiFactor: 1,
        selicFactor: 1,
        ipcaFactor: 1,
      };
      cur.compoundedFactor *= 1 + mh.monthlyReturnPct / 100;
      cur.cdiFactor *= 1 + mh.cdiMonthlyPct / 100;
      cur.selicFactor *= 1 + mh.selicMonthlyPct / 100;
      cur.ipcaFactor *= 1 + mh.ipcaMonthlyPct / 100;
      annualMap.set(yr, cur);
    }

    const annualHistory = Array.from(annualMap.values()).map((yr) => ({
      year: yr.year,
      portfolioReturnPct: roundRate((yr.compoundedFactor - 1) * 100, 2),
      cdiAnnualPct: roundRate((yr.cdiFactor - 1) * 100, 2),
      selicAnnualPct: roundRate((yr.selicFactor - 1) * 100, 2),
      ipcaAnnualPct: roundRate((yr.ipcaFactor - 1) * 100, 2),
    }));

    res.json({
      totalInvested: roundMoney(totalInvested),
      totalEstimatedGross: roundMoney(totalEstimatedGross),
      totalEstimatedNet: roundMoney(totalEstimatedNet),
      totalEstimatedTaxAndCustody: roundMoney(totalEstimatedTaxAndCustody),
      totalEstimatedGainReais: roundMoney(totalEstimatedGross - totalInvested),
      totalEstimatedGainPct:
        totalInvested > 0
          ? roundRate(((totalEstimatedGross - totalInvested) / totalInvested) * 100, 2)
          : 0,
      weightedAnnualPct: roundRate(weightedAnnualPct, 2),
      monthlyEquivalentPct: roundRate(monthlyEquivalentPct, 2),
      cdiReferencePct: cdiBase,
      selicReferencePct: selicBase,
      ipcaReferencePct: ipcaBase,
      distribution: Array.from(byCategoryMap.values()).map((d) => ({
        category: d.category,
        invested: roundMoney(d.invested),
        estimated: roundMoney(d.estimated),
        sharePct: totalInvested > 0 ? roundRate((d.invested / totalInvested) * 100, 2) : 0,
      })),
      byInstitution: Array.from(byInstitutionMap.values()).map((d) => ({
        institution: d.institution,
        invested: roundMoney(d.invested),
        estimated: roundMoney(d.estimated),
        sharePct: totalInvested > 0 ? roundRate((d.invested / totalInvested) * 100, 2) : 0,
      })),
      upcomingMaturities,
      assets: enrichedAssets,
      projectionSeries,
      monthlyHistory,
      annualHistory,
      transactionsHistory,
      grossVsNetByAsset: enrichedAssets.map((a) => ({
        id: a.id,
        name: a.name,
        category: a.category,
        invested: a.invested_amount,
        estimatedGross: a.estimatedGrossValue,
        estimatedNet: a.estimatedNetValue,
        taxAndCustody: a.estimatedTaxAndCustody,
        annualRateEstimatedPct: a.annualRateEstimatedPct,
      })),
      updatedAt: new Date().toISOString(),
      tesouroBaseDate: tdData?.latestDate ?? null,
      methodologyNote:
        "Posições do Tesouro Direto com quantidade sincronizada são avaliadas pelo PU oficial vigente do Tesouro Transparente; tributação IOF/IR calculada por lote individual; evolução mensal/anual reconstruída deterministicamente sobre lotes e taxas contratadas reais.",
    });
  });

  router.post("/portfolio/import-tesouro", requireAuth, verifyCsrf, (req: Request, res: Response) => {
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

      const userId = req.authUser!.id;
      const currentDb = getDb();

      const insertTx = currentDb.transaction(() => {
        const insertAsset = currentDb.prepare(
          `INSERT INTO portfolio_assets
          (user_id, name, category, institution, invested_amount, application_date, contracted_rate, rate_value, indexer, maturity_date, quantity, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const insertLot = currentDb.prepare(
          `INSERT INTO investment_lots
           (id, asset_id, user_id, application_date, principal, remaining_principal, quantity, remaining_quantity, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const insertMove = currentDb.prepare(
          `INSERT INTO portfolio_transactions (asset_id, user_id, lot_id, type, amount, quantity_delta, tx_date, notes)
           VALUES (?, ?, ?, 'APORTE', ?, ?, ?, ?)`
        );

        let count = 0;
        for (const r of rows) {
          const amount = Number(r.invested_amount);
          const qty = Number(r.quantity ?? 1);
          if (!r.name || !Number.isFinite(amount) || amount <= 0) continue;
          const appDate =
            typeof r.application_date === "string" && isValidIsoDate(r.application_date)
              ? r.application_date
              : new Date().toISOString().slice(0, 10);
          const matDate =
            typeof r.maturity_date === "string" && isValidIsoDate(r.maturity_date)
              ? r.maturity_date
              : null;

          const info = insertAsset.run(
            userId,
            String(r.name).slice(0, 140),
            "Tesouro Direto",
            String(r.institution || "Tesouro Direto").slice(0, 120),
            amount,
            appDate,
            String(r.contracted_rate || "Taxa Oficial").slice(0, 80),
            Number.isFinite(Number(r.rate_value)) ? Number(r.rate_value) : 0,
            String(r.indexer || "IPCA").slice(0, 40),
            matDate,
            qty > 0 ? qty : 1,
            String(r.notes || "Sincronizado por quantidade · Tesouro Direto").slice(0, 500)
          );
          const assetId = Number(info.lastInsertRowid);
          const lotId = `LOT-${assetId}-${crypto.randomBytes(4).toString("hex")}`;
          const finalQty = qty > 0 ? qty : 1;

          insertLot.run(
            lotId,
            assetId,
            userId,
            appDate,
            amount,
            amount,
            finalQty,
            finalQty,
            "Lote importado Tesouro/B3"
          );
          insertMove.run(
            assetId,
            userId,
            lotId,
            amount,
            finalQty,
            appDate,
            "Importado do extrato Tesouro/B3"
          );
          count++;
        }

        writeAuditLog(currentDb, {
          userId,
          action: "PORTFOLIO_IMPORT_TESOURO",
          entity: "portfolio_assets",
          newData: { importedCount: count },
          ipAddress: getClientIp(req),
          requestId: req.requestId,
        });

        return count;
      });

      const importedCount = insertTx();
      logEvent("info", "portfolio", "Posições do Tesouro Direto importadas", {
        importedCount,
        userId,
      });
      res.status(201).json({ ok: true, importedCount });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Falha ao importar extrato do Tesouro Direto",
      });
    }
  });

  router.get("/portfolio/backup", requireAuth, (req: Request, res: Response) => {
    const currentDb = getDb();
    const userId = req.authUser!.id;
    const assets = currentDb
      .prepare("SELECT * FROM portfolio_assets WHERE user_id = ?")
      .all(userId);
    const transactions = currentDb
      .prepare("SELECT * FROM portfolio_transactions WHERE user_id = ?")
      .all(userId);
    const lots = currentDb
      .prepare("SELECT * FROM investment_lots WHERE user_id = ?")
      .all(userId);
    const settings = getAllSettings(currentDb);

    const corePayload = {
      brand: "SAVIO CDI",
      version: 2,
      exportedAt: new Date().toISOString(),
      assets,
      transactions,
      lots,
      settings,
    };

    const checksumSha256 = crypto
      .createHash("sha256")
      .update(JSON.stringify({ assets, settings }))
      .digest("hex");

    const fullBackup = { ...corePayload, checksumSha256 };

    currentDb
      .prepare(
        `INSERT INTO backup_history (user_id, action_type, assets_count, checksum_sha256, snapshot_json)
         VALUES (?, 'EXPORT', ?, ?, ?)`
      )
      .run(userId, assets.length, checksumSha256, JSON.stringify(fullBackup));

    writeAuditLog(currentDb, {
      userId,
      action: "BACKUP_EXPORT",
      entity: "backup_history",
      newData: { assetsCount: assets.length, checksumSha256 },
      ipAddress: getClientIp(req),
      requestId: req.requestId,
    });

    res.json(fullBackup);
  });

  router.post("/portfolio/restore", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const parsed = restoreBackupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Arquivo de backup inválido.",
      });
      return;
    }

    const userId = req.authUser!.id;
    const currentDb = getDb();
    const data = parsed.data;

    try {
      // Verifica integridade caso o arquivo tenha checksum informado (opcional para backups v1 legados)
      if (data.checksumSha256 && Array.isArray(req.body?.assets)) {
        const expected = crypto
          .createHash("sha256")
          .update(
            JSON.stringify({
              assets: req.body.assets,
              settings: req.body.settings ?? {},
            })
          )
          .digest("hex");
        if (expected !== data.checksumSha256) {
          res.status(400).json({
            error: "Falha de verificação de integridade (checksum SHA-256 divergente).",
          });
          return;
        }
      }

      const tx = currentDb.transaction(() => {
        // 1. Backup automático pré-restauração antes de qualquer exclusão
        const prevAssets = currentDb
          .prepare("SELECT * FROM portfolio_assets WHERE user_id = ?")
          .all(userId);
        const prevTxs = currentDb
          .prepare("SELECT * FROM portfolio_transactions WHERE user_id = ?")
          .all(userId);
        const prevLots = currentDb
          .prepare("SELECT * FROM investment_lots WHERE user_id = ?")
          .all(userId);

        const preSnapshot = JSON.stringify({
          assets: prevAssets,
          transactions: prevTxs,
          lots: prevLots,
        });
        const preChecksum = crypto.createHash("sha256").update(preSnapshot).digest("hex");

        currentDb
          .prepare(
            `INSERT INTO backup_history (user_id, action_type, assets_count, checksum_sha256, snapshot_json)
             VALUES (?, 'AUTO_PRE_RESTORE', ?, ?, ?)`
          )
          .run(userId, prevAssets.length, preChecksum, preSnapshot);

        // 2. Substitui apenas os registros do usuário autenticado dentro da transação
        currentDb.prepare("DELETE FROM investment_lots WHERE user_id = ?").run(userId);
        currentDb.prepare("DELETE FROM portfolio_transactions WHERE user_id = ?").run(userId);
        currentDb.prepare("DELETE FROM portfolio_assets WHERE user_id = ?").run(userId);

        const insertAsset = currentDb.prepare(
          `INSERT INTO portfolio_assets
           (user_id, name, category, institution, invested_amount, application_date, contracted_rate, rate_value, indexer, maturity_date, quantity, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const insertLot = currentDb.prepare(
          `INSERT INTO investment_lots
           (id, asset_id, user_id, application_date, principal, remaining_principal, quantity, remaining_quantity, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const insertMovement = currentDb.prepare(
          `INSERT INTO portfolio_transactions (asset_id, user_id, lot_id, type, amount, quantity_delta, tx_date, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        );

        for (const a of data.assets) {
          const info = insertAsset.run(
            userId,
            a.name,
            a.category,
            a.institution,
            a.invested_amount,
            a.application_date,
            a.contracted_rate,
            a.rate_value,
            a.indexer,
            a.maturity_date ?? null,
            a.quantity,
            a.notes
          );
          const newId = Number(info.lastInsertRowid);
          const lotId = `LOT-${newId}-${crypto.randomBytes(4).toString("hex")}`;
          const qty = a.quantity > 0 ? a.quantity : 1;

          if (a.invested_amount > 0) {
            insertLot.run(
              lotId,
              newId,
              userId,
              a.application_date,
              a.invested_amount,
              a.invested_amount,
              qty,
              qty,
              "Restaurado via backup"
            );
            insertMovement.run(
              newId,
              userId,
              lotId,
              "APORTE",
              a.invested_amount,
              qty,
              a.application_date,
              "Restaurado via backup"
            );
          }
        }

        const restoreHash = crypto
          .createHash("sha256")
          .update(JSON.stringify(data.assets))
          .digest("hex");

        currentDb
          .prepare(
            `INSERT INTO backup_history (user_id, action_type, assets_count, checksum_sha256, snapshot_json)
             VALUES (?, 'RESTORE', ?, ?, ?)`
          )
          .run(userId, data.assets.length, restoreHash, JSON.stringify(data.assets));

        writeAuditLog(currentDb, {
          userId,
          action: "PORTFOLIO_RESTORE",
          entity: "portfolio_assets",
          previousData: { assetsCount: prevAssets.length, preRestoreChecksum: preChecksum },
          newData: { restoredCount: data.assets.length },
          ipAddress: getClientIp(req),
          requestId: req.requestId,
        });
      });

      tx();
      res.json({ ok: true, restoredCount: data.assets.length });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Erro ao restaurar backup da carteira.",
      });
    }
  });

  router.post("/portfolio/clear", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const parsed = clearPortfolioSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Parâmetros inválidos para limpar a carteira.",
      });
      return;
    }

    const userId = req.authUser!.id;
    const currentDb = getDb();
    const { scope, category, assetIds } = parsed.data;

    try {
      const result = currentDb.transaction(() => {
        const prevAssets = currentDb
          .prepare("SELECT * FROM portfolio_assets WHERE user_id = ?")
          .all(userId) as PortfolioAsset[];
        const prevTxs = currentDb
          .prepare("SELECT * FROM portfolio_transactions WHERE user_id = ?")
          .all(userId);
        const prevLots = currentDb
          .prepare("SELECT * FROM investment_lots WHERE user_id = ?")
          .all(userId);

        let targetAssets: PortfolioAsset[] = [];
        if (scope === "all") {
          targetAssets = prevAssets;
        } else if (scope === "category" && category) {
          targetAssets = prevAssets.filter((a) => a.category === category);
        } else if (scope === "selected" && assetIds) {
          const wanted = new Set(assetIds);
          targetAssets = prevAssets.filter((a) => wanted.has(a.id));
        }

        if (targetAssets.length === 0) {
          return { removedCount: 0, snapshotChecksum: null as string | null };
        }

        const preSnapshot = JSON.stringify({
          assets: prevAssets,
          transactions: prevTxs,
          lots: prevLots,
        });
        const preChecksum = crypto.createHash("sha256").update(preSnapshot).digest("hex");

        currentDb
          .prepare(
            `INSERT INTO backup_history (user_id, action_type, assets_count, checksum_sha256, snapshot_json)
             VALUES (?, 'AUTO_PRE_CLEAR', ?, ?, ?)`
          )
          .run(userId, prevAssets.length, preChecksum, preSnapshot);

        if (scope === "all") {
          currentDb.prepare("DELETE FROM investment_lots WHERE user_id = ?").run(userId);
          currentDb.prepare("DELETE FROM portfolio_transactions WHERE user_id = ?").run(userId);
          currentDb.prepare("DELETE FROM portfolio_assets WHERE user_id = ?").run(userId);
        } else {
          const ids = targetAssets.map((a) => a.id);
          const placeholders = ids.map(() => "?").join(", ");
          currentDb
            .prepare(`DELETE FROM investment_lots WHERE user_id = ? AND asset_id IN (${placeholders})`)
            .run(userId, ...ids);
          currentDb
            .prepare(
              `DELETE FROM portfolio_transactions WHERE user_id = ? AND asset_id IN (${placeholders})`
            )
            .run(userId, ...ids);
          currentDb
            .prepare(`DELETE FROM portfolio_assets WHERE user_id = ? AND id IN (${placeholders})`)
            .run(userId, ...ids);
        }

        writeAuditLog(currentDb, {
          userId,
          action: "PORTFOLIO_CLEAR",
          entity: "portfolio_assets",
          previousData: {
            assetsCount: prevAssets.length,
            preClearChecksum: preChecksum,
            scope,
            category: category ?? null,
          },
          newData: { removedCount: targetAssets.length, scope },
          ipAddress: getClientIp(req),
          requestId: req.requestId,
        });

        return { removedCount: targetAssets.length, snapshotChecksum: preChecksum };
      })();

      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Erro ao limpar carteira.",
      });
    }
  });

  router.post(
    "/portfolio/snapshots/:id/restore",
    requireAuth,
    verifyCsrf,
    (req: Request, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: "ID de snapshot inválido." });
        return;
      }

      const userId = req.authUser!.id;
      const currentDb = getDb();
      const row = currentDb
        .prepare("SELECT * FROM backup_history WHERE id = ? AND user_id = ?")
        .get(id, userId) as
        | { id: number; action_type: string; snapshot_json: string }
        | undefined;

      if (!row) {
        res.status(404).json({ error: "Snapshot não encontrado para este usuário." });
        return;
      }

      try {
        const raw = JSON.parse(row.snapshot_json) as unknown;
        const rawAssets = Array.isArray(raw)
          ? raw
          : raw && typeof raw === "object" && Array.isArray((raw as { assets?: unknown }).assets)
            ? (raw as { assets: unknown[] }).assets
            : null;

        if (!rawAssets) {
          res.status(400).json({ error: "Snapshot sem lista válida de ativos." });
          return;
        }

        const parsedAssets = restoreBackupSchema.shape.assets.safeParse(rawAssets);
        if (!parsedAssets.success) {
          res.status(400).json({
            error: parsedAssets.error.issues[0]?.message || "Conteúdo do snapshot inválido.",
          });
          return;
        }

        const assetsList = parsedAssets.data;

        currentDb.transaction(() => {
          const prevAssets = currentDb
            .prepare("SELECT * FROM portfolio_assets WHERE user_id = ?")
            .all(userId);
          const prevTxs = currentDb
            .prepare("SELECT * FROM portfolio_transactions WHERE user_id = ?")
            .all(userId);
          const prevLots = currentDb
            .prepare("SELECT * FROM investment_lots WHERE user_id = ?")
            .all(userId);

          const preSnapshot = JSON.stringify({
            assets: prevAssets,
            transactions: prevTxs,
            lots: prevLots,
          });
          const preChecksum = crypto.createHash("sha256").update(preSnapshot).digest("hex");

          currentDb
            .prepare(
              `INSERT INTO backup_history (user_id, action_type, assets_count, checksum_sha256, snapshot_json)
               VALUES (?, 'AUTO_PRE_RESTORE', ?, ?, ?)`
            )
            .run(userId, prevAssets.length, preChecksum, preSnapshot);

          currentDb.prepare("DELETE FROM investment_lots WHERE user_id = ?").run(userId);
          currentDb.prepare("DELETE FROM portfolio_transactions WHERE user_id = ?").run(userId);
          currentDb.prepare("DELETE FROM portfolio_assets WHERE user_id = ?").run(userId);

          const insertAsset = currentDb.prepare(
            `INSERT INTO portfolio_assets
             (user_id, name, category, institution, invested_amount, application_date, contracted_rate, rate_value, indexer, maturity_date, quantity, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );
          const insertLot = currentDb.prepare(
            `INSERT INTO investment_lots
             (id, asset_id, user_id, application_date, principal, remaining_principal, quantity, remaining_quantity, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          );
          const insertMovement = currentDb.prepare(
            `INSERT INTO portfolio_transactions (asset_id, user_id, lot_id, type, amount, quantity_delta, tx_date, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          );

          for (const a of assetsList) {
            const info = insertAsset.run(
              userId,
              a.name,
              a.category,
              a.institution,
              a.invested_amount,
              a.application_date,
              a.contracted_rate,
              a.rate_value,
              a.indexer,
              a.maturity_date ?? null,
              a.quantity,
              a.notes
            );
            const newId = Number(info.lastInsertRowid);
            const lotId = `LOT-${newId}-${crypto.randomBytes(4).toString("hex")}`;
            const qty = a.quantity > 0 ? a.quantity : 1;

            if (a.invested_amount > 0) {
              insertLot.run(
                lotId,
                newId,
                userId,
                a.application_date,
                a.invested_amount,
                a.invested_amount,
                qty,
                qty,
                "Restaurado via snapshot"
              );
              insertMovement.run(
                newId,
                userId,
                lotId,
                "APORTE",
                a.invested_amount,
                qty,
                a.application_date,
                "Restaurado via snapshot"
              );
            }
          }

          writeAuditLog(currentDb, {
            userId,
            action: "PORTFOLIO_SNAPSHOT_RESTORE",
            entity: "backup_history",
            entityId: id,
            previousData: { assetsCount: prevAssets.length, preRestoreChecksum: preChecksum },
            newData: { restoredCount: assetsList.length, sourceSnapshotId: id },
            ipAddress: getClientIp(req),
            requestId: req.requestId,
          });
        })();

        res.json({ ok: true, restoredCount: assetsList.length });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : "Erro ao restaurar snapshot.",
        });
      }
    }
  );

  router.get("/portfolio/audit-logs", requireAuth, (req: Request, res: Response) => {
    const currentDb = getDb();
    const userId = req.authUser!.id;
    const isAdmin = req.authUser!.role === "admin";

    const logs = isAdmin
      ? currentDb
          .prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100")
          .all()
      : currentDb
          .prepare("SELECT * FROM audit_logs WHERE user_id = ? ORDER BY id DESC LIMIT 100")
          .all(userId);

    const backups = currentDb
      .prepare(
        `SELECT id, user_id, action_type, assets_count, checksum_sha256, created_at
         FROM backup_history WHERE user_id = ? ORDER BY id DESC LIMIT 20`
      )
      .all(userId);

    res.json({ logs, backups });
  });

  // ── Auditoria, Configurações & Diagnósticos ─────────────────────────────────
  router.get("/audit", (_req: Request, res: Response) => {
    res.json(TECHNICAL_AUDIT_REPORT);
  });

  router.get("/settings", requireAuth, (_req: Request, res: Response) => {
    const currentDb = getDb();
    res.json({ settings: getAllSettings(currentDb) });
  });

  router.post("/settings", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Configurações inválidas.",
      });
      return;
    }

    const currentDb = getDb();
    const prev = getAllSettings(currentDb);
    const data = parsed.data;

    for (const [k, v] of Object.entries(data)) {
      if (v !== undefined) {
        setSetting(currentDb, k, String(v).slice(0, 80));
      }
    }

    writeAuditLog(currentDb, {
      userId: req.authUser!.id,
      action: "SETTINGS_UPDATE",
      entity: "app_settings",
      previousData: prev,
      newData: data,
      ipAddress: getClientIp(req),
      requestId: req.requestId,
    });

    res.json({ settings: getAllSettings(currentDb) });
  });

  router.get("/diagnostics", requireAdmin, (_req: Request, res: Response) => {
    const currentDb = getDb();
    const caches = currentDb.prepare("SELECT * FROM api_cache_meta ORDER BY fetched_at DESC").all();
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

  router.post("/diagnostics/refresh-all", requireAdmin, verifyCsrf, async (req: Request, res: Response) => {
    try {
      const [tesouro, bcb] = await Promise.all([
        getTesouroOffers(true),
        getBcbMacroIndicators(true),
      ]);
      writeAuditLog(getDb(), {
        userId: req.authUser!.id,
        action: "OFFICIAL_SOURCES_REFRESH",
        entity: "api_cache_meta",
        newData: {
          tesouroOffersCount: tesouro.offers.length,
          tesouroLatestDate: tesouro.latestDate,
          bcbCdiDate: bcb.cdiDate,
        },
        ipAddress: getClientIp(req),
        requestId: req.requestId,
      });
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

  // ── Módulo 11: Central de Inteligência, Mercado, Alertas & SAVIO AI ─────────
  const aiLimiter = options?.disableRateLimit
    ? (_req: Request, _res: Response, next: () => void) => next()
    : rateLimit({
        windowMs: 5 * 60 * 1000,
        max: 20,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: "Limite temporário de consultas de IA atingido. Aguarde alguns minutos." },
      });

  const getUserAssetsIfAuthenticated = (req: Request): PortfolioAsset[] => {
    const uid = resolveSessionFromRequest(req)?.userId;
    if (!uid) return [];
    return getDb()
      .prepare("SELECT * FROM portfolio_assets WHERE user_id = ? ORDER BY updated_at DESC")
      .all(uid) as PortfolioAsset[];
  };

  router.get("/market-hub/news", async (req: Request, res: Response) => {
    try {
      const refresh = req.query.refresh === "true";
      const topic = typeof req.query.topic === "string" ? req.query.topic.trim() : undefined;
      const source = typeof req.query.source === "string" ? req.query.source.trim() : undefined;
      const data = await getMarketNews({ forceRefresh: refresh, topic, source });
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao consultar feeds de notícias financeiras",
      });
    }
  });

  router.get("/market-hub/indicators", async (req: Request, res: Response) => {
    try {
      const refresh = req.query.refresh === "true";
      const data = await getMarketIndicatorsSummary(refresh);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao consultar indicadores econômicos",
      });
    }
  });

  router.get("/market-hub/publications", async (req: Request, res: Response) => {
    try {
      const refresh = req.query.refresh === "true";
      const category = typeof req.query.category === "string" ? req.query.category.trim() : undefined;
      const data = await getMarketPublications({ forceRefresh: refresh, category });
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao consultar publicações e revistas",
      });
    }
  });

  router.post("/market-hub/compare", async (req: Request, res: Response) => {
    const parsed = marketCompareSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || "Parâmetros inválidos." });
      return;
    }

    try {
      const currentDb = getDb();
      const settings = getAllSettings(currentDb);
      const [macro, tdData] = await Promise.all([
        getBcbMacroIndicators(false).catch(() => null),
        getTesouroOffers(false).catch(() => null),
      ]);

      const selicAnualPct = macro?.selicMeta ?? Number(settings.default_selic ?? 11.25);
      const cdiAnualPct = macro?.cdiAnualizado ?? Number(settings.default_cdi ?? 11.15);
      const inflacaoAnualPct = macro?.ipca12m ?? Number(settings.default_ipca ?? 4.5);
      const offers = tdData?.offers ?? [];

      const ativos: Parameters<typeof runInvestmentComparison>[0]["ativos"] = [];
      const metaMap = new Map<string, { risk: string; liquidity: string; source: string }>();

      const userAssets = parsed.data.includePortfolio ? getUserAssetsIfAuthenticated(req) : [];
      if (userAssets.length > 0) {
        const totalCap = userAssets.reduce((s, a) => s + a.invested_amount, 0);
        const todayIso = new Date().toISOString().slice(0, 10);
        const weightedRate =
          totalCap > 0
            ? userAssets.reduce((s, a) => {
                const p = computeAssetProjection(
                  a,
                  { selicBase: selicAnualPct, cdiBase: cdiAnualPct, ipcaBase: inflacaoAnualPct },
                  offers,
                  todayIso
                );
                return s + (a.invested_amount / totalCap) * p.annualPct;
              }, 0)
            : cdiAnualPct;
        ativos.push({
          id: "minha_carteira",
          nome: `Minha Carteira (${userAssets.length} ativo${userAssets.length > 1 ? "s" : ""})`,
          categoria: "cdb",
          taxaInformada: roundRate(weightedRate, 2),
          modoTaxa: "prefixado_aa",
          origemTaxa: "usuario",
        });
        metaMap.set("minha_carteira", {
          risk: "Conforme composição atual",
          liquidity: "Mista por ativo",
          source: "Minha Carteira SQLite",
        });
      }

      const pickPre = offers.find((o) => o.tipoTitulo === "Tesouro Prefixado" && o.taxaCompraManha !== null);
      const pickIpca = offers.find((o) => o.tipoTitulo === "Tesouro IPCA+" && o.taxaCompraManha !== null);
      const pickSelic = offers.find((o) => o.tipoTitulo === "Tesouro Selic" && o.taxaCompraManha !== null);

      if (pickSelic) {
        const id = `td_selic_${pickSelic.dataVencimento}`;
        ativos.push({
          id,
          nome: `${pickSelic.tipoTitulo} ${pickSelic.dataVencimento.slice(0, 4)} (${pickSelic.taxaFormatada})`,
          categoria: "tesouro_selic",
          taxaInformada: pickSelic.taxaCompraManha ?? 0.05,
          modoTaxa: "selic_mais",
          origemTaxa: "mercado_oficial",
        });
        metaMap.set(id, {
          risk: "Soberano (Baixíssimo)",
          liquidity: "D+1 útil (Tesouro)",
          source: "Tesouro Transparente",
        });
      }

      if (pickPre) {
        const id = `td_pre_${pickPre.dataVencimento}`;
        ativos.push({
          id,
          nome: `${pickPre.tipoTitulo} ${pickPre.dataVencimento.slice(0, 4)} (${pickPre.taxaFormatada})`,
          categoria: "tesouro_prefixado",
          taxaInformada: pickPre.taxaCompraManha ?? 12.5,
          modoTaxa: "prefixado_aa",
          origemTaxa: "mercado_oficial",
        });
        metaMap.set(id, {
          risk: "Soberano / Marcação a Mercado",
          liquidity: "D+1 útil (MtM antes do venc.)",
          source: "Tesouro Transparente",
        });
      }

      if (pickIpca) {
        const id = `td_ipca_${pickIpca.dataVencimento}`;
        ativos.push({
          id,
          nome: `${pickIpca.tipoTitulo} ${pickIpca.dataVencimento.slice(0, 4)} (${pickIpca.taxaFormatada})`,
          categoria: "tesouro_ipca",
          taxaInformada: pickIpca.taxaCompraManha ?? 6.5,
          modoTaxa: "ipca_mais",
          origemTaxa: "mercado_oficial",
        });
        metaMap.set(id, {
          risk: "Soberano / Proteção Inflação",
          liquidity: "D+1 útil (MtM antes do venc.)",
          source: "Tesouro Transparente",
        });
      }

      ativos.push(
        {
          id: "cdb_100",
          nome: "CDB Pós-Fixado (100% CDI)",
          categoria: "cdb",
          taxaInformada: 100,
          modoTaxa: "pct_cdi",
          origemTaxa: "mercado_oficial",
        },
        {
          id: "cdb_110",
          nome: "CDB Promocional (110% CDI)",
          categoria: "cdb",
          taxaInformada: 110,
          modoTaxa: "pct_cdi",
          origemTaxa: "mercado_oficial",
        },
        {
          id: "lci_92",
          nome: "LCI / LCA Isenta (92% CDI)",
          categoria: "lci",
          taxaInformada: 92,
          modoTaxa: "pct_cdi",
          isentoIR: true,
          origemTaxa: "mercado_oficial",
        },
        {
          id: "poupanca_regra",
          nome: "Poupança (Regra Oficial BCB)",
          categoria: "poupanca",
          taxaInformada: 0,
          modoTaxa: "regra_oficial",
          isentoIR: true,
          origemTaxa: "mercado_oficial",
        }
      );

      metaMap.set("cdb_100", { risk: "Bancário (FGC até R$ 250 mil)", liquidity: "Diária / No vencimento", source: "Referência CDI BCB" });
      metaMap.set("cdb_110", { risk: "Bancário (FGC até R$ 250 mil)", liquidity: "Vencimento ou carência", source: "Referência CDI BCB" });
      metaMap.set("lci_92", { risk: "Bancário (FGC até R$ 250 mil)", liquidity: "Carência mínima legal", source: "Referência CDI BCB" });
      metaMap.set("poupanca_regra", { risk: "Bancário (FGC)", liquidity: "Aniversário mensal", source: "Regra Legal BCB" });

      const comparison = runInvestmentComparison({
        valorInicial: parsed.data.valorInicial,
        aporteMensal: parsed.data.aporteMensal,
        prazoDias: parsed.data.prazoDias,
        cdiAnualPct,
        selicAnualPct,
        inflacaoAnualPct,
        ativos,
      });

      const enriched = comparison
        .map((c) => ({
          ...c,
          taxaInformadaFormatada: `${c.taxaEfetivaAnualPct.toFixed(2).replace(".", ",")}% a.a.`,
          valorBrutoFinal: c.resultadoBruto,
          impostoIR: c.impostoRenda,
          taxaCustodiaB3: c.custodiaETaxas,
          valorLiquidoFinal: c.resultadoLiquido,
          rentabilidadeRealPct: c.ganhoRealPct,
          risk: metaMap.get(c.id)?.risk ?? "Mercado",
          liquidity: metaMap.get(c.id)?.liquidity ?? "Conforme ativo",
          source: metaMap.get(c.id)?.source ?? "BCB / Tesouro",
        }))
        .sort((a, b) => b.valorLiquidoFinal - a.valorLiquidoFinal);

      res.json({
        results: enriched,
        benchmarks: { selicAnualPct, cdiAnualPct, inflacaoAnualPct },
        prazoDias: parsed.data.prazoDias,
        hasPortfolio: userAssets.length > 0,
        fetchedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao executar comparador de mercado",
      });
    }
  });

  router.get("/market-hub/alerts", async (req: Request, res: Response) => {
    try {
      const currentDb = getDb();
      const [macro, tesouro, newsData] = await Promise.all([
        getBcbMacroIndicators(false).catch(() => null),
        getTesouroOffers(false).catch(() => null),
        getMarketNews({ forceRefresh: false }).catch(() => ({ items: [] })),
      ]);

      const resolved = resolveSessionFromRequest(req);
      const assets = getUserAssetsIfAuthenticated(req);
      const evaluation = evaluateSmartAlerts({
        db: currentDb,
        userId: resolved?.userId ?? null,
        offers: tesouro?.offers ?? [],
        selicMeta: macro?.selicMeta ?? null,
        ipca12m: macro?.ipca12m ?? null,
        cdiAnual: macro?.cdiAnualizado ?? null,
        assets,
        news: newsData.items,
      });

      res.json({
        ...evaluation,
        authenticated: Boolean(resolved?.userId),
        evaluatedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao avaliar alertas inteligentes",
      });
    }
  });

  router.post("/market-hub/alerts", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const parsed = alertRuleCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Regra de alerta inválida.",
      });
      return;
    }

    const currentDb = getDb();
    const userId = req.authUser!.id;
    const info = currentDb
      .prepare(
        `INSERT INTO alert_rules (user_id, name, rule_type, threshold_value, enabled, notes)
         VALUES (?, ?, ?, ?, 1, ?)`
      )
      .run(
        userId,
        parsed.data.name,
        parsed.data.rule_type,
        parsed.data.threshold_value,
        parsed.data.notes
      );

    const ruleId = Number(info.lastInsertRowid);
    writeAuditLog(currentDb, {
      userId,
      action: "ALERT_RULE_CREATE",
      entity: "alert_rules",
      entityId: ruleId,
      newData: parsed.data,
      ipAddress: getClientIp(req),
      requestId: req.requestId,
    });

    const rule = currentDb.prepare("SELECT * FROM alert_rules WHERE id = ?").get(ruleId);
    res.status(201).json({ rule });
  });

  router.patch("/market-hub/alerts/:id", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "ID de regra inválido." });
      return;
    }

    const parsed = alertRulePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Dados inválidos para atualizar alerta." });
      return;
    }

    const currentDb = getDb();
    const userId = req.authUser!.id;
    const existing = currentDb
      .prepare("SELECT * FROM alert_rules WHERE id = ? AND user_id = ?")
      .get(id, userId) as { enabled: number; threshold_value: number } | undefined;

    if (!existing) {
      res.status(404).json({ error: "Regra de alerta não encontrada." });
      return;
    }

    const nextEnabled =
      parsed.data.enabled !== undefined ? (parsed.data.enabled ? 1 : 0) : existing.enabled;
    const nextThreshold =
      parsed.data.threshold_value !== undefined
        ? parsed.data.threshold_value
        : existing.threshold_value;

    currentDb
      .prepare(
        "UPDATE alert_rules SET enabled = ?, threshold_value = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
      )
      .run(nextEnabled, nextThreshold, id, userId);

    const updated = currentDb.prepare("SELECT * FROM alert_rules WHERE id = ?").get(id);
    res.json({ rule: updated });
  });

  router.delete("/market-hub/alerts/:id", requireAuth, verifyCsrf, (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "ID de regra inválido." });
      return;
    }

    const currentDb = getDb();
    const userId = req.authUser!.id;
    const existing = currentDb
      .prepare("SELECT * FROM alert_rules WHERE id = ? AND user_id = ?")
      .get(id, userId);
    if (!existing) {
      res.status(404).json({ error: "Regra de alerta não encontrada." });
      return;
    }

    currentDb.prepare("DELETE FROM alert_rules WHERE id = ? AND user_id = ?").run(id, userId);
    writeAuditLog(currentDb, {
      userId,
      action: "ALERT_RULE_DELETE",
      entity: "alert_rules",
      entityId: id,
      previousData: existing,
      ipAddress: getClientIp(req),
      requestId: req.requestId,
    });
    res.json({ ok: true });
  });

  router.post("/market-hub/ai/news-analysis", aiLimiter, async (req: Request, res: Response) => {
    const parsed = aiNewsAnalysisSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "Parâmetros inválidos para análise de notícias." });
      return;
    }

    try {
      assertAiConfigured();
      const [macro, tesouro, newsData] = await Promise.all([
        getBcbMacroIndicators(false).catch(() => null),
        getTesouroOffers(false).catch(() => null),
        getMarketNews({ forceRefresh: false }),
      ]);

      const selectedNews = parsed.data.newsId
        ? newsData.items.filter((n) => n.id === parsed.data.newsId)
        : newsData.items.slice(0, 8);

      const assets = getUserAssetsIfAuthenticated(req);
      const result = await analyzeNewsWithAi({
        news: selectedNews.length > 0 ? selectedNews : newsData.items.slice(0, 6),
        macro,
        offers: tesouro?.offers ?? [],
        assets,
        focusQuestion: parsed.data.focusQuestion,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof AiConfigurationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : "Erro ao consultar a inteligência analítica do SAVIO CDI",
      });
    }
  });

  router.post("/market-hub/ai/daily-bulletin", aiLimiter, async (req: Request, res: Response) => {
    try {
      assertAiConfigured();
      const [macro, tesouro, newsData, pubsData] = await Promise.all([
        getBcbMacroIndicators(false).catch(() => null),
        getTesouroOffers(false).catch(() => null),
        getMarketNews({ forceRefresh: false }),
        getMarketPublications({ forceRefresh: false }),
      ]);

      const assets = getUserAssetsIfAuthenticated(req);
      const bulletin = await generateDailyBulletinWithAi({
        macro,
        offers: tesouro?.offers ?? [],
        news: newsData.items,
        publications: pubsData.items,
        assets,
      });
      res.json(bulletin);
    } catch (err) {
      if (err instanceof AiConfigurationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : "Erro ao gerar BOLETIM DIÁRIO SAVIO INVESTIMENTOS",
      });
    }
  });

  router.post("/market-hub/ai/chat", aiLimiter, async (req: Request, res: Response) => {
    const parsed = aiChatSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || "Pergunta inválida para o CHAT SAVIO.",
      });
      return;
    }

    try {
      assertAiConfigured();
      const [macro, tesouro, newsData, pubsData] = await Promise.all([
        getBcbMacroIndicators(false).catch(() => null),
        getTesouroOffers(false).catch(() => null),
        getMarketNews({ forceRefresh: false }),
        getMarketPublications({ forceRefresh: false }),
      ]);

      const assets = getUserAssetsIfAuthenticated(req);
      const reply = await askSavioChat({
        question: parsed.data.question,
        history: parsed.data.history,
        macro,
        offers: tesouro?.offers ?? [],
        news: newsData.items,
        publications: pubsData.items,
        assets,
      });
      res.json(reply);
    } catch (err) {
      if (err instanceof AiConfigurationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : "Erro ao processar consulta no CHAT SAVIO",
      });
    }
  });

  return router;
}
