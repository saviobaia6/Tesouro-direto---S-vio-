# AUDITORIA TÉCNICA, FINANCEIRA, DE SEGURANÇA E ACESSIBILIDADE — SAVIO CDI

**Plataforma:** SAVIO CDI / SAVIO INVESTIMENTOS  
**Escopo:** Auditoria integral de código, motor tributário e financeiro, segurança de sessões e banco de dados, acessibilidade WCAG 2.2 AA, responsividade mobile e Módulo 11 (Central de Inteligência, Gráficos e Publicações Financeiras).

---

## 1. Resumo Executivo da Auditoria

A auditoria identificou e corrigiu vulnerabilidades estruturais e lacunas funcionais no sistema original:

1. **Autenticação, Sessões e Isolamento de Dados (Crítico):** A carteira (`portfolio_assets`, `portfolio_transactions`, `investment_lots`), configurações e diagnósticos operavam sem autenticação nem isolamento por usuário. Foi implementado sistema completo com hash Argon2id, bloqueio progressivo contra força bruta, sessões `HttpOnly` persistidas em SQLite, atributos `Secure; SameSite=None; Partitioned` para execução segura em iframes HTTPS, proteção CSRF (`X-CSRF-Token` + verificação de `Origin`) e controle de acesso baseado em papel (`admin` / `user`).
2. **Motor Tributário por Lote e FIFO (Alta Precisão):** Substituição de aproximações em ponto flutuante binário por `Decimal.js` (20 dígitos significativos, `ROUND_HALF_UP`). Cálculo individual de IOF (Decreto nº 6.306/2007), IR regressivo (Lei nº 11.033/2004) e custódia B3 por lote (`investment_lots`), com baixa de resgates pelo método FIFO/PEPS (`redeemLotsFifo`).
3. **Integridade de Backup e Trilha Imutável de Auditoria:** Restauração destrutiva agora exige `confirmReplace: true`, valida `checksumSha256`, grava snapshot automático pré-restauração (`AUTO_PRE_RESTORE`) em `backup_history` e registra eventos em `audit_logs` protegida por triggers SQLite contra `UPDATE` e `DELETE`.
4. **Conformidade WCAG 2.2 AA & Mobile:** Eliminação de diálogos bloqueantes (`window.alert`, `window.confirm`, `window.open`), tipografia mínima legível (`>= 12px`), contraste AA em todos os cartões e gráficos (`#0A111F`, `#111C31`, `#F1F5F9`, `#CBD5E1`, `#94A3B8`, `#D6A84B`), alvos táteis `>= 44px`, `tabular-nums` em séries numéricas e indicadores textuais/iconográficos complementando variações de cor.
5. **Central de Inteligência Financeira (Módulo 11):** Implementação de 12 gráficos interativos em Plotly.js com seleção de horizonte e comparação de múltiplos ativos, agregador RSS/Atom oficial com sanitização HTML/URL e respeito integral a direitos autorais (título, fonte, data, resumo original limitado a 240 caracteres e link para a fonte), acervo de publicações/revistas/relatórios, indicadores com carimbo de defasagem (`DADO INTRADIÁRIO`, `DADO DIÁRIO`, `DADO COM DEFASAGEM`), comparador líquido de mercado, alertas inteligentes configuráveis e camada analítica servidor-side com `@google/genai` (`gemini-4-hydrogen`), falhando fechada com HTTP `503` quando `GEMINI_API_KEY` não está configurada.

---

## 2. Achados e Remediações por Área

### 2.1 Segurança e Proteção de Dados
| Achado | Severidade | Remediação Aplicada |
|---|---|---|
| Endpoints privados de carteira e configurações expostos sem sessão | Crítica | Middleware `requireAuth` e `requireAdmin` + escopo obrigatório `WHERE user_id = ?` |
| Ausência de proteção CSRF em mutações (`POST`, `PUT`, `PATCH`, `DELETE`) | Alta | Token CSRF aleatório vinculado à sessão (`verifyCsrf` com `crypto.timingSafeEqual`) e validação estrita de `Origin` |
| Cookies em iframe HTTPS perdidos por ausência de `SameSite=None; Secure; Partitioned` atrás de proxy reverso | Alta | Detecção unificada `isHttpsRequest` considerando `x-forwarded-proto`, `origin`, `referer`, domínio `.run.app` e ambiente Cloud Run |
| Credenciais e segredos de sessão | Alta | Hash Argon2id (`memoryCost: 65536, timeCost: 3`), bloqueio após 5 falhas, segredo efêmero em memória quando `SESSION_SECRET` não definido e chave `GEMINI_API_KEY` restrita ao servidor |
| Restauração de backup sem validação de integridade ou backup preventivo | Alta | Verificação SHA-256 opcional/obrigatória quando informada, `confirmReplace: true`, snapshot transacional `AUTO_PRE_RESTORE` |
| Trilha de auditoria mutável | Média | Triggers `BEFORE UPDATE` e `BEFORE DELETE` no SQLite abortando alterações em `audit_logs` |
| Risco de XSS/URL insegura em feeds RSS externos | Média | Sanitização estrita de tags HTML/scripts (`stripHtmlAndDecode`) e whitelist `http:`/`https:` (`sanitizeHttpUrl`) |

### 2.2 Motor Financeiro e Dados Oficiais
- **Lotes Individuais (`investment_lots`):** Cada aporte gera um lote rastreável com data própria de aplicação, permitindo cálculo exato de IOF e IR regressivo no momento de resgate ou marcação.
- **Baixa FIFO/PEPS:** Resgates parciais consomem proporcionalmente os lotes mais antigos primeiro (`redeemLotsFifo`), preservando o prazo tributário dos aportes mais recentes.
- **Séries Determinísticas Reais:** O endpoint `/api/portfolio/summary` constrói `monthlyHistory`, `annualHistory`, `transactionsHistory` e `grossVsNetByAsset` exclusivamente sobre os registros reais do banco e taxas oficiais do Banco Central / Tesouro Transparente, sem valores simulados apresentados como reais.
- **Separação de Fatos e IA (`savioAiService.ts`):** Todas as chamadas Gemini executam apenas no servidor usando `GEMINI_API_KEY` via `process.env`, separando fatos publicados, interpretações e cenários hipotéticos sem substituir o motor matemático determinístico.

### 2.3 Acessibilidade, Identidade Visual e Experiência Mobile
- Paleta institucional **SAVIO CDI** (`#0A111F`, `#111C31`, `#D6A84B`, `#F0D48A`) com identidade visual SVG dedicada (`BrandLogo`).
- Substituição de todos os diálogos nativos por confirmações e alertas inline acessíveis (`role="alert"`, `role="status"`).
- Skip link (`#main-content`), suporte a `prefers-reduced-motion`, cabeçalhos e botões com área mínima de toque `44px` e alinhamento numérico `tabular-nums`.
