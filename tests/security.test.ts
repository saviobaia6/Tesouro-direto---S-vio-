import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import {
  authenticateUser,
  hashPassword,
  setupInitialAdmin,
  verifyPassword,
} from "../src/server/authService.ts";
import { getDb, writeAuditLog } from "../src/server/db.ts";
import { sanitizeHttpUrl } from "../src/server/services/marketNewsService.ts";

describe("Controles Criptográficos, Bloqueio, Imutabilidade e Sanitização", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "savio-sec-test-"));
  const dbPath = path.join(tmpDir, "sec_test.db");

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("gera hash Argon2id seguro e valida credenciais sem armazenar texto plano", async () => {
    const hash = await hashPassword("SenhaForte#2026");
    assert.ok(hash.startsWith("$argon2id$"));
    assert.equal(await verifyPassword(hash, "SenhaForte#2026"), true);
    assert.equal(await verifyPassword(hash, "SenhaIncorreta"), false);
  });

  it("aplica bloqueio temporário por força bruta após tentativas consecutivas inválidas", async () => {
    const db = getDb(dbPath);
    await setupInitialAdmin(db, {
      email: "admin@saviocdi.local",
      name: "Admin Teste",
      password: "PasswordForte#123",
    });

    for (let i = 0; i < 4; i++) {
      const attempt = await authenticateUser(db, {
        email: "admin@saviocdi.local",
        password: "errada",
      });
      assert.equal(attempt.ok, false);
      assert.equal(attempt.status, 401);
    }

    const fifth = await authenticateUser(db, {
      email: "admin@saviocdi.local",
      password: "errada",
    });
    assert.equal(fifth.ok, false);
    assert.equal(fifth.status, 429);

    const lockedRightPassword = await authenticateUser(db, {
      email: "admin@saviocdi.local",
      password: "PasswordForte#123",
    });
    assert.equal(lockedRightPassword.ok, false);
    assert.equal(lockedRightPassword.status, 429);
    db.close();
  });

  it("bloqueia UPDATE e DELETE na tabela imutável audit_logs por triggers SQLite", () => {
    const secTriggerDbPath = path.join(tmpDir, "audit_immutable.db");
    const db = getDb(secTriggerDbPath);
    writeAuditLog(db, {
      action: "TEST_IMMUTABLE_EVENT",
      entity: "system",
      newData: { ok: true },
    });

    assert.throws(() => {
      db.prepare("UPDATE audit_logs SET action = 'ALTERED'").run();
    }, /imutável/i);

    assert.throws(() => {
      db.prepare("DELETE FROM audit_logs").run();
    }, /imutável/i);

    db.close();
  });

  it("rejeita esquemas de URL perigosos e permite apenas HTTP/HTTPS", () => {
    assert.equal(sanitizeHttpUrl("javascript:alert(1)"), null);
    assert.equal(sanitizeHttpUrl("data:text/html,<script>alert(1)</script>"), null);
    assert.equal(sanitizeHttpUrl("file:///etc/passwd"), null);
    assert.equal(
      sanitizeHttpUrl("https://www.bcb.gov.br/noticias"),
      "https://www.bcb.gov.br/noticias"
    );
  });
});
