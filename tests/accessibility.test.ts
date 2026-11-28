import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

function collectTsxFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsxFiles(full));
    } else if (entry.name.endsWith(".tsx") || entry.name.endsWith(".ts")) {
      files.push(full);
    }
  }
  return files;
}

describe("Conformidade WCAG 2.2 AA, Identidade SAVIO CDI e Restrições de UI", () => {
  const root = process.cwd();
  const srcFiles = collectTsxFiles(path.join(root, "src"));
  const viewAndCompFiles = [
    ...collectTsxFiles(path.join(root, "src", "views")),
    ...collectTsxFiles(path.join(root, "src", "components")),
    path.join(root, "src", "App.tsx"),
  ];

  it("proíbe diálogos nativos bloqueantes (window.alert / window.confirm / window.open)", () => {
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf-8");
      assert.equal(
        /\bwindow\.(alert|confirm|open)\s*\(/.test(content),
        false,
        `Uso proibido de diálogo nativo/popup detectado em ${file}`
      );
    }
  });

  it("garante tamanho mínimo de fonte >= 12px e ausência de texto cinza com baixo contraste nas views", () => {
    for (const file of viewAndCompFiles) {
      const content = fs.readFileSync(file, "utf-8");
      assert.equal(
        /text-\[1[01]px\]/.test(content),
        false,
        `Fonte abaixo de 12px detectada em ${file}`
      );
      assert.equal(
        /text-slate-500\b|#64748B/i.test(content),
        false,
        `Cor com baixo contraste (slate-500/#64748B) detectada em ${file}`
      );
    }
  });

  it("preserva atributo lang='pt-BR', skip link de acessibilidade e tokens SAVIO CDI", () => {
    const html = fs.readFileSync(path.join(root, "index.html"), "utf-8");
    assert.ok(html.includes('lang="pt-BR"'));
    assert.ok(html.includes("SAVIO CDI"));

    const appTsx = fs.readFileSync(path.join(root, "src", "App.tsx"), "utf-8");
    assert.ok(appTsx.includes('href="#main-content"'));
    assert.ok(appTsx.includes('id="main-content"'));

    const css = fs.readFileSync(path.join(root, "src", "index.css"), "utf-8").toLowerCase();
    assert.ok(css.includes("#0a111f"));
    assert.ok(css.includes("#d6a84b"));
    assert.ok(css.includes("tabular-nums"));
    assert.ok(css.includes("prefers-reduced-motion"));
  });
});
