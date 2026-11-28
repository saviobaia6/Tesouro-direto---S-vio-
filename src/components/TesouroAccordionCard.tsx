import React, { useState } from 'react';
import {
  ShieldCheck,
  TrendingUp,
  Lock,
  GraduationCap,
  ChevronDown,
  AlertTriangle,
  PlusCircle,
  CheckCircle2,
  Check,
} from 'lucide-react';

export type RedemptionHorizon = '1d' | '90d' | '180d' | '365d' | 'vencimento';

export interface HorizonOption {
  id: RedemptionHorizon;
  shortLabel: string;
  label: string;
}

export interface TesouroCardProps {
  id: string;
  nome: string;
  tipo: 'SELIC' | 'IPCA' | 'PREFIXADO' | 'RENDA_EDUC';
  taxaFormatada: string;
  vencimento: string;
  valorAporte: number;
  valorBruto: number;
  valorLiquido: number;
  iof: number;
  ir: number;
  taxaB3: number;
  prazoSimuladoLabel: string;
  statusSemaforo: 'IDEAL' | 'ALERTA_MERCADO' | 'LONGO_PRAZO' | 'MAIOR_RETORNO';
  seloTexto: string;
  selecionadoComparar?: boolean;
  onToggleComparar?: (id: string) => void;
  onAdicionarCesta?: (id: string) => void;
  isInBasket?: boolean;
  currentHorizon?: RedemptionHorizon;
  onSelectHorizon?: (horizon: RedemptionHorizon) => void;
  horizonsList?: HorizonOption[];
  iofAlert?: string | null;
  prazoAnos?: number;
}

const CONFIG_VISUAL = {
  SELIC: {
    icon: ShieldCheck,
    border: 'border-l-emerald-500',
    iconBg: 'bg-emerald-500/15 text-emerald-400',
    accentText: 'text-emerald-400',
  },
  IPCA: {
    icon: TrendingUp,
    border: 'border-l-sky-500',
    iconBg: 'bg-sky-500/15 text-sky-400',
    accentText: 'text-sky-400',
  },
  PREFIXADO: {
    icon: Lock,
    border: 'border-l-purple-500',
    iconBg: 'bg-purple-500/15 text-purple-400',
    accentText: 'text-purple-400',
  },
  RENDA_EDUC: {
    icon: GraduationCap,
    border: 'border-l-amber-500',
    iconBg: 'bg-amber-500/15 text-amber-400',
    accentText: 'text-amber-400',
  },
};

const SEMAFORO_BADGE = {
  IDEAL: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  ALERTA_MERCADO: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  LONGO_PRAZO: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  MAIOR_RETORNO: 'bg-purple-500/15 text-purple-400 border-purple-500/30',
};

export const TesouroAccordionCard: React.FC<TesouroCardProps> = ({
  id,
  nome,
  tipo,
  taxaFormatada,
  vencimento,
  valorAporte,
  valorBruto,
  valorLiquido,
  iof,
  ir,
  taxaB3,
  prazoSimuladoLabel,
  statusSemaforo,
  seloTexto,
  selecionadoComparar,
  onToggleComparar,
  onAdicionarCesta,
  isInBasket,
  currentHorizon,
  onSelectHorizon,
  horizonsList,
  iofAlert,
}) => {
  const [expandido, setExpandido] = useState(false);
  const visual = CONFIG_VISUAL[tipo] || CONFIG_VISUAL.SELIC;
  const Icone = visual.icon;
  const lucroLiquido = valorLiquido - valorAporte;
  const rentabilidadeLiquidaPct = valorAporte > 0 ? (lucroLiquido / valorAporte) * 100 : 0;

  const formatBRL = (val: number) =>
    val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  const handleToggle = () => {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(10);
      } catch {
        // Ignora erros de permissão de vibração
      }
    }
    setExpandido((prev) => !prev);
  };

  return (
    <article
      className={`rounded-2xl bg-[#111827] border border-[#1F2937] border-l-4 ${visual.border} transition-all duration-200 overflow-hidden shadow-lg`}
    >
      {/* Cabeçalho Compacto (Área de toque >= 44px) */}
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={expandido}
        className="w-full text-left p-4 flex items-center justify-between gap-3 min-h-[72px] active:bg-[#1E293B]/60 hover:bg-[#1E293B]/30 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${visual.iconBg}`}>
            <Icone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[15px] font-semibold text-slate-50 truncate">{nome}</span>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <span className={`text-xs font-bold tabular-nums ${visual.accentText}`}>{taxaFormatada}</span>
              <span className="text-slate-600" aria-hidden="true">•</span>
              <span className="text-xs text-slate-400 tabular-nums">Venc. {vencimento}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-right">
            <div className="text-[15px] font-bold text-slate-50 tabular-nums">
              {formatBRL(valorLiquido)}
            </div>
            <div
              className={`text-xs font-semibold tabular-nums ${
                lucroLiquido >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {lucroLiquido >= 0 ? '+' : ''}
              {formatBRL(lucroLiquido)} ({rentabilidadeLiquidaPct.toFixed(2)}%)
            </div>
          </div>
          <ChevronDown
            className={`w-5 h-5 text-slate-400 transition-transform duration-200 ${
              expandido ? 'rotate-180 text-slate-200' : ''
            }`}
          />
        </div>
      </button>

      {/* Selo Semântico Dinâmico & Prazo de Resgate */}
      <div className="px-4 pb-3 flex items-center justify-between gap-2 flex-wrap">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${SEMAFORO_BADGE[statusSemaforo]}`}
        >
          {statusSemaforo === 'ALERTA_MERCADO' ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          )}
          {seloTexto}
        </span>
        <span className="text-xs text-slate-400 tabular-nums">
          Resgate em: <strong className="text-slate-200">{prazoSimuladoLabel}</strong>
        </span>
      </div>

      {/* Painel Sanfona Expansível (Detalhes Tributários, Seletor de Prazo e Ações) */}
      {expandido && (
        <div className="px-4 pb-4 pt-3 border-t border-[#1F2937] bg-[#0B1120]/60 space-y-3.5 animate-fadeIn">
          {/* Seletor Individual Rápido de Prazo de Resgate */}
          {horizonsList && onSelectHorizon && currentHorizon && (
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-400 block">
                Simular este título em outro prazo:
              </span>
              <div className="grid grid-cols-5 gap-1 rounded-xl border border-[#334155] bg-[#0B1120] p-1">
                {horizonsList.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => onSelectHorizon(h.id)}
                    className={`min-h-[36px] rounded-lg px-1 py-1 text-xs font-semibold transition-colors ${
                      currentHorizon === h.id
                        ? 'bg-[#10B981] text-[#0B1120]'
                        : 'text-slate-400 hover:text-slate-100 hover:bg-[#1E293B]'
                    }`}
                  >
                    {h.shortLabel}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Grid de Detalhamento Tributário */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-[#111827] border border-[#1F2937]">
              <span className="text-slate-400 block">Valor Bruto</span>
              <span className="text-slate-100 font-semibold tabular-nums mt-0.5 block">
                {formatBRL(valorBruto)}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#111827] border border-[#1F2937]">
              <span className="text-slate-400 block">IOF (Curto Prazo)</span>
              <span className="text-amber-400 font-semibold tabular-nums mt-0.5 block">
                -{formatBRL(iof)}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#111827] border border-[#1F2937]">
              <span className="text-slate-400 block">IR Regressivo</span>
              <span className="text-rose-400 font-semibold tabular-nums mt-0.5 block">
                -{formatBRL(ir)}
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-[#111827] border border-[#1F2937]">
              <span className="text-slate-400 block">Custódia B3</span>
              <span className="text-slate-300 font-semibold tabular-nums mt-0.5 block">
                -{formatBRL(taxaB3)}
              </span>
            </div>
          </div>

          {/* Alerta de IOF específico se aplicável */}
          {iofAlert && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>{iofAlert}</span>
            </div>
          )}

          {/* Alerta Semântico de Marcação a Mercado */}
          {statusSemaforo === 'ALERTA_MERCADO' && (
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>
                <strong>Atenção à Marcação a Mercado:</strong> Este título só garante a taxa contratada no vencimento ({vencimento}). Resgates antecipados oscilam conforme as taxas diárias.
              </span>
            </div>
          )}

          {/* Botões Ergonômicos (Altura >= 44px) */}
          <div className="flex items-center gap-2 pt-1">
            {onToggleComparar && (
              <button
                type="button"
                onClick={() => onToggleComparar(id)}
                className={`flex-1 min-h-[44px] rounded-xl text-xs font-semibold border transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                  selecionadoComparar
                    ? 'bg-sky-500/20 border-sky-500 text-sky-300'
                    : 'bg-[#1E293B] border-[#334155] text-slate-200 hover:bg-[#334155]'
                }`}
              >
                {selecionadoComparar ? (
                  <>
                    <Check className="w-4 h-4 text-sky-400" />
                    ✓ Na Comparação
                  </>
                ) : (
                  'Comparar Título'
                )}
              </button>
            )}
            {onAdicionarCesta && (
              <button
                type="button"
                onClick={() => onAdicionarCesta(id)}
                className={`flex-1 min-h-[44px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  isInBasket
                    ? 'bg-emerald-500/20 border border-emerald-500 text-emerald-300'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold'
                }`}
              >
                <PlusCircle className="w-4 h-4" />
                {isInBasket ? 'Na Cesta' : 'Incluir na Cesta'}
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  );
};
