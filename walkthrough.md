# Walkthrough Técnico — SAVIO CDI / SAVIO INVESTIMENTOS

Este documento resume as alterações arquiteturais, controles de segurança implementados e resultados reais de verificação executados após a auditoria integral da plataforma.

---

# Security Summary

## 1. Autenticação, Isolamento e Gestão de Sessão
- **Armazenamento seguro de credenciais (`src/server/services/authService.ts`):** Senhas são validadas com requisitos mínimos de complexidade e persistidas exclusivamente como hashes Argon2id (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`). Após 5 falhas consecutivas por e-mail/IP, a conta recebe bloqueio temporário retornando HTTP `429`.
- **Recuperação de senha:** Tokens de redefinição têm entropia criptográfica de 32 bytes, são armazenados apenas como digest SHA-256 em banco e expiram em 15 minutos, invalidando sessões anteriores após uso.
- **Cookies e operação em iframes HTTPS (`src/server/app.ts`, `src/server/middleware/auth.ts`):**
  - Detecção unificada de protocolo HTTPS (`isHttpsRequest`) avaliando `x-forwarded-proto`, `req.secure`, cabeçalhos `origin`/`referer` HTTPS, domínio `.run.app` e variáveis de runtime (`K_SERVICE`, `APP_URL`), aplicando automaticamente `HttpOnly`, `Secure`, `SameSite=None` e `Partitioned` no cookie `savio_cdi.sid`.
  - Para navegadores e modos privados que bloqueiam cookies de terceiros em iframes, as rotas de autenticação emitem um token de sessão assinado com HMAC-SHA256 (`Authorization: Bearer <sid>.<assinatura>`) mantido exclusivamente em memória de execução no cliente (`React` ref, sem `localStorage`/`sessionStorage`) e validado contra a tabela ativa `sessions` no SQLite.
- **Proteção CSRF e controle de origem (`verifyCsrf`):** Todas as mutações autenticadas (`POST`, `PUT`, `PATCH`, `DELETE`) exigem `X-CSRF-Token` comparado em tempo constante (`crypto.timingSafeEqual`) com o token da sessão ativa e validação estrita de `Origin` em `ALLOWED_ORIGINS` ou subdomínios HTTPS autorizados.
- **Autorização e isolamento por usuário (`requireAuth`, `requireAdmin`):** Endpoints privados retornam HTTP `401` quando não autenticados (fail-closed) e restringem consultas, edições, lotes FIFO e alertas ao `user_id` autenticado. Operações administrativas e diagnósticos exigem papel `admin`.

## 2. Integridade de Dados, Backups e Auditoria
- **Trilha imutável de auditoria (`audit_logs`):** Triggers SQLite `BEFORE UPDATE` e `BEFORE DELETE` impedem qualquer adulteração ou remoção histórica dos eventos de segurança e carteira.
- **Backup e restauração verificados (`src/server/routes.ts`):** Exportações incluem `checksumSha256` calculado sobre o payload canônico. A restauração destrutiva exige `confirmReplace: true`, rejeita checksums corrompidos com HTTP `400` e grava um snapshot automático preventivo (`AUTO_PRE_RESTORE`) antes de substituir os ativos do usuário.
- **Prevenção contra XSS e URLs maliciosas (`src/server/services/marketNewsService.ts`):** Feeds RSS/Atom passam por remoção de tags HTML/scripts (`stripHtmlAndDecode`), limitação de resumo a 240 caracteres com crédito e link à fonte original, e filtro `sanitizeHttpUrl` que aceita apenas esquemas `http:` e `https:`.
- **Gestão segura da chave de IA (`src/server/services/savioAiService.ts`):** `GEMINI_API_KEY` é lida somente no servidor via `process.env`. Quando ausente, todos os endpoints `/api/market-hub/ai/*` falham de modo fechado com HTTP `503` antes de consultar fontes externas.

---

## PoC Verification

Todos os comandos abaixo foram executados diretamente na raiz do workspace após as últimas alterações de código:

### 1. Suíte Completa de Testes Automatizados (`npm test`)
Comando executado:
```bash
npm test
```
Resultado observado:
- **Suítes executadas:** 9 (`tests/accessibility.test.ts`, `tests/api.test.ts`, `tests/finance.test.ts`, `tests/investment-lots.test.ts`, `tests/market-hub.test.ts`, `tests/portfolio.test.ts`, `tests/security.test.ts`)
- **Total de testes:** 30
- **Aprovados:** 30 (`fail: 0`, `cancelled: 0`, `skipped: 0`)
- **Tempo total:** ~10,75s (`duration_ms 10753.534497`), encerrando com código `0`.
- Cenários cobertos e validados:
  - Fail-closed HTTP `401` em rotas privadas e emissão de cookie `Secure; SameSite=None; Partitioned` em requisições HTTPS de iframe;
  - Login com hash Argon2id, bloqueio por força bruta (`429`), validação de Bearer HMAC-SHA256 e rejeição de token adulterado (`401`);
  - Bloqueio CSRF (`403`) sem `X-CSRF-Token`, isolamento entre Usuário A e Usuário B (`404` ao tentar ler/editar/excluir ativos ou alertas de outro usuário);
  - Precisão decimal `Decimal.js` (`ROUND_HALF_UP`), apuração de IOF/IR/custódia B3 por lote e baixa FIFO (`redeemLotsFifo`);
  - Exportação de backup com SHA-256, rejeição de restore sem confirmação/checksum válido (`400`) e geração automática de `AUTO_PRE_RESTORE`;
  - Imutabilidade de `audit_logs` via triggers SQLite;
  - Sanitização RSS/Atom, classificação nos 11 tópicos, alertas determinísticos e recusa fechada (`503`) da IA quando `GEMINI_API_KEY` não está definida;
  - Verificações estáticas WCAG 2.2 AA (`lang="pt-BR"`, skip link `#main-content`, ausência de `window.alert`/`confirm`/`open`, fontes `>= 12px`, contraste AA e tokens SAVIO CDI).

### 2. Verificação de Tipos TypeScript (`npm run lint`)
Comando executado:
```bash
npm run lint
```
Resultado observado:
- `tsc --noEmit` concluído com **0 erros** e código de saída `0`.

### 3. Build de Produção (`npm run build`)
Comando executado:
```bash
npm run build
```
Resultado observado:
- `vite build` transformou `1679` módulos em `3.85s` com saída limpa em `dist/index.html` (`1.64 kB`), `dist/assets/index-ROUjMfng.css` (`30.40 kB`) e `dist/assets/index-CN9LFf_a.js` (`5,418.55 kB`), código de saída `0`.

### 4. Auditoria de Dependências (`bun audit`)
Comando executado:
```bash
bun audit
```
Resultado observado:
- `No vulnerabilities found (checked 291 packages) [72.00ms]`, código de saída `0`.
