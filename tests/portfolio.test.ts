import assert from "node:assert/strict";
import fs from "node:fs";
import type http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { createApp } from "../src/server/app.ts";
import { closeDbForTesting } from "../src/server/db.ts";

function updateCookie(res: Response, prev: string): string {
  const list =
    typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : res.headers.get("set-cookie")
        ? [res.headers.get("set-cookie")!]
        : [];
  for (const item of list) {
    const pair = item.split(";")[0]?.trim();
    if (pair && pair.startsWith("savio_cdi.sid=")) {
      return pair;
    }
  }
  return prev;
}

describe("Isolamento de Dados por Usuário e Séries Determinísticas da Carteira", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "savio-portfolio-test-"));
  let server: http.Server;
  let baseUrl = "";
  let prevDataDir: string | undefined;
  let prevNodeEnv: string | undefined;

  let cookieA = "";
  let csrfA = "";
  let cookieB = "";
  let csrfB = "";

  before(async () => {
    prevDataDir = process.env.SAVIO_DATA_DIR;
    prevNodeEnv = process.env.NODE_ENV;
    process.env.SAVIO_DATA_DIR = tmpDir;
    process.env.NODE_ENV = "test";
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

    const setupA = await fetch(`${baseUrl}/api/auth/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "usera@saviocdi.com.br",
        name: "Investidor A",
        password: "PasswordForte#A1",
      }),
    });
    cookieA = updateCookie(setupA, "");
    csrfA = ((await setupA.json()) as { csrfToken: string }).csrfToken;

    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "userb@saviocdi.com.br",
        name: "Investidor B",
        password: "PasswordForte#B1",
      }),
    });
    cookieB = updateCookie(regB, "");
    csrfB = ((await regB.json()) as { csrfToken: string }).csrfToken;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDbForTesting();
    if (prevDataDir === undefined) {
      delete process.env.SAVIO_DATA_DIR;
    } else {
      process.env.SAVIO_DATA_DIR = prevDataDir;
    }
    if (prevNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = prevNodeEnv;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("impede que o Usuário B leia, edite ou exclua ativos e alertas do Usuário A", async () => {
    const createA = await fetch(`${baseUrl}/api/portfolio/assets`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA, "X-CSRF-Token": csrfA },
      body: JSON.stringify({
        name: "LCI Privada Investidor A",
        category: "LCI / LCA",
        institution: "Banco Privado",
        invested_amount: 25000,
        application_date: "2025-03-01",
        contracted_rate: "95% CDI",
        rate_value: 95,
        indexer: "CDI",
      }),
    });
    assert.equal(createA.status, 201);
    const assetAId = ((await createA.json()) as { asset: { id: number } }).asset.id;

    const alertA = await fetch(`${baseUrl}/api/market-hub/alerts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA, "X-CSRF-Token": csrfA },
      body: JSON.stringify({
        name: "Alerta privado A",
        rule_type: "IPCA_LIMITE",
        threshold_value: 4.5,
      }),
    });
    assert.equal(alertA.status, 201);
    const alertAId = ((await alertA.json()) as { rule: { id: number } }).rule.id;

    // Usuário B não vê o ativo do Usuário A
    const listB = await fetch(`${baseUrl}/api/portfolio/assets`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(listB.status, 200);
    const listBJson = (await listB.json()) as { assets: Array<{ id: number }> };
    assert.equal(listBJson.assets.length, 0);

    // Usuário B não consegue alterar nem excluir o ativo de A
    const editB = await fetch(`${baseUrl}/api/portfolio/assets/${assetAId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Cookie: cookieB, "X-CSRF-Token": csrfB },
      body: JSON.stringify({ name: "Sequestrado" }),
    });
    assert.equal(editB.status, 404);

    const delB = await fetch(`${baseUrl}/api/portfolio/assets/${assetAId}`, {
      method: "DELETE",
      headers: { Cookie: cookieB, "X-CSRF-Token": csrfB },
    });
    assert.equal(delB.status, 404);

    // Usuário B não consegue excluir alerta do Usuário A
    const delAlertB = await fetch(`${baseUrl}/api/market-hub/alerts/${alertAId}`, {
      method: "DELETE",
      headers: { Cookie: cookieB, "X-CSRF-Token": csrfB },
    });
    assert.equal(delAlertB.status, 404);
  });

  it("gera séries históricas determinísticas reais no /api/portfolio/summary a partir dos ativos e movimentações", async () => {
    const summaryRes = await fetch(`${baseUrl}/api/portfolio/summary`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(summaryRes.status, 200);
    const summary = (await summaryRes.json()) as {
      totalInvested: number;
      monthlyHistory: Array<{ month: string; investedCapital: number; estimatedGross: number }>;
      annualHistory: Array<{ year: string; portfolioReturnPct: number }>;
      transactionsHistory: Array<{ type: string; amount: number; cumulativeInvested: number }>;
      grossVsNetByAsset: Array<{ name: string; estimatedGross: number; estimatedNet: number }>;
    };

    assert.equal(summary.totalInvested, 25000);
    assert.ok(summary.monthlyHistory.length > 0);
    assert.ok(summary.annualHistory.length > 0);
    assert.equal(summary.transactionsHistory.length, 1);
    assert.equal(summary.transactionsHistory[0].type, "APORTE");
    assert.equal(summary.transactionsHistory[0].cumulativeInvested, 25000);
    assert.equal(summary.grossVsNetByAsset.length, 1);
    assert.equal(summary.grossVsNetByAsset[0].estimatedNet, summary.grossVsNetByAsset[0].estimatedGross);
  });
});
