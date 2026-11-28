# Radar de Investimentos

Plataforma profissional de análise de **Renda Fixa**, **Tesouro Direto**, **Fundos de Investimento (CVM)** e **Gestão de Carteira**, construída com foco em precisão quantitativa, dados oficiais brasileiros e transparência metodológica.

## Fontes Oficiais Integradas

1. **Tesouro Transparente (Secretaria do Tesouro Nacional — CKAN)**
   - Série oficial diária de preços e taxas (`precotaxatesourodireto.csv`): Tesouro Selic, Prefixado, Prefixado com Juros Semestrais, IPCA+, IPCA+ com Juros Semestrais, RendA+, Educa+ e IGP-M+.
   - Cache local em `data/cache_tesouro_direto.csv` com fallback automático em indisponibilidade temporária.
2. **Banco Central do Brasil (API SGS)**
   - Séries `432` (Selic Meta), `12` (CDI diário), `11` (Selic diária), `433` (IPCA mensal) e `1` (PTAX venda).
3. **CVM Dados Abertos**
   - Cadastro de fundos (`cad_fi.csv`) e informes diários (`inf_diario_fi_YYYYMM.zip`) com cache em `data/cvm_zips/`.

## Módulos da Plataforma

1. **Dashboard**: Indicadores BCB, taxas do dia e gráficos comparativos de indexadores e vencimentos.
2. **Tesouro Direto**: Consulta completa de títulos vigentes, séries históricas de taxas/PU e **Marcação a Mercado (MtM)** com choques de juros (-300 a +300 bps) e duration.
3. **Comparador de títulos**: Análise comparada multi-ativos de taxas, preços e retorno acumulado.
4. **Histórico de mercado**: Séries históricas oficiais de Selic, CDI, IPCA e Dólar PTAX.
5. **Simulador de investimentos**: Presets (R$ 1 mil a R$ 50 mil) e valores livres, aportes recorrentes, IOF regressivo (Decreto 6.306/2007), IR regressivo (Lei 11.033/2004), custódia B3 (incluindo isenção Selic até R$ 10 mil e regras RendA+/Educa+), ganho real descontando IPCA e **Backtest Histórico Real**.
6. **Comparação de rentabilidade**: Tesouro Direto, CDB, LCI, LCA, Poupança (Lei 12.703/2012), Fundos RF e CDI com distinção explícita entre taxas de mercado e taxas informadas pelo usuário.
7. **Fundos de investimento**: Pesquisa por CNPJ/nome/classe CVM, retorno anualizado, volatilidade, Índice de Sharpe (vs CDI), Max Drawdown e dispersão Risco × Retorno.
8. **Minha carteira**: Persistência em SQLite (`data/radar_investimentos.db`), aportes/resgates, distribuição por classe, evolução vs CDI e backup/restauração JSON/CSV.
9. **Relatórios**: Exportação de dados e relatório completo da **Auditoria Técnica** (`AUDITORIA_TECNICA.md`).
10. **Configurações**: Premissas offline padrão, diagnóstico das fontes oficiais e atualização manual de cache.

## Execução Local

```bash
npm install
npm run dev
```

Acesse `http://localhost:3000`. No Windows, também é possível executar `iniciar_radar.bat`.

## Testes Automatizados

```bash
npm test
```
