# Radar de Investimentos — Guia do Dashboard

## Arquitetura da Aplicação

- **Backend (`server.ts` + `src/server/`)**: Servidor Express servindo API REST validada em `/api/*`, motor financeiro/tributário em `src/server/finance/taxAndCustody.ts`, persistência SQLite em `src/server/db.ts` e coletores oficiais (`tesouroService.ts`, `bcbService.ts`, `cvmService.ts`).
- **Frontend (`src/views/` + `src/components/`)**: Interface escura em azul-marinho com gráficos interativos **Plotly** (`PlotlyChart.tsx`), zoom, tooltips detalhados, legenda com fonte oficial/data de atualização e exportação CSV em cada gráfico.

## Regras Financeiras Implementadas

- **IOF Regressivo**: Tabela oficial de 1 a 29 dias corridos (96% a 3%), com isenção a partir do 30º dia.
- **IR Regressivo**: 22,5% (até 180 dias), 20% (181–360 dias), 17,5% (361–720 dias) e 15% (acima de 720 dias). Isenção preservada para LCI, LCA e Poupança.
- **Custódia B3**:
  - Tesouro Selic: isento até R$ 10.000,00; 0,20% a.a. sobre o excedente.
  - Tesouro RendA+ / Educa+: isento no vencimento; alíquota escalonada no resgate antecipado.
  - Demais títulos públicos: 0,20% a.a.
- **Marcação a Mercado**: Cálculo usando PU Compra de entrada, PU Venda vigente, Macaulay/Modified Duration e grade de choques de juros (-300 bps a +300 bps).
