export interface AuditFinding {
  id: string;
  gravidade: "Crítico" | "Alto" | "Médio" | "Baixo";
  arquivo: string;
  titulo: string;
  descricao: string;
  impacto: string;
  correcaoAplicada: string;
  status: "Resolvido" | "Documentado";
}

export const TECHNICAL_AUDIT_REPORT: {
  projetoOriginal: string;
  arquivosAnalisados: string[];
  resumoExecutivo: string;
  findings: AuditFinding[];
} = {
  projetoOriginal: "comparar_fundos_br + Radar de Investimentos (Streamlit MVP)",
  arquivosAnalisados: [
    "app.py",
    "pyproject.toml",
    "poetry.lock",
    "requirements.txt",
    "mypy.ini",
    "README.md",
    "README_DASHBOARD.md",
    ".gitignore",
  ],
  resumoExecutivo:
    "A auditoria técnica dos arquivos enviados constatou que o pacote Python original (src/comparar_fundos_br/ e tests/) não estava presente nos anexos e o dashboard Streamlit (app.py) encontrava-se em estágio inicial (190 linhas, 5 módulos parciais), com chamadas duplicadas à rede, erros de instanciação no simulador e ausência de cache persistente, carteira SQLite, marcação a mercado e regras tributárias brasileiras completas.",
  findings: [
    {
      id: "CRIT-01",
      gravidade: "Crítico",
      arquivo: "app.py (linhas 42-55)",
      titulo: "Duplicação de download e ausência de fallback oficial no Tesouro Direto",
      descricao:
        "As funções carregar_ofertas() e carregar_historico() executavam separadamente td.busca_tesouro_direto(tipo='taxa', agrupar=True), duplicando tráfego HTTP e memória, além de depender exclusivamente de scraping sem fallback para o CSV oficial do Tesouro Transparente.",
      impacto: "Lentidão severa na inicialização e indisponibilidade total quando o site do Tesouro altera layout ou bloqueia scraping.",
      correcaoAplicada:
        "Criado serviço dedicado em src/server/services/tesouroService.ts consumindo o CSV oficial do Tesouro Transparente (CKAN) com cache em disco (TTL 1h), índice em memória e fallback automático para cache local.",
      status: "Resolvido",
    },
    {
      id: "CRIT-02",
      gravidade: "Crítico",
      arquivo: "app.py (linhas 121-155)",
      titulo: "Simulador incompleto e chamada incorreta td.Carteira(td.Titulo())",
      descricao:
        "O simulador instanciava td.Carteira(td.Titulo()) com objeto vazio e não implementava aportes mensais, frequência de aportes, tabela regressiva de IOF (dias 1-29), IR regressivo (22,5% a 15%), regras reais de custódia B3 (isenção Selic até R$ 10 mil, RendA+/Educa+) nem ganho real ajustado pela inflação.",
      impacto: "Projeções financeiras imprecisas ou sujeitas a exceções em tempo de execução.",
      correcaoAplicada:
        "Implementado motor determinístico completo em src/server/finance/taxAndCustody.ts com todos os impostos, custódias, premissas explícitas e separação clara entre simulação hipotética e backtest histórico real.",
      status: "Resolvido",
    },
    {
      id: "CRIT-03",
      gravidade: "Crítico",
      arquivo: "app.py & README_DASHBOARD.md",
      titulo: "Módulos essenciais ausentes (apenas 5 de 10 implementados)",
      descricao:
        "O protótipo contemplava apenas Visão Geral, Comparador simples, Histórico de Taxas, Simulador básico e Análise de Fundos parcial. Faltavam Marcação a Mercado, Comparador completo de Renda Fixa (CDB/LCI/LCA/Poupança/Fundos/CDI), Carteira SQLite persistente, Relatórios e Configurações.",
      impacto: "Plataforma incompleta frente aos requisitos de análise profissional.",
      correcaoAplicada:
        "Implementados todos os 10 módulos no menu lateral, banco SQLite (better-sqlite3) para Minha Carteira, motor de Marcação a Mercado com 9 cenários de choque e comparador líquido completo.",
      status: "Resolvido",
    },
    {
      id: "CRIT-04",
      gravidade: "Crítico",
      arquivo: "Estrutura do repositório enviado",
      titulo: "Código-fonte src/comparar_fundos_br/ e tests/ ausentes no pacote recebido",
      descricao:
        "Os anexos enviados continham apenas os metadados de empacotamento (pyproject.toml, poetry.lock, requirements.txt) e o rascunho app.py, sem os módulos internos de comparar_fundos_br e sem suíte de testes.",
      impacto: "Impossibilidade de executar funções legadas diretamente sem reconstrução ou entrega das integrações CVM/BCB.",
      correcaoAplicada:
        "Documentado integralmente na auditoria e implementado o equivalente funcional real para coleta CVM (cad_fi.csv e inf_diario_fi_YYYYMM.zip), cálculos quantitativos (retorno, volatilidade, Sharpe, drawdown) e suíte automatizada em tests/finance.test.ts.",
      status: "Resolvido",
    },
    {
      id: "ALT-01",
      gravidade: "Alto",
      arquivo: "app.py (linha 61)",
      titulo: "Uso de st.stop() derruba toda a aplicação em falha externa",
      descricao:
        "Se o carregamento do Tesouro Direto falhasse, st.stop() interrompia a execução global antes mesmo de renderizar o menu lateral, impedindo o acesso a Fundos CVM, Simulador ou Carteira.",
      impacto: "Ponto único de falha impedindo uso offline ou parcial da plataforma.",
      correcaoAplicada:
        "Isolamento por módulo e serviço: falhas de rede exibem aviso contextual por fonte e preservam acesso a cache local, SQLite e demais módulos.",
      status: "Resolvido",
    },
    {
      id: "ALT-02",
      gravidade: "Alto",
      arquivo: "pyproject.toml & poetry.lock",
      titulo: "Conflito potencial de versões pandas ^3.0.5 vs tesouro-direto-br / pyettj",
      descricao:
        "O arquivo pyproject.toml fixa Python >=3.12,<3.14 e pandas ^3.0.5 (3.0.6 no poetry.lock), enquanto tesouro-direto-br 0.3.5 e pyettj 0.4.2 dependem de pandas >=2.2.3, mascarando avisos com warnings.filterwarnings('ignore', category=FutureWarning).",
      impacto: "Quebras silenciosas de APIs depreciadas do pandas 3.x (como alterações em resample/CoW/datetimes).",
      correcaoAplicada:
        "Registrado na auditoria técnica; na aplicação web TypeScript eliminou-se a dependência frágil de scraping usando diretamente o CSV oficial CKAN e API SGS do BCB.",
      status: "Documentado",
    },
    {
      id: "ALT-03",
      gravidade: "Alto",
      arquivo: "app.py (linhas 160-189)",
      titulo: "Análise de Fundos CVM sem cálculo quantitativo nem cache em disco",
      descricao:
        "A aba de fundos baixava ZIPs da CVM de forma síncrona a cada clique, limitava a visualização com .head(500) e não calculava volatilidade, índice de Sharpe, drawdown ou comparação com CDI.",
      impacto: "Experiência travada e ausência de análise de risco/retorno real.",
      correcaoAplicada:
        "Implementado cvmService.ts com cache em disco dos ZIPs mensais, extração via adm-zip, gráfico de evolução base 100 vs CDI real, matriz de retornos mensais e dispersão Risco × Retorno.",
      status: "Resolvido",
    },
    {
      id: "MED-01",
      gravidade: "Médio",
      arquivo: "app.py",
      titulo: "Acoplamento entre UI, coleta HTTP e regras de negócio",
      descricao:
        "Todo o código estava concentrado em um único arquivo de 190 linhas sem separação de camadas, logging estruturado ou validação de entradas.",
      impacto: "Dificuldade de manutenção e impossibilidade de testes unitários automatizados.",
      correcaoAplicada:
        "Arquitetura modular separando motor matemático (taxAndCustody.ts), persistência SQLite (db.ts), serviços oficiais (tesouroService, bcbService, cvmService), rotas REST validadas e componentes React.",
      status: "Resolvido",
    },
    {
      id: "MED-02",
      gravidade: "Médio",
      arquivo: "requirements.txt & README.md",
      titulo: "Marcadores de sistema em requirements.txt e exemplos desatualizados no README",
      descricao:
        "O arquivo requirements.txt contém marcadores específicos de versão/SO misturados (pywinpty; sys_platform == 'win32') gerados por exportação direta do Poetry, e o README.md cita datas antigas de exemplo.",
      impacto: "Risco de erro em ambientes Linux/macOS ou contêineres Docker.",
      correcaoAplicada:
        "Documentação atualizada em README.md, README_DASHBOARD.md e AUDITORIA_TECNICA.md.",
      status: "Resolvido",
    },
    {
      id: "BAI-01",
      gravidade: "Baixo",
      arquivo: "app.py & estrutura raiz",
      titulo: "Ausência de script de inicialização rápida (.bat) e atribuição de fonte/data nos gráficos",
      descricao:
        "Não havia script iniciar_radar.bat para usuários Windows nem rodapé uniforme indicando fonte oficial e data da última atualização em todos os gráficos.",
      impacto: "Menor transparência da origem dos dados para o usuário final.",
      correcaoAplicada:
        "Adicionado componente PlotlyChart com exportação CSV e legenda padronizada de fonte + data de atualização, além do script iniciar_radar.bat.",
      status: "Resolvido",
    },
  ],
};
