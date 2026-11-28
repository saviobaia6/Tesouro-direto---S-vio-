import {
  Activity,
  BarChart3,
  Briefcase,
  Calculator,
  FileSpreadsheet,
  GitCompare,
  Landmark,
  LayoutDashboard,
  PieChart,
  Settings,
  X,
} from "lucide-react";

export type ModuleId =
  | "dashboard"
  | "tesouro"
  | "comparador_titulos"
  | "historico"
  | "simulador"
  | "comparacao_rentabilidade"
  | "fundos"
  | "carteira"
  | "relatorios"
  | "configuracoes";

export interface NavItem {
  id: ModuleId;
  label: string;
  icon: typeof LayoutDashboard;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "tesouro", label: "Tesouro Direto", icon: Landmark },
  { id: "comparador_titulos", label: "Comparador de títulos", icon: GitCompare },
  { id: "historico", label: "Histórico de mercado", icon: Activity },
  { id: "simulador", label: "Simulador de investimentos", icon: Calculator },
  { id: "comparacao_rentabilidade", label: "Comparação de rentabilidade", icon: BarChart3 },
  { id: "fundos", label: "Fundos de investimento", icon: PieChart },
  { id: "carteira", label: "Minha carteira", icon: Briefcase },
  { id: "relatorios", label: "Relatórios", icon: FileSpreadsheet },
  { id: "configuracoes", label: "Configurações", icon: Settings },
];

interface SidebarProps {
  active: ModuleId;
  onSelect: (id: ModuleId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  latestTesouroDate?: string | null;
}

export function Sidebar({
  active,
  onSelect,
  mobileOpen,
  onCloseMobile,
  latestTesouroDate,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#0D1628] border-r border-[#1E2E4A]">
      <div>
        <div className="flex items-center justify-between border-b border-[#1E2E4A] px-5 py-5">
          <div>
            <div className="font-['Plus_Jakarta_Sans'] text-sm font-bold tracking-wider text-[#F1F5F9] uppercase">
              Radar de Investimentos
            </div>
            <p className="mt-1 text-[11px] text-[#64748B]">
              Renda Fixa, Tesouro Direto e Fundos CVM
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#17243E] lg:hidden"
            aria-label="Fechar menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelect(item.id);
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13px] font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? "bg-[#2563EB] text-white"
                    : "text-[#94A3B8] hover:bg-[#17243E] hover:text-[#F1F5F9]"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-white" : "text-[#64748B]"}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-[#1E2E4A] px-5 py-4 text-[11px] text-[#64748B]">
        <p className="font-medium text-[#94A3B8]">Dados Oficiais Integrados</p>
        <p className="mt-1">Tesouro Transparente · BCB SGS · CVM</p>
        {latestTesouroDate && (
          <p className="mt-1 font-mono text-[#94A3B8]">Base Tesouro: {latestTesouroDate}</p>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-64 shrink-0 lg:block">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-72 max-w-[85vw]">{navContent}</div>
          <div
            className="flex-1 bg-black/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
        </div>
      )}
    </>
  );
}
