declare module "better-sqlite3-session-store" {
  import type session from "express-session";
  import type Database from "better-sqlite3";

  interface SqliteStoreOptions {
    client: Database.Database;
    expired?: {
      clear?: boolean;
      intervalMs?: number;
    };
  }

  function createSqliteStore(sess: typeof session): {
    new (options: SqliteStoreOptions): session.Store;
  };

  export = createSqliteStore;
}
