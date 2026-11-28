import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import type { AuthUser } from "../../types/finance.ts";
import { getDb } from "../db.ts";

declare module "express-session" {
  interface SessionData {
    userId?: number;
    userRole?: "admin" | "user";
    csrfToken?: string;
  }
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      requestId?: string;
    }
  }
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
  const userId = req.session?.userId;
  if (!userId) {
    res.status(401).json({ error: "Autenticação obrigatória para acessar este recurso." });
    return;
  }

  const db = getDb();
  const user = db
    .prepare("SELECT id, email, name, role FROM users WHERE id = ?")
    .get(userId) as AuthUser | undefined;

  if (!user) {
    req.session.destroy(() => {});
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

  const sessionToken = req.session?.csrfToken;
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
