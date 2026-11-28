import express from "express";
import fs from "fs";
import path from "path";
import { createServer as createViteServer } from "vite";
import { getDb } from "./src/server/db.ts";
import { logEvent } from "./src/server/logger.ts";
import { createApiRouter } from "./src/server/routes.ts";

const PORT = 3000;

async function startServer() {
  // Inicializa banco SQLite na subida
  getDb();

  const app = express();
  app.use(express.json({ limit: "2mb" }));

  // Rotas de API backend
  app.use("/api", createApiRouter());

  const isProd = process.env.NODE_ENV === "production";
  if (isProd) {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("/{*path}", (_req, res) => {
      const indexHtml = path.join(distDir, "index.html");
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build de produção não encontrado.");
      }
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    logEvent("info", "server", `Radar de Investimentos ativo na porta ${PORT}`);
  });
}

startServer().catch((err) => {
  logEvent("error", "server", "Erro fatal ao iniciar servidor", {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
