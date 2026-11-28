import argon2 from "argon2";
import type Database from "better-sqlite3";
import crypto from "crypto";
import type { AuthUser } from "../types/finance.ts";
import { writeAuditLog } from "./db.ts";
import { logEvent } from "./logger.ts";

export interface DbUserRow {
  id: number;
  email: string;
  name: string;
  role: "admin" | "user";
  password_hash: string;
  recovery_token_hash: string | null;
  recovery_expires_at: string | null;
  failed_attempts: number;
  locked_until: string | null;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function ensureEnvAdminUser(db: Database.Database): void {
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (!envEmail || !envHash) return;

  const existing = db
    .prepare("SELECT id, role, password_hash FROM users WHERE email = ?")
    .get(envEmail) as { id: number; role: string; password_hash: string } | undefined;

  if (!existing) {
    db.prepare(
      `INSERT INTO users (email, name, role, password_hash)
       VALUES (?, 'Administrador SAVIO CDI', 'admin', ?)`
    ).run(envEmail, envHash);
    logEvent("info", "auth", "Conta administradora sincronizada via variáveis de ambiente");
  } else if (existing.password_hash !== envHash || existing.role !== "admin") {
    db.prepare(
      `UPDATE users SET role = 'admin', password_hash = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(envHash, existing.id);
  }
}

export function needsInitialSetup(db: Database.Database): boolean {
  if (process.env.ADMIN_PASSWORD_HASH?.trim()) {
    return false;
  }
  const row = db.prepare("SELECT COUNT(*) as total FROM users").get() as { total: number };
  return row.total === 0;
}

export async function setupInitialAdmin(
  db: Database.Database,
  params: {
    email: string;
    name: string;
    password: string;
    ipAddress?: string | null;
    requestId?: string | null;
  }
): Promise<AuthUser> {
  const email = params.email.trim().toLowerCase();
  const name = params.name.trim();
  const passwordHash = await hashPassword(params.password);

  const tx = db.transaction(() => {
    const countRow = db.prepare("SELECT COUNT(*) as total FROM users").get() as { total: number };
    if (countRow.total > 0 || process.env.ADMIN_PASSWORD_HASH?.trim()) {
      throw new Error("Configuração inicial já foi concluída.");
    }

    const info = db
      .prepare(
        `INSERT INTO users (email, name, role, password_hash)
         VALUES (?, ?, 'admin', ?)`
      )
      .run(email, name, passwordHash);

    const userId = Number(info.lastInsertRowid);

    // Vincula registros legados da carteira ao administrador inicial
    db.prepare("UPDATE portfolio_assets SET user_id = ? WHERE user_id IS NULL").run(userId);
    db.prepare("UPDATE portfolio_transactions SET user_id = ? WHERE user_id IS NULL").run(userId);
    db.prepare("UPDATE investment_lots SET user_id = ? WHERE user_id IS NULL").run(userId);

    writeAuditLog(db, {
      userId,
      action: "ADMIN_INITIAL_SETUP",
      entity: "users",
      entityId: userId,
      newData: { email, name, role: "admin" },
      ipAddress: params.ipAddress,
      requestId: params.requestId,
    });

    return {
      id: userId,
      email,
      name,
      role: "admin" as const,
    };
  });

  return tx();
}

export async function registerStandardUser(
  db: Database.Database,
  params: {
    email: string;
    name: string;
    password: string;
    ipAddress?: string | null;
    requestId?: string | null;
  }
): Promise<AuthUser> {
  const email = params.email.trim().toLowerCase();
  const name = params.name.trim();

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (existing) {
    throw new Error("Já existe uma conta cadastrada com este e-mail.");
  }

  const passwordHash = await hashPassword(params.password);
  const info = db
    .prepare(
      `INSERT INTO users (email, name, role, password_hash)
       VALUES (?, ?, 'user', ?)`
    )
    .run(email, name, passwordHash);

  const userId = Number(info.lastInsertRowid);
  writeAuditLog(db, {
    userId,
    action: "USER_REGISTER",
    entity: "users",
    entityId: userId,
    newData: { email, name, role: "user" },
    ipAddress: params.ipAddress,
    requestId: params.requestId,
  });

  return { id: userId, email, name, role: "user" };
}

export async function authenticateUser(
  db: Database.Database,
  params: {
    email: string;
    password: string;
    ipAddress?: string | null;
    requestId?: string | null;
  }
): Promise<{ ok: true; user: AuthUser } | { ok: false; status: number; error: string }> {
  const email = params.email.trim().toLowerCase();
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email) as
    | DbUserRow
    | undefined;

  if (!user) {
    return { ok: false, status: 401, error: "Credenciais inválidas." };
  }

  if (user.locked_until) {
    const lockUntilMs = new Date(`${user.locked_until}Z`).getTime();
    if (Number.isFinite(lockUntilMs) && lockUntilMs > Date.now()) {
      writeAuditLog(db, {
        userId: user.id,
        action: "LOGIN_BLOCKED_LOCKOUT",
        entity: "users",
        entityId: user.id,
        ipAddress: params.ipAddress,
        requestId: params.requestId,
      });
      return {
        ok: false,
        status: 429,
        error: "Conta temporariamente bloqueada por excesso de tentativas. Aguarde alguns minutos.",
      };
    }
  }

  // Se ADMIN_EMAIL e ADMIN_PASSWORD_HASH estiverem configurados no ambiente, têm precedência
  const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  const hashToVerify =
    envEmail && envHash && email === envEmail ? envHash : user.password_hash;

  const valid = await verifyPassword(hashToVerify, params.password);
  if (!valid) {
    const nextAttempts = (user.failed_attempts ?? 0) + 1;
    const shouldLock = nextAttempts >= MAX_FAILED_ATTEMPTS;
    const lockedUntil = shouldLock
      ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString().slice(0, 19).replace("T", " ")
      : null;

    db.prepare(
      `UPDATE users
       SET failed_attempts = ?, locked_until = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextAttempts, lockedUntil, user.id);

    writeAuditLog(db, {
      userId: user.id,
      action: shouldLock ? "LOGIN_LOCKED" : "LOGIN_FAILED",
      entity: "users",
      entityId: user.id,
      newData: { failedAttempts: nextAttempts },
      ipAddress: params.ipAddress,
      requestId: params.requestId,
    });

    return {
      ok: false,
      status: shouldLock ? 429 : 401,
      error: shouldLock
        ? "Muitas tentativas inválidas. Acesso bloqueado temporariamente por segurança."
        : "Credenciais inválidas.",
    };
  }

  db.prepare(
    `UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?`
  ).run(user.id);

  writeAuditLog(db, {
    userId: user.id,
    action: "LOGIN_SUCCESS",
    entity: "users",
    entityId: user.id,
    ipAddress: params.ipAddress,
    requestId: params.requestId,
  });

  return {
    ok: true,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
  };
}

export function createRecoveryToken(
  db: Database.Database,
  email: string,
  ipAddress?: string | null,
  requestId?: string | null
): string | null {
  const normEmail = email.trim().toLowerCase();
  const user = db.prepare("SELECT id FROM users WHERE email = ?").get(normEmail) as
    | { id: number }
    | undefined;
  if (!user) return null;

  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = new Date(Date.now() + 15 * 60_000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");

  db.prepare(
    `UPDATE users
     SET recovery_token_hash = ?, recovery_expires_at = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(tokenHash, expiresAt, user.id);

  writeAuditLog(db, {
    userId: user.id,
    action: "RECOVERY_REQUESTED",
    entity: "users",
    entityId: user.id,
    ipAddress,
    requestId,
  });

  return rawToken;
}

export async function confirmRecoveryToken(
  db: Database.Database,
  params: {
    email: string;
    token: string;
    newPassword: string;
    ipAddress?: string | null;
    requestId?: string | null;
  }
): Promise<boolean> {
  const normEmail = params.email.trim().toLowerCase();
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(normEmail) as
    | DbUserRow
    | undefined;
  if (!user || !user.recovery_token_hash || !user.recovery_expires_at) {
    return false;
  }

  const expiresMs = new Date(`${user.recovery_expires_at}Z`).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs < Date.now()) {
    return false;
  }

  const candidateHash = crypto.createHash("sha256").update(params.token.trim()).digest("hex");
  const a = Buffer.from(candidateHash, "hex");
  const b = Buffer.from(user.recovery_token_hash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  const newHash = await hashPassword(params.newPassword);
  db.prepare(
    `UPDATE users
     SET password_hash = ?, recovery_token_hash = NULL, recovery_expires_at = NULL,
         failed_attempts = 0, locked_until = NULL, updated_at = datetime('now')
     WHERE id = ?`
  ).run(newHash, user.id);

  writeAuditLog(db, {
    userId: user.id,
    action: "PASSWORD_RECOVERED",
    entity: "users",
    entityId: user.id,
    ipAddress: params.ipAddress,
    requestId: params.requestId,
  });

  return true;
}
