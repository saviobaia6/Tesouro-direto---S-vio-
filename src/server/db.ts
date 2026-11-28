import Database from "better-sqlite3";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { logEvent } from "./logger.ts";

let dbInstance: Database.Database | null = null;

export function getDataDir(): string {
  const dir = process.env.SAVIO_DATA_DIR
    ? path.resolve(process.env.SAVIO_DATA_DIR)
    : path.resolve(process.cwd(), "data");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function closeDbForTesting(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close errors
    }
    dbInstance = null;
  }
}

function hasColumn(db: Database.Database, table: string, col: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return cols.some((c) => c.name === col);
}

function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set(
    (
      db.prepare("SELECT version FROM schema_migrations").all() as Array<{
        version: number;
      }>
    ).map((r) => r.version)
  );

  if (!applied.has(1)) {
    const m1 = db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
          password_hash TEXT NOT NULL,
          recovery_token_hash TEXT,
          recovery_expires_at TEXT,
          failed_attempts INTEGER NOT NULL DEFAULT 0,
          locked_until TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS sessions (
          sid TEXT NOT NULL PRIMARY KEY,
          sess JSON NOT NULL,
          expire TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER,
          action TEXT NOT NULL,
          entity TEXT NOT NULL,
          entity_id TEXT,
          previous_data TEXT,
          new_data TEXT,
          ip_address TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          request_id TEXT
        );

        CREATE TRIGGER IF NOT EXISTS prevent_audit_logs_update
        BEFORE UPDATE ON audit_logs
        BEGIN
          SELECT RAISE(ABORT, 'audit_logs é imutável: atualizações não são permitidas.');
        END;

        CREATE TRIGGER IF NOT EXISTS prevent_audit_logs_delete
        BEFORE DELETE ON audit_logs
        BEGIN
          SELECT RAISE(ABORT, 'audit_logs é imutável: exclusões não são permitidas.');
        END;

        CREATE TABLE IF NOT EXISTS investment_lots (
          id TEXT PRIMARY KEY,
          asset_id INTEGER NOT NULL,
          user_id INTEGER,
          application_date TEXT NOT NULL,
          principal REAL NOT NULL CHECK (principal >= 0),
          remaining_principal REAL NOT NULL CHECK (remaining_principal >= 0),
          quantity REAL NOT NULL DEFAULT 1,
          remaining_quantity REAL NOT NULL DEFAULT 1,
          unit_price REAL DEFAULT 0,
          notes TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (asset_id) REFERENCES portfolio_assets(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS backup_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER,
          action_type TEXT NOT NULL CHECK (action_type IN ('EXPORT', 'AUTO_PRE_RESTORE', 'AUTO_PRE_CLEAR', 'RESTORE')),
          assets_count INTEGER NOT NULL DEFAULT 0,
          checksum_sha256 TEXT NOT NULL,
          snapshot_json TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `);

      if (!hasColumn(db, "portfolio_assets", "user_id")) {
        db.exec("ALTER TABLE portfolio_assets ADD COLUMN user_id INTEGER;");
      }
      if (!hasColumn(db, "portfolio_transactions", "user_id")) {
        db.exec("ALTER TABLE portfolio_transactions ADD COLUMN user_id INTEGER;");
      }
      if (!hasColumn(db, "portfolio_transactions", "lot_id")) {
        db.exec("ALTER TABLE portfolio_transactions ADD COLUMN lot_id TEXT;");
      }

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
        CREATE INDEX IF NOT EXISTS idx_sessions_expire ON sessions(expire);
        CREATE INDEX IF NOT EXISTS idx_audit_user_date ON audit_logs(user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity, entity_id);
        CREATE INDEX IF NOT EXISTS idx_lots_asset_date ON investment_lots(asset_id, application_date);
        CREATE INDEX IF NOT EXISTS idx_lots_user ON investment_lots(user_id);
        CREATE INDEX IF NOT EXISTS idx_assets_user ON portfolio_assets(user_id);
        CREATE INDEX IF NOT EXISTS idx_tx_asset_date ON portfolio_transactions(asset_id, tx_date);
        CREATE INDEX IF NOT EXISTS idx_backup_user_date ON backup_history(user_id, created_at);
      `);

      db.prepare("INSERT INTO schema_migrations (version, name) VALUES (?, ?)").run(
        1,
        "security_users_sessions_audit_lots_backup"
      );
    });
    m1();
  }

  if (!applied.has(2)) {
    const m2 = db.transaction(() => {
      const assetsWithoutLots = db
        .prepare(
          `SELECT a.id, a.user_id, a.application_date, a.invested_amount, a.quantity
           FROM portfolio_assets a
           WHERE a.invested_amount > 0
             AND NOT EXISTS (SELECT 1 FROM investment_lots l WHERE l.asset_id = a.id)`
        )
        .all() as Array<{
        id: number;
        user_id: number | null;
        application_date: string;
        invested_amount: number;
        quantity: number;
      }>;

      const insertLot = db.prepare(
        `INSERT INTO investment_lots
         (id, asset_id, user_id, application_date, principal, remaining_principal, quantity, remaining_quantity, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const a of assetsWithoutLots) {
        const lotId = `LOT-${a.id}-INIT-${crypto.randomBytes(3).toString("hex")}`;
        const qty = a.quantity > 0 ? a.quantity : 1;
        insertLot.run(
          lotId,
          a.id,
          a.user_id,
          a.application_date,
          a.invested_amount,
          a.invested_amount,
          qty,
          qty,
          "Lote inicial migrado automaticamente"
        );
      }

      db.prepare("INSERT INTO schema_migrations (version, name) VALUES (?, ?)").run(
        2,
        "backfill_investment_lots"
      );
    });
    m2();
  }

  if (!applied.has(3)) {
    const m3 = db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS alert_rules (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          rule_type TEXT NOT NULL CHECK (
            rule_type IN (
              'TESOURO_PRE_TAXA',
              'TESOURO_IPCA_TAXA',
              'SELIC_MUDANCA',
              'IPCA_LIMITE',
              'VENCIMENTO_PROXIMO',
              'NOTICIA_CARTEIRA',
              'OPORTUNIDADE_CDI'
            )
          ),
          threshold_value REAL NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          notes TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_alert_rules_user ON alert_rules(user_id);

        CREATE TABLE IF NOT EXISTS market_feed_cache (
          cache_key TEXT PRIMARY KEY,
          payload_json TEXT NOT NULL,
          fetched_at TEXT NOT NULL,
          ttl_seconds INTEGER NOT NULL DEFAULT 900
        );
      `);

      db.prepare("INSERT INTO schema_migrations (version, name) VALUES (?, ?)").run(
        3,
        "market_hub_alerts_and_feed_cache"
      );
    });
    m3();
  }

  if (!applied.has(4)) {
    const m4 = db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS backup_history_v4 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER,
          action_type TEXT NOT NULL CHECK (action_type IN ('EXPORT', 'AUTO_PRE_RESTORE', 'AUTO_PRE_CLEAR', 'RESTORE')),
          assets_count INTEGER NOT NULL DEFAULT 0,
          checksum_sha256 TEXT NOT NULL,
          snapshot_json TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        INSERT INTO backup_history_v4 (id, user_id, action_type, assets_count, checksum_sha256, snapshot_json, created_at)
        SELECT id, user_id, action_type, assets_count, checksum_sha256, snapshot_json, created_at FROM backup_history;

        DROP TABLE backup_history;
        ALTER TABLE backup_history_v4 RENAME TO backup_history;
        CREATE INDEX IF NOT EXISTS idx_backup_user_date ON backup_history(user_id, created_at);
      `);

      db.prepare("INSERT INTO schema_migrations (version, name) VALUES (?, ?)").run(
        4,
        "backup_history_auto_pre_clear"
      );
    });
    m4();
  }
}

export function getDb(customPath?: string): Database.Database {
  if (dbInstance && !customPath) {
    return dbInstance;
  }

  const dbPath = customPath || path.join(getDataDir(), "radar_investimentos.db");
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  db.exec(`
    CREATE TABLE IF NOT EXISTS portfolio_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      institution TEXT NOT NULL,
      invested_amount REAL NOT NULL CHECK (invested_amount >= 0),
      application_date TEXT NOT NULL,
      contracted_rate TEXT NOT NULL,
      rate_value REAL DEFAULT 0,
      indexer TEXT DEFAULT 'CDI',
      maturity_date TEXT,
      quantity REAL DEFAULT 1,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS portfolio_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('APORTE', 'RESGATE')),
      amount REAL NOT NULL CHECK (amount > 0),
      quantity_delta REAL DEFAULT 0,
      tx_date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES portfolio_assets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS api_cache_meta (
      cache_key TEXT PRIMARY KEY,
      source_name TEXT NOT NULL,
      source_url TEXT NOT NULL,
      fetched_at TEXT NOT NULL,
      last_data_date TEXT,
      row_count INTEGER DEFAULT 0,
      status TEXT NOT NULL,
      error_message TEXT
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  runMigrations(db);

  if (!customPath) {
    dbInstance = db;
    logEvent("info", "db", "Banco SQLite SAVIO CDI inicializado com migrações versionadas", {
      dbPath,
    });
  }
  return db;
}

export function writeAuditLog(
  db: Database.Database,
  entry: {
    userId?: number | null;
    action: string;
    entity: string;
    entityId?: string | number | null;
    previousData?: unknown;
    newData?: unknown;
    ipAddress?: string | null;
    requestId?: string | null;
  }
): void {
  db.prepare(
    `INSERT INTO audit_logs (user_id, action, entity, entity_id, previous_data, new_data, ip_address, request_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.userId ?? null,
    entry.action,
    entry.entity,
    entry.entityId !== undefined && entry.entityId !== null ? String(entry.entityId) : null,
    entry.previousData !== undefined ? JSON.stringify(entry.previousData) : null,
    entry.newData !== undefined ? JSON.stringify(entry.newData) : null,
    entry.ipAddress ?? null,
    entry.requestId ?? null
  );
}

export function setSetting(db: Database.Database, key: string, value: string): void {
  const stmt = db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `);
  stmt.run(key, value);
}

export function getAllSettings(db: Database.Database): Record<string, string> {
  const rows = db.prepare("SELECT key, value FROM app_settings").all() as Array<{
    key: string;
    value: string;
  }>;
  const out: Record<string, string> = {};
  for (const r of rows) {
    out[r.key] = r.value;
  }
  return out;
}

export function recordCacheMeta(
  db: Database.Database,
  meta: {
    cache_key: string;
    source_name: string;
    source_url: string;
    last_data_date?: string | null;
    row_count?: number;
    status: "ok" | "error";
    error_message?: string | null;
  }
): void {
  db.prepare(
    `
    INSERT INTO api_cache_meta (cache_key, source_name, source_url, fetched_at, last_data_date, row_count, status, error_message)
    VALUES (?, ?, ?, datetime('now'), ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      source_name = excluded.source_name,
      source_url = excluded.source_url,
      fetched_at = datetime('now'),
      last_data_date = excluded.last_data_date,
      row_count = excluded.row_count,
      status = excluded.status,
      error_message = excluded.error_message
    `
  ).run(
    meta.cache_key,
    meta.source_name,
    meta.source_url,
    meta.last_data_date ?? null,
    meta.row_count ?? 0,
    meta.status,
    meta.error_message ?? null
  );
}
