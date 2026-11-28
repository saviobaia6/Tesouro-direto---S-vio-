import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createApp } from "../src/server/app.ts";
import { closeDbForTesting } from "../src/server/db.ts";

function extractCookiePair(res: Response, currentCookie: string): string {
  const setCookies =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : res.headers.get("set-cookie")
        ? [res.headers.get("set-cookie")!]
        : [];
  for (const raw of setCookies) {
    const firstPart = raw.split(";")[0]?.trim();
    if (firstPart && firstPart.startsWith("savio_cdi.sid=")) {
      return firstPart;
    }
  }
  return currentCookie;
}

describe("API HTTP End-to-End (Autenticação, CSRF, Carteira, Backup e Módulo 11)", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "savio-api-test-"));
  let server: http.Server;
  let baseUrl = "";
  let prevDataDir: string | undefined;
  let prevGeminiKey: string | undefined;
  let prevNodeEnv: string | undefined;
  let cookie = "";
  let csrfToken = "";

  before(async () => {
    prevDataDir = process.env.SAVIO_DATA_DIR;
    prevGeminiKey = process.env.GEMINI_API_KEY;
    prevNodeEnv = process.env.NODE_ENV;
    process.env.SAVIO_DATA_DIR = tmpDir;
    process.env.NODE_ENV = "test";
    delete process.env.GEMINI_API_KEY;
    closeDbForTesting();

    const app = createApp({
      disableRateLimit: true,
      disableSessionCleanupTimer: true,
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDbForTesting();
    if (prevDataDir === undefined) {
      delete process.env.SAVIO_DATA_DIR;
    } else {
      process.env.SAVIO_DATA_DIR = prevDataDir;
    }
    if (prevGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = prevGeminiKey;
    }
    if (prevNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = prevNodeEnv;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("responde healthcheck e bloqueia rotas protegidas sem sessão (fail-closed 401)", async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    const healthJson = (await health.json()) as { ok: boolean; brand: string };
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.brand, "SAVIO CDI");

    for (const protectedPath of [
      "/api/portfolio/assets",
      "/api/portfolio/summary",
      "/api/settings",
      "/api/diagnostics",
    ]) {
      const r = await fetch(`${baseUrl}${protectedPath}`);
      assert.equal(r.status, 401, `Esperado 401 em ${protectedPath}`);
    }

    const iframeRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Origin: "https://ais-dev-example.us-west1.run.app" },
    });
    const rawSetCookies =
      typeof iframeRes.headers.getSetCookie === "function"
        ? iframeRes.headers.getSetCookie()
        : [iframeRes.headers.get("set-cookie") || ""];
    const sidCookie = rawSetCookies.find((c) => c.startsWith("savio_cdi.sid=")) || "";
    assert.ok(sidCookie.includes("Secure"), "Esperado atributo Secure no cookie HTTPS iframe");
    assert.ok(
      /SameSite=None/i.test(sidCookie),
      "Esperado atributo SameSite=None no cookie HTTPS iframe"
    );
    assert.ok(
      /Partitioned/i.test(sidCookie),
      "Esperado atributo Partitioned no cookie HTTPS iframe"
    );
  });

  it("executa setup do administrador inicial e exige token CSRF em mutações autenticadas", async () => {
    const me0 = await fetch(`${baseUrl}/api/auth/me`);
    cookie = extractCookiePair(me0, cookie);
    const me0Data = (await me0.json()) as {
      authenticated: boolean;
      needsSetup: boolean;
      csrfToken: string;
    };
    assert.equal(me0Data.authenticated, false);
    assert.equal(me0Data.needsSetup, true);

    const setupRes = await fetch(`${baseUrl}/api/auth/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        email: "admin@saviocdi.com.br",
        name: "Savio Admin",
        password: "PasswordForte#2026",
      }),
    });
    assert.equal(setupRes.status, 201);
    cookie = extractCookiePair(setupRes, cookie);
    const setupJson = (await setupRes.json()) as {
      ok: boolean;
      csrfToken: string;
      sessionToken: string;
      user: { role: string };
    };
    assert.equal(setupJson.ok, true);
    assert.equal(setupJson.user.role, "admin");
    csrfToken = setupJson.csrfToken;
    assert.ok(csrfToken.length >= 16);
    assert.ok(setupJson.sessionToken.includes("."));

    // Bearer-only (simulando iframe com cookies de terceiros bloqueados) funciona com CSRF válido
    const bearerList = await fetch(`${baseUrl}/api/portfolio/assets`, {
      headers: { Authorization: `Bearer ${setupJson.sessionToken}` },
    });
    assert.equal(bearerList.status, 200);

    // Bearer forjado deve retornar 401
    const forgedBearer = await fetch(`${baseUrl}/api/portfolio/assets`, {
      headers: { Authorization: `Bearer ${setupJson.sessionToken}tampered` },
    });
    assert.equal(forgedBearer.status, 401);

    // Sem header X-CSRF-Token deve retornar 403
    const noCsrf = await fetch(`${baseUrl}/api/portfolio/assets`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        name: "CDB Sem CSRF",
        category: "CDB / RDB",
        institution: "Banco Teste",
        invested_amount: 1000,
        application_date: "2026-01-10",
        contracted_rate: "110% CDI",
        rate_value: 110,
        indexer: "CDI",
      }),
    });
    assert.equal(noCsrf.status, 403);
  });

  it("executa CRUD completo da carteira, movimentações FIFO/lotes e validação de backup/restore", async () => {
    const createRes = await fetch(`${baseUrl}/api/portfolio/assets`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({
        name: "CDB Banco Alfa 115% CDI",
        category: "CDB / RDB",
        institution: "Banco Alfa",
        invested_amount: 10000,
        application_date: "2025-01-15",
        contracted_rate: "115% CDI",
        rate_value: 115,
        indexer: "CDI",
        maturity_date: "2028-01-15",
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { asset: { id: number; invested_amount: number } };
    const assetId = created.asset.id;

    // Novo aporte e resgate parcial
    const aporteRes = await fetch(`${baseUrl}/api/portfolio/transactions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({
        asset_id: assetId,
        type: "APORTE",
        amount: 5000,
        tx_date: "2025-06-15",
        notes: "Aporte adicional",
      }),
    });
    assert.equal(aporteRes.status, 201);

    const resgateRes = await fetch(`${baseUrl}/api/portfolio/transactions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({
        asset_id: assetId,
        type: "RESGATE",
        amount: 3000,
        tx_date: "2026-01-10",
        notes: "Resgate parcial",
      }),
    });
    assert.equal(resgateRes.status, 201);

    const lotsRes = await fetch(`${baseUrl}/api/portfolio/lots`, {
      headers: { Cookie: cookie },
    });
    assert.equal(lotsRes.status, 200);
    const lotsJson = (await lotsRes.json()) as {
      valuation: { totalPrincipal: number; lots: Array<{ id: string }> };
    };
    assert.equal(lotsJson.valuation.totalPrincipal, 12000);
    assert.equal(lotsJson.valuation.lots.length, 2);

    // Exporta backup oficial com SHA-256
    const backupRes = await fetch(`${baseUrl}/api/portfolio/backup`, {
      headers: { Cookie: cookie },
    });
    assert.equal(backupRes.status, 200);
    const backup = (await backupRes.json()) as {
      assets: Array<Record<string, unknown>>;
      settings: Record<string, string>;
      checksumSha256: string;
    };
    assert.equal(backup.assets.length, 1);
    assert.equal(backup.checksumSha256.length, 64);

    // Rejeita restore sem confirmReplace: true
    const noConfirm = await fetch(`${baseUrl}/api/portfolio/restore`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({
        assets: backup.assets,
        settings: backup.settings,
        checksumSha256: backup.checksumSha256,
      }),
    });
    assert.equal(noConfirm.status, 400);

    // Rejeita restore com checksum inválido
    const badChecksum = await fetch(`${baseUrl}/api/portfolio/restore`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({
        confirmReplace: true,
        assets: backup.assets,
        settings: backup.settings,
        checksumSha256: crypto.createHash("sha256").update("corrupt").digest("hex"),
      }),
    });
    assert.equal(badChecksum.status, 400);

    // Aceita restore válido e gera snapshot AUTO_PRE_RESTORE
    const goodRestore = await fetch(`${baseUrl}/api/portfolio/restore`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({
        confirmReplace: true,
        assets: backup.assets,
        settings: backup.settings,
        checksumSha256: backup.checksumSha256,
      }),
    });
    assert.equal(goodRestore.status, 200);

    const auditRes = await fetch(`${baseUrl}/api/portfolio/audit-logs`, {
      headers: { Cookie: cookie },
    });
    assert.equal(auditRes.status, 200);
    const auditJson = (await auditRes.json()) as {
      backups: Array<{ action_type: string }>;
    };
    assert.ok(auditJson.backups.some((b) => b.action_type === "AUTO_PRE_RESTORE"));
    assert.ok(auditJson.backups.some((b) => b.action_type === "RESTORE"));
  });

  it("cria e remove regras de alertas inteligentes e retorna 503 quando GEMINI_API_KEY está ausente", async () => {
    const createAlert = await fetch(`${baseUrl}/api/market-hub/alerts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({
        name: "Prefixado acima de 13% a.a.",
        rule_type: "TESOURO_PRE_TAXA",
        threshold_value: 13.0,
      }),
    });
    assert.equal(createAlert.status, 201);
    const alertJson = (await createAlert.json()) as { rule: { id: number } };

    const delAlert = await fetch(`${baseUrl}/api/market-hub/alerts/${alertJson.rule.id}`, {
      method: "DELETE",
      headers: {
        Cookie: cookie,
        "X-CSRF-Token": csrfToken,
      },
    });
    assert.equal(delAlert.status, 200);

    const aiChat = await fetch(`${baseUrl}/api/market-hub/ai/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ question: "Qual o impacto da Selic?" }),
    });
    assert.equal(aiChat.status, 503);
  });
});
