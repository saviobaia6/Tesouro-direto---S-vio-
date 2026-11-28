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
    for (const cacheName of ["cache_bcb_macro.json", "cache_tesouro_direto.csv"]) {
      const srcCache = path.join(process.cwd(), "data", cacheName);
      if (fs.existsSync(srcCache)) {
        fs.copyFileSync(srcCache, path.join(tmpDir, cacheName));
      }
    }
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
    server.closeAllConnections?.();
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

  it("limpa carteira com snapshot automático e restaura snapshot respeitando isolamento de usuário", async () => {
    const createExtra = await fetch(`${baseUrl}/api/portfolio/assets`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA, "X-CSRF-Token": csrfA },
      body: JSON.stringify({
        name: "CDB Liquidez Diária A",
        category: "CDB / RDB",
        institution: "Banco Digital",
        invested_amount: 10000,
        application_date: "2025-04-01",
        contracted_rate: "102% CDI",
        rate_value: 102,
        indexer: "CDI",
      }),
    });
    assert.equal(createExtra.status, 201);

    // Recusa limpeza sem confirmação explícita
    const missingConfirm = await fetch(`${baseUrl}/api/portfolio/clear`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA, "X-CSRF-Token": csrfA },
      body: JSON.stringify({ confirmClear: false, scope: "all" }),
    });
    assert.equal(missingConfirm.status, 400);

    // Limpa apenas a categoria CDB / RDB do Usuário A
    const clearCat = await fetch(`${baseUrl}/api/portfolio/clear`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA, "X-CSRF-Token": csrfA },
      body: JSON.stringify({ confirmClear: true, scope: "category", category: "CDB / RDB" }),
    });
    assert.equal(clearCat.status, 200);
    const clearCatJson = (await clearCat.json()) as { ok: boolean; removedCount: number };
    assert.equal(clearCatJson.ok, true);
    assert.equal(clearCatJson.removedCount, 1);

    // Usuário A agora possui apenas 1 ativo (LCI Privada)
    const afterCatRes = await fetch(`${baseUrl}/api/portfolio/summary`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(afterCatRes.status, 200);
    const afterCatJson = (await afterCatRes.json()) as {
      assets: Array<{ id: number }>;
      updatedAt?: string;
    };
    assert.equal(afterCatJson.assets.length, 1);
    assert.ok(afterCatJson.updatedAt);

    // Limpa toda a carteira do Usuário A
    const clearAll = await fetch(`${baseUrl}/api/portfolio/clear`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA, "X-CSRF-Token": csrfA },
      body: JSON.stringify({ confirmClear: true, scope: "all" }),
    });
    assert.equal(clearAll.status, 200);
    const clearAllJson = (await clearAll.json()) as { removedCount: number };
    assert.equal(clearAllJson.removedCount, 1);

    // Busca snapshot AUTO_PRE_CLEAR nos logs de auditoria do Usuário A
    const auditRes = await fetch(`${baseUrl}/api/portfolio/audit-logs`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(auditRes.status, 200);
    const auditJson = (await auditRes.json()) as {
      backups: Array<{ id: number; action_type: string; assets_count: number }>;
    };
    const firstSnapshot = auditJson.backups.find(
      (b) => b.action_type === "AUTO_PRE_CLEAR" && b.assets_count === 2
    );
    assert.ok(firstSnapshot);

    // Usuário B não consegue restaurar snapshot do Usuário A
    const hijackSnap = await fetch(`${baseUrl}/api/portfolio/snapshots/${firstSnapshot.id}/restore`, {
      method: "POST",
      headers: { Cookie: cookieB, "X-CSRF-Token": csrfB },
    });
    assert.equal(hijackSnap.status, 404);

    // Usuário A restaura o snapshot e recupera os 2 ativos
    const restoreSnap = await fetch(`${baseUrl}/api/portfolio/snapshots/${firstSnapshot.id}/restore`, {
      method: "POST",
      headers: { Cookie: cookieA, "X-CSRF-Token": csrfA },
    });
    assert.equal(restoreSnap.status, 200);
    const restoreJson = (await restoreSnap.json()) as { ok: boolean; restoredCount: number };
    assert.equal(restoreJson.ok, true);
    assert.equal(restoreJson.restoredCount, 2);
  });
});
