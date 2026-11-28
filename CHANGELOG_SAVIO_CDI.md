# CHANGELOG — SAVIO CDI / SAVIO INVESTIMENTOS

## Versão Atual — Auditoria Completa, Endurecimento, Identidade SAVIO CDI e Módulo 11

### 1. Identidade Visual e Conformidade UI/WCAG 2.2 AA
- Adicionada marca institucional **SAVIO CDI** / **SAVIO INVESTIMENTOS** com logotipos SVG dedicados (`src/assets/savio-cdi-logo.svg`, `public/savio-cdi-icon.svg`) e componente `src/components/BrandLogo.tsx`.
- Atualizados `index.html`, `src/index.css` e todas as views (`DashboardView`, `MinhaCarteiraView`, `SimuladorView`, `TesouroDiretoView`, `ComparadorTitulosView`, `ComparacaoRentabilidadeView`, `HistoricoMercadoView`, `FundosInvestimentoView`, `RelatoriosView`, `ConfiguracoesView`, `CentralMercadoView`) para contraste AA, fontes `>= 12px`, `tabular-nums`, alvos táteis `>= 44px`, zero `window.alert`/`confirm`/`open` e skip link `#main-content`.
- Corrigido o comportamento do `ResizeObserver` em `src/components/PlotlyChart.tsx` para containers ocultos/desmontados e adicionado suporte à propriedade `emptyMessage`.

### 2. Segurança, Autenticação e Banco de Dados (`src/server/`)
- **Migrações versionadas em `src/server/db.ts`:**
  - `v1`: criação de `users`, `sessions`, `audit_logs` (com triggers de imutabilidade `BEFORE UPDATE` / `BEFORE DELETE`), `investment_lots`, `backup_history` e coluna `user_id` em tabelas da carteira.
  - `v2`: backfill de lotes iniciais para ativos legados.
  - `v3`: criação de `alert_rules` e `market_feed_cache` para o Módulo 11.
- **Autenticação e Autorização (`authService.ts`, `middleware/auth.ts`, `AuthContext.tsx`, `AuthGate.tsx`):**
  - Hash Argon2id, bloqueio temporário por tentativas inválidas, setup inicial de administrador, registro de contas isoladas e fluxo seguro de recuperação por token com expiração de 15 minutos.
  - Proteção CSRF (`X-CSRF-Token` + validação de `Origin`) e cookies de sessão `HttpOnly` com `Secure; SameSite=None; Partitioned` detectados automaticamente em ambientes HTTPS/Cloud Run e iframes.
  - Feedback explícito na interface (`sessionError`) caso o navegador bloqueie cookies de sessão.

### 3. Motor Tributário e Financeiro (`src/server/finance/taxAndCustody.ts`)
- Precisão decimal arbitrária via `Decimal.js` (`ROUND_HALF_UP`).
- Apuração individual por lote (`calculateLotTax`, `calculatePortfolioTax`) e baixa de resgates pelo método FIFO/PEPS (`redeemLotsFifo`).
- Detalhamento `lotsBreakdown` no simulador de investimentos (`SimuladorView.tsx`).

### 4. Módulo 11 — Central de Inteligência, Gráficos e Publicações Financeiras
- **Novos serviços de servidor:** `marketNewsService.ts` (feeds RSS/Atom com sanitização e 11 tópicos), `marketIndicatorsService.ts` (indicadores BCB/Tesouro + calendário econômico com selos de defasagem), `publicationsService.ts` (publicações, revistas digitais, relatórios e análises), `alertsService.ts` (regras determinísticas configuráveis) e `savioAiService.ts` (leitor inteligente, boletim diário e `CHAT SAVIO` via `@google/genai` usando `gemini-4-hydrogen`).
- **Novos endpoints em `src/server/routes.ts`:** `/api/market-hub/news`, `/indicators`, `/publications`, `/compare`, `/alerts`, `/ai/news-analysis`, `/ai/daily-bulletin`, `/ai/chat` e séries históricas reais em `/api/portfolio/summary`.
- **Nova interface (`src/views/CentralMercadoView.tsx`):** 8 submenus completos integrados ao menu lateral (`Sidebar.tsx` e `App.tsx`).

### 5. Testes Automatizados
- Adicionadas 6 novas suítes de testes em `tests/`: `investment-lots.test.ts`, `security.test.ts`, `api.test.ts`, `portfolio.test.ts`, `market-hub.test.ts` e `accessibility.test.ts`, complementando `tests/finance.test.ts`.
