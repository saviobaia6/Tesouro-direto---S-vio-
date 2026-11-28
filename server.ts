import express from "express";
import fs from "fs";
import path from "path";
import { createServer as createViteServer } from "vite";
import { createApp } from "./src/server/app.ts";
import { logEvent } from "./src/server/logger.ts";

const PORT = Number(process.env.APP_PORT || 3000);
const HOST =
  process.env.HOST ||
  (process.env.K_SERVICE || process.env.ALLOW_EXTERNAL_BIND === "true"
    ? "0.0.0.0"
    : "127.0.0.1");

async function startServer() {
  const app = createApp();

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

  app.listen(PORT, HOST, () => {
    logEvent("info", "server", `SAVIO CDI ativo em http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  logEvent("error", "server", "Erro fatal ao iniciar servidor", {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
