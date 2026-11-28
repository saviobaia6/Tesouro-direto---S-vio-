import BetterSqlite3SessionStore from "better-sqlite3-session-store";
import crypto from "crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import session from "express-session";
import helmet from "helmet";
import { getDb } from "./db.ts";
import { logEvent } from "./logger.ts";
import { attachRequestContext, isHttpsRequest } from "./middleware/auth.ts";
import { createApiRouter } from "./routes.ts";

export interface CreateAppOptions {
  disableRateLimit?: boolean;
  disableSessionCleanupTimer?: boolean;
}

let fallbackEphemeralSecret: string | null = null;

function resolveSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (!fallbackEphemeralSecret) {
    fallbackEphemeralSecret = crypto.randomBytes(32).toString("hex");
    if (process.env.NODE_ENV !== "test") {
      logEvent(
        "warn",
        "security",
        "SESSION_SECRET não configurado; usando segredo efêmero em memória para esta execução."
      );
    }
  }
  return fallbackEphemeralSecret;
}

export function createApp(options: CreateAppOptions = {}): express.Express {
  const db = getDb();
  const app = express();

  // Confia no proxy reverso do ambiente (Cloud Run / AI Studio)
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(attachRequestContext);

  app.use(
    helmet({
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
          fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
          imgSrc: ["'self'", "data:", "blob:"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'self'", "https://aistudio.google.com", "https://*.google.com"],
        },
      },
    })
  );

  // Garante que express-session reconheça HTTPS atrás do proxy do Cloud Run / AI Studio iframe
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (isHttpsRequest(req) && !req.headers["x-forwarded-proto"]) {
      req.headers["x-forwarded-proto"] = "https";
    }
    next();
  });

  // Adiciona atributo Partitioned em cookies de sessão quando trafegados via HTTPS (iframe cross-site)
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (isHttpsRequest(req)) {
      const origSetHeader = res.setHeader.bind(res);
      res.setHeader = function patchedSetHeader(
        name: string,
        value: number | string | readonly string[]
      ) {
        if (name.toLowerCase() === "set-cookie") {
          const patchCookie = (cookieStr: string) =>
            cookieStr.startsWith("savio_cdi.sid=") && !/;\s*Partitioned/i.test(cookieStr)
              ? `${cookieStr}; Partitioned`
              : cookieStr;
          if (Array.isArray(value)) {
            return origSetHeader(name, value.map((v) => patchCookie(String(v))));
          }
          return origSetHeader(name, patchCookie(String(value)));
        }
        return origSetHeader(name, value);
      };
    }
    next();
  });

  const SqliteStore = BetterSqlite3SessionStore(session);
  const store = new SqliteStore({
    client: db,
    expired: {
      clear: !options.disableSessionCleanupTimer,
      intervalMs: 15 * 60 * 1000,
    },
  });

  app.use(
    session({
      name: "savio_cdi.sid",
      secret: resolveSessionSecret(),
      store,
      proxy: true,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        maxAge: 8 * 60 * 60 * 1000,
      },
    })
  );

  // Ajusta dinamicamente Secure / SameSite conforme o protocolo da requisição
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.session?.cookie) {
      const https = isHttpsRequest(req);
      req.session.cookie.secure = https;
      req.session.cookie.sameSite = https ? "none" : "lax";
      req.session.cookie.httpOnly = true;
    }
    next();
  });

  app.use(express.json({ limit: "2mb" }));

  if (!options.disableRateLimit) {
    const apiLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 240,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Limite de requisições excedido. Tente novamente em instantes." },
    });
    app.use("/api", apiLimiter);
  }

  app.use("/api", createApiRouter({ disableRateLimit: options.disableRateLimit }));

  // Tratamento centralizado de erros sem vazamento de stack trace
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : String(err);
    logEvent("error", "http", "Erro interno tratado no servidor", {
      requestId: req.requestId,
      path: req.originalUrl,
      error: message,
    });
    if (res.headersSent) return;
    res.status(500).json({
      error: "Erro interno ao processar a requisição.",
      requestId: req.requestId,
    });
  });

  return app;
}
