# Auditoria Técnica Completa — `comparar_fundos_br` & `Radar de Investimentos`

## 1. Escopo Inspecionado

Arquivos analisados do pacote original enviado:
- `app.py` (190 linhas — protótipo inicial em Streamlit + Plotly)
- `pyproject.toml`
- `poetry.lock`
- `requirements.txt`
- `mypy.ini`
- `README.md`
- `README_DASHBOARD.md`
- `.gitignore`

Observação factual: os diretórios `src/comparar_fundos_br/` e `tests/` não estavam incluídos nos anexos recebidos, razão pela qual o diagnóstico contemplou integralmente os metadados de dependências, configuração e o código executável de `app.py`, sendo então construída a plataforma completa com integrações reais diretamente às APIs oficiais do Tesouro Transparente, Banco Central do Brasil (SGS) e CVM Dados Abertos.

---

## 2. Achados Classificados por Gravidade

### Críticos
1. **CRIT-01 — Duplicação de coleta e ausência de fallback oficial (`app.py`, linhas 42–55)**
   - `carregar_ofertas()` e `carregar_historico()` executavam separadamente `td.busca_tesouro_direto(tipo="taxa", agrupar=True)`, duplicando chamadas externas e consumo de memória, sem fallback para o CSV oficial do Tesouro Transparente (CKAN).
   - **Correção aplicada**: Implementado `src/server/services/tesouroService.ts` com leitura direta do CSV oficial do Tesouro Transparente, cache local em disco (`data/cache_tesouro_direto.csv`), índice em memória e fallback automático ao cache em falhas HTTP.

2. **CRIT-02 — Simulador incompleto e chamada inválida `td.Carteira(td.Titulo())` (`app.py`, linhas 121–155)**
   - O protótipo instanciava `td.Carteira(td.Titulo())` com objeto vazio e não implementava aportes recorrentes, frequência de aportes, IOF regressivo (dias 1–29), IR regressivo (22,5% a 15%), regras reais de custódia B3 (isenção Tesouro Selic até R$ 10 mil, RendA+/Educa+) nem cálculo de ganho real descontando inflação.
   - **Correção aplicada**: Motor completo em `src/server/finance/taxAndCustody.ts` com todas as alíquotas oficiais, custódia B3, ganho real via equação de Fisher e separação explícita entre projeção hipotética e backtest histórico real.

3. **CRIT-03 — Apenas 5 de 10 módulos implementados**
   - Faltavam Marcação a Mercado (cenários de choque de juros e duration), Comparador completo de Renda Fixa (CDB, LCI, LCA, Poupança, Fundos RF, CDI), Minha Carteira persistente em SQLite, Relatórios exportáveis e Configurações/Diagnóstico.
   - **Correção aplicada**: Implementados todos os 10 módulos no menu lateral da aplicação.

4. **CRIT-04 — Código-fonte `src/comparar_fundos_br/` e `tests/` ausentes no pacote recebido**
   - Impossibilidade de executar os testes legados ou importar módulos internos inexistentes no conjunto anexado.
   - **Correção aplicada**: Implementado equivalente funcional completo para consulta cadastral CVM (`cad_fi.csv`), extração de informes diários (`inf_diario_fi_YYYYMM.zip`), métricas quantitativas (retorno anualizado, volatilidade, índice de Sharpe vs CDI, max drawdown) e suíte de testes automatizados em `tests/finance.test.ts`.

### Altos
5. **ALT-01 — `st.stop()` global derrubava a aplicação inteira (`app.py`, linha 61)**
   - Qualquer falha ao carregar Tesouro Direto impedia a renderização do menu lateral e de todos os demais módulos.
   - **Correção aplicada**: Isolamento de erros por serviço; falhas de rede exibem aviso localizado e mantêm Carteira, Simulador e demais módulos operacionais.

6. **ALT-02 — Conflito potencial `pandas ^3.0.5` vs `tesouro-direto-br` e `pyettj` (`pyproject.toml` / `poetry.lock`)**
   - O projeto fixa `pandas ^3.0.5` (`3.0.6` no lock) e suprime `FutureWarning`, enquanto dependências financeiras declaram `pandas >=2.2.3`.
   - **Correção aplicada**: Documentado; a nova plataforma consulta diretamente os dados oficiais via HTTP/CSV/JSON sem depender de bibliotecas sujeitas a quebra de scraping ou API do pandas 3.

7. **ALT-03 — Análise de fundos CVM síncrona, truncada em `.head(500)` e sem métricas de risco (`app.py`, linhas 160–189)**
   - Não havia cache local dos arquivos ZIP da CVM nem cálculos de volatilidade, Sharpe, drawdown ou comparação com CDI.
   - **Correção aplicada**: Implementado `cvmService.ts` com cache dos ZIPs mensais em `data/cvm_zips/`, análise completa e gráficos interativos Base 100 e Risco × Retorno.

### Médios
8. **MED-01 — Forte acoplamento entre UI, rede e cálculo em arquivo único (`app.py`)**
   - **Correção aplicada**: Arquitetura em camadas (`finance/`, `services/`, `db.ts`, `routes.ts`, `views/`).
9. **MED-02 — Marcadores Windows em `requirements.txt` e datas desatualizadas em `README.md`**
   - **Correção aplicada**: Documentação revisada em `README.md` e `README_DASHBOARD.md`.

### Baixos
10. **BAI-01 — Ausência de script `iniciar_radar.bat` e legenda de fonte/data nos gráficos**
    - **Correção aplicada**: Adicionado `iniciar_radar.bat` e componente `PlotlyChart` com exportação CSV e rodapé padronizado de fonte oficial e data de atualização.
