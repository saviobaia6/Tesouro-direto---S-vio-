import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import type { AuthUser } from "../../types/finance.ts";
import { getDb } from "../db.ts";
import { logEvent } from "../logger.ts";

declare module "express-session" {
  interface SessionData {
    userId?: number;
    userRole?: "admin" | "user";
    csrfToken?: string;
  }
}

export interface ResolvedSessionInfo {
  sid: string;
  userId: number;
  csrfToken?: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      requestId?: string;
      resolvedSession?: ResolvedSessionInfo;
    }
  }
}

let fallbackEphemeralSecret: string | null = null;

export function resolveSessionSecret(): string {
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

export function signSessionToken(sid: string): string {
  const sig = crypto.createHmac("sha256", resolveSessionSecret()).update(sid).digest("hex");
  return `${sid}.${sig}`;
}

export function verifySignedSessionToken(rawToken: string): string | null {
  const idx = rawToken.lastIndexOf(".");
  if (idx <= 0) return null;
  const sid = rawToken.slice(0, idx);
  const sig = rawToken.slice(idx + 1);
  if (!sid || sig.length !== 64) return null;
  const expected = crypto.createHmac("sha256", resolveSessionSecret()).update(sid).digest("hex");
  const a = Buffer.from(sig, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return sid;
}

export function resolveSessionFromRequest(req: Request): ResolvedSessionInfo | null {
  if (req.resolvedSession) return req.resolvedSession;

  if (req.session?.userId) {
    const info: ResolvedSessionInfo = {
      sid: req.sessionID,
      userId: req.session.userId,
      csrfToken: req.session.csrfToken,
    };
    req.resolvedSession = info;
    return info;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    const sid = verifySignedSessionToken(token);
    if (!sid) return null;

    const db = getDb();
    const row = db
      .prepare("SELECT sess, expire FROM sessions WHERE sid = ?")
      .get(sid) as { sess: string; expire: string } | undefined;
    if (!row) return null;

    const expireMs = new Date(row.expire).getTime();
    if (!Number.isFinite(expireMs) || expireMs <= Date.now()) {
      return null;
    }

    try {
      const parsed = JSON.parse(row.sess) as { userId?: number; csrfToken?: string };
      if (!parsed.userId) return null;
      const info: ResolvedSessionInfo = {
        sid,
        userId: parsed.userId,
        csrfToken: parsed.csrfToken,
      };
      req.resolvedSession = info;
      return info;
    } catch {
      return null;
    }
  }

  return null;
}

export function attachRequestContext(req: Request, res: Response, next: NextFunction): void {
  const id = crypto.randomUUID();
  req.requestId = id;
  res.setHeader("X-Request-Id", id);
  next();
}

export function ensureCsrfToken(req: Request): string {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString("hex");
  }
  return req.session.csrfToken;
}

export function getClientIp(req: Request): string {
  const xff = req.headers["x-forwarded-for"];
  if (typeof xff === "string" && xff.trim()) {
    return xff.split(",")[0].trim();
  }
  return req.ip || req.socket.remoteAddress || "unknown";
}

export function isHttpsRequest(req: Request): boolean {
  if (process.env.FORCE_SECURE_COOKIE === "true") return true;
  if (req.secure) return true;

  const xfp = String(req.headers["x-forwarded-proto"] || "").toLowerCase();
  if (xfp.includes("https")) return true;

  const origin = String(req.headers.origin || "").toLowerCase();
  const referer = String(req.headers.referer || "").toLowerCase();
  if (origin.startsWith("https://") || referer.startsWith("https://")) return true;

  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").toLowerCase();
  if (host.includes(".run.app")) return true;

  const explicitLocalHttp =
    origin.startsWith("http://localhost") ||
    origin.startsWith("http://127.0.0.1") ||
    referer.startsWith("http://localhost") ||
    referer.startsWith("http://127.0.0.1");

  if (
    !explicitLocalHttp &&
    process.env.NODE_ENV !== "test" &&
    (Boolean(process.env.K_SERVICE) ||
      String(process.env.APP_URL || "").toLowerCase().startsWith("https://"))
  ) {
    return true;
  }

  return false;
}

function isOriginAllowed(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Same-origin or non-browser client without Origin
  try {
    const parsedOrigin = new URL(origin);
    const forwardedHost = req.headers["x-forwarded-host"];
    const hostHeader =
      (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) || req.headers.host;
    if (hostHeader && parsedOrigin.host === hostHeader) {
      return true;
    }
    const appUrl = process.env.APP_URL;
    if (appUrl && appUrl !== "MY_APP_URL") {
      try {
        if (parsedOrigin.host === new URL(appUrl).host) return true;
      } catch {
        // Ignore malformed APP_URL
      }
    }
    if (
      Boolean(process.env.K_SERVICE) &&
      parsedOrigin.protocol === "https:" &&
      parsedOrigin.hostname.endsWith(".run.app")
    ) {
      return true;
    }
    // Permitir localhost/127.0.0.1 em desenvolvimento local
    if (
      process.env.NODE_ENV !== "production" &&
      (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const sessionInfo = resolveSessionFromRequest(req);
  if (!sessionInfo) {
    res.status(401).json({ error: "Autenticação obrigatória para acessar este recurso." });
    return;
  }

  const db = getDb();
  const user = db
    .prepare("SELECT id, email, name, role FROM users WHERE id = ?")
    .get(sessionInfo.userId) as AuthUser | undefined;

  if (!user) {
    if (req.session) {
      req.session.destroy(() => {});
    }
    res.status(401).json({ error: "Sessão inválida ou expirada." });
    return;
  }

  req.authUser = user;
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (!req.authUser || req.authUser.role !== "admin") {
      res.status(403).json({ error: "Acesso restrito a administradores da plataforma." });
      return;
    }
    next();
  });
}

export function verifyCsrf(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    next();
    return;
  }

  if (!isOriginAllowed(req)) {
    res.status(403).json({ error: "Origem da requisição não autorizada." });
    return;
  }

  const resolved = resolveSessionFromRequest(req);
  const sessionToken = req.session?.csrfToken || resolved?.csrfToken;
  const headerToken = req.headers["x-csrf-token"];

  if (typeof headerToken !== "string" || !sessionToken) {
    res.status(403).json({ error: "Token CSRF ausente ou sessão expirada." });
    return;
  }

  const bufA = Buffer.from(headerToken, "utf-8");
  const bufB = Buffer.from(sessionToken, "utf-8");
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    res.status(403).json({ error: "Token CSRF inválido." });
    return;
  }

  next();
}
