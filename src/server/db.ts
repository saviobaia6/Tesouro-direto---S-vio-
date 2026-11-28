import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { logEvent } from "./logger.ts";

let dbInstance: Database.Database | null = null;

export function getDataDir(): string {
  const dir = path.resolve(process.cwd(), "data");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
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

  if (!customPath) {
    dbInstance = db;
    logEvent("info", "db", "Banco SQLite inicializado", { dbPath });
  }
  return db;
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
