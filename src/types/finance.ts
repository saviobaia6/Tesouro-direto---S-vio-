export interface TesouroTitleOffer {
  tipoTitulo: string;
  dataVencimento: string; // YYYY-MM-DD
  dataBase: string; // YYYY-MM-DD
  taxaCompraManha: number | null;
  taxaVendaManha: number | null;
  puCompraManha: number | null;
  puVendaManha: number | null;
  puBaseManha: number | null;
  indexador: string;
  prazoDiasCorridos: number;
  prazoDiasUteis: number;
  prazoAnos: number;
  taxaFormatada: string;
}

export interface TesouroHistoryPoint {
  dataBase: string;
  tipoTitulo: string;
  dataVencimento: string;
  taxaCompraManha: number | null;
  taxaVendaManha: number | null;
  puCompraManha: number | null;
  puVendaManha: number | null;
  puBaseManha: number | null;
}

export interface MacroIndicators {
  selicMeta: number | null;
  selicMetaDate: string | null;
  cdiAnualizado: number | null;
  cdiDate: string | null;
  ipca12m: number | null;
  ipcaDate: string | null;
  ptaxVenda: number | null;
  ptaxDate: string | null;
  cdiSeries: Array<{ date: string; dailyPct: number; annualPct: number; accumFactor: number }>;
  selicSeries: Array<{ date: string; dailyPct: number; annualPct: number }>;
  ipcaSeries: Array<{ date: string; monthlyPct: number; accum12mPct: number }>;
  ptaxSeries: Array<{ date: string; value: number }>;
  source: string;
  fetchedAt: string;
}

export interface SimulationInput {
  valorInicial: number;
  aporteMensal: number;
  frequenciaAporte: "mensal" | "trimestral" | "semestral" | "anual" | "unico";
  tipoTitulo: string;
  taxaContratadaPct: number; // % a.a. (for Selic: % of Selic or spread; for IPCA+: real rate; for Pref: nominal)
  dataAplicacao: string; // YYYY-MM-DD
  dataVencimento: string; // YYYY-MM-DD
  inflacaoAnualPct: number;
  selicAnualPct: number;
  taxaAdicionalAnualPct?: number;
  resgateAntecipado?: boolean;
}

export interface SimulationStep {
  mes: number;
  data: string;
  totalInvestido: number;
  saldoBruto: number;
  custodiaAcumulada: number;
  irEstimado: number;
  iofEstimado: number;
  saldoLiquido: number;
  ganhoRealLiquido: number;
}

export interface SimulationResult {
  input: SimulationInput;
  prazoDiasCorridos: number;
  prazoDiasUteis: number;
  totalInvestido: number;
  valorBrutoFinal: number;
  rentabilidadeBrutaReais: number;
  rentabilidadeBrutaPct: number;
  aliquotaIOF: number;
  valorIOF: number;
  aliquotaIR: number;
  valorIR: number;
  taxaCustodiaB3: number;
  taxasAdicionais: number;
  valorLiquidoFinal: number;
  rentabilidadeLiquidaReais: number;
  rentabilidadeLiquidaPct: number;
  ganhoRealReais: number;
  ganhoRealPct: number;
  regraCustodiaAplicada: string;
  regraTributariaAplicada: string;
  avisoMetodologico: string;
  serie: SimulationStep[];
  lotsBreakdown?: LotTaxBreakdown[];
  precisionNote?: string;
  cashflowNote?: string;
}

export interface ComparatorAssetInput {
  id: string;
  nome: string;
  categoria:
    | "tesouro_selic"
    | "tesouro_prefixado"
    | "tesouro_ipca"
    | "cdb"
    | "lci"
    | "lca"
    | "poupanca"
    | "fundo_rf"
    | "cdi";
  taxaInformada: number; // % a.a. or % of CDI depending on modoTaxa
  modoTaxa: "pct_cdi" | "prefixado_aa" | "ipca_mais" | "selic_mais" | "regra_oficial";
  taxaAdminAnualPct?: number;
  isentoIR?: boolean;
  origemTaxa: "mercado_oficial" | "usuario";
}

export interface ComparatorResultItem {
  id: string;
  nome: string;
  categoria: string;
  origemTaxa: "mercado_oficial" | "usuario";
  taxaEfetivaAnualPct: number;
  totalInvestido: number;
  resultadoBruto: number;
  impostoRenda: number;
  iof: number;
  custodiaETaxas: number;
  resultadoLiquido: number;
  ganhoFinanceiroLiquido: number;
  rentabilidadeLiquidaPct: number;
  ganhoRealPct: number;
  diferencaParaMelhorReais: number;
  diferencaParaCdiReais: number;
  evolucaoMensal: Array<{ mes: number; saldoLiquido: number }>;
}

export interface MtmScenarioRow {
  choqueBps: number;
  choquePct: number;
  novaTaxaMercadoPct: number;
  puEstimado: number;
  variacaoPuPct: number;
  valorBrutoResgate: number;
  irEstimado: number;
  iofEstimado: number;
  custodiaB3: number;
  valorLiquidoResgate: number;
  retornoLiquidoPct: number;
  cenario: "Taxa caindo" | "Taxa estável" | "Taxa subindo";
}

export interface MtmAnalysisResult {
  tipoTitulo: string;
  dataVencimento: string;
  dataAplicacao: string;
  puCompra: number;
  puAtualMercado: number;
  taxaContratadaPct: number;
  taxaMercadoAtualPct: number;
  quantidadeTitulos: number;
  valorAplicado: number;
  valorMercadoBruto: number;
  valorProjetadoVencimentoBruto: number;
  variacaoPuHistoricaPct: number;
  retornoAcumuladoMercadoPct: number;
  valorLiquidoResgateAntecipado: number;
  durationMacaulayAnos: number;
  durationModificadaAnos: number;
  cenarios: MtmScenarioRow[];
  serieHistorica: Array<{
    dataBase: string;
    taxaVenda: number | null;
    puVenda: number | null;
    valorPosicaoMercado: number | null;
    valorCurvaContratada: number;
  }>;
  premissas: string[];
}

export interface PortfolioAsset {
  id: number;
  name: string;
  category: string;
  institution: string;
  invested_amount: number;
  application_date: string;
  contracted_rate: string;
  rate_value: number;
  indexer: string;
  maturity_date: string | null;
  quantity: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface PortfolioTransaction {
  id: number;
  asset_id: number;
  type: "APORTE" | "RESGATE";
  amount: number;
  quantity_delta: number;
  tx_date: string;
  notes: string;
  created_at: string;
}

export interface CvmFundCadastro {
  cnpj: string;
  denominacaoSocial: string;
  classe: string;
  situacao: string;
  taxaAdm: number | null;
  patrimonioLiquido: number | null;
  gestor: string;
  administrador: string;
  dataRegistro: string;
}

export interface CvmFundAnalytics {
  cnpj: string;
  nome: string;
  classe: string;
  retornoPeriodoPct: number;
  retornoAnualizadoPct: number;
  volatilidadeAnualPct: number;
  sharpeCdi: number | null;
  maxDrawdownPct: number;
  patrimonioLiquido: number | null;
  cotistas: number | null;
  diasAnalisados: number;
}

export interface InvestmentLot {
  id: string;
  assetId: number;
  applicationDate: string; // YYYY-MM-DD
  principal: number;
  currentGrossValue: number;
  accumulatedProfit: number;
  redemptionDate?: string;
}

export interface LotTaxBreakdown {
  id: string;
  assetId: number;
  applicationDate: string;
  redemptionDate: string;
  calendarDays: number;
  principal: number;
  currentGrossValue: number;
  accumulatedProfit: number;
  iofRate: number;
  iofAmount: number;
  irRate: number;
  irAmount: number;
  custodyAmount: number;
  totalTaxAndCustody: number;
  netValue: number;
}

export interface PortfolioLotValuation {
  totalPrincipal: number;
  totalGrossValue: number;
  totalProfit: number;
  totalIof: number;
  totalIr: number;
  totalCustody: number;
  totalNetValue: number;
  lots: LotTaxBreakdown[];
}

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: "admin" | "user";
}

export interface AuditLogEntry {
  id: number;
  user_id: number | null;
  action: string;
  entity: string;
  entity_id: string | null;
  previous_data: string | null;
  new_data: string | null;
  ip_address: string | null;
  created_at: string;
  request_id: string | null;
}

export interface BackupHistoryEntry {
  id: number;
  user_id: number | null;
  action_type: string;
  assets_count: number;
  checksum_sha256: string;
  created_at: string;
}

export type DataFreshnessType =
  | "DADO EM TEMPO REAL"
  | "DADO INTRADIÁRIO"
  | "DADO DIÁRIO"
  | "DADO COM DEFASAGEM"
  | "DADO HISTÓRICO";

export type NewsTopicTag =
  | "Tesouro Direto"
  | "Taxa Selic"
  | "Inflação"
  | "IPCA"
  | "CDI"
  | "Política monetária"
  | "Banco Central"
  | "Fiscal"
  | "Dívida pública"
  | "Renda fixa"
  | "Mercado de capitais";

export interface MarketNewsItem {
  id: string;
  title: string;
  source: string;
  publishedAt: string;
  updatedAt: string;
  fetchedAt: string;
  updateFrequency: string;
  originalUrl: string;
  summary: string;
  topics: NewsTopicTag[];
  freshness: DataFreshnessType;
  status: "Atualizado" | "Cache local" | "Indisponível";
}

export interface MarketPublicationItem {
  id: string;
  category: "Publicações" | "Revistas digitais" | "Relatórios" | "Análises de mercado";
  title: string;
  publisher: string;
  publishedAt: string;
  updatedAt: string;
  fetchedAt: string;
  updateFrequency: string;
  originalUrl: string;
  summary: string;
  freshness: DataFreshnessType;
  status: "Atualizado" | "Cache local" | "Indisponível";
}

export interface MarketIndicatorItem {
  id: string;
  name: string;
  valueFormatted: string;
  numericValue: number | null;
  unit: string;
  source: string;
  publishedAt: string;
  updatedAt: string;
  fetchedAt: string;
  updateFrequency: string;
  originalUrl: string;
  freshness: DataFreshnessType;
  status: "Atualizado" | "Cache local" | "Indisponível";
}

export interface EconomicCalendarEvent {
  id: string;
  date: string;
  event: string;
  institution: string;
  impact: "Alto" | "Médio" | "Informativo";
  frequency: string;
  originalUrl: string;
  freshness: DataFreshnessType;
  status: "Agendado" | "Divulgado";
}

export interface SmartAlertRule {
  id: number;
  name: string;
  rule_type:
    | "TESOURO_PRE_TAXA"
    | "TESOURO_IPCA_TAXA"
    | "SELIC_MUDANCA"
    | "IPCA_LIMITE"
    | "VENCIMENTO_PROXIMO"
    | "NOTICIA_CARTEIRA"
    | "OPORTUNIDADE_CDI";
  threshold_value: number;
  enabled: number;
  notes: string;
  created_at: string;
}

export interface TriggeredAlert {
  id: string;
  ruleId?: number;
  severity: "Alta" | "Média" | "Informativa";
  title: string;
  detail: string;
  source: string;
  triggeredAt: string;
}

export interface NewsAiAnalysisResult {
  facts: string[];
  interpretations: string[];
  hypotheticalScenarios: string[];
  portfolioImpacts: Array<{
    modality: string;
    effect: "Positivo potencial" | "Negativo potencial" | "Neutro / Depende do prazo" | "Atenção";
    explanation: string;
  }>;
  sourcesUsed: string[];
  generatedAt: string;
}

export interface DailyMarketBulletin {
  title: string;
  closingReference: string;
  generatedAt: string;
  sections: {
    cenarioEconomico: string;
    selic: string;
    cdi: string;
    ipca: string;
    taxasTitulosPublicos: string;
    noticiasRelevantes: string[];
    publicacoesRecentes: string[];
    impactosCarteira: string;
    oportunidadesIdentificadas: string[];
    pontosDeAtencao: string[];
  };
  sourcesUsed: string[];
}
