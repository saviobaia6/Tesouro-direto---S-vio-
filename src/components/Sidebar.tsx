import {
  Activity,
  BarChart3,
  Briefcase,
  Calculator,
  Compass,
  FileSpreadsheet,
  GitCompare,
  Landmark,
  LayoutDashboard,
  LogIn,
  LogOut,
  PieChart,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import { BrandLogo } from "./BrandLogo.tsx";

export type ModuleId =
  | "dashboard"
  | "central_mercado"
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
  { id: "central_mercado", label: "Central de Mercado", icon: Compass },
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
  const { user, authenticated, logout } = useAuth();

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#0D1628] border-r border-[#1E2E4A]">
      <div>
        <div className="flex items-center justify-between border-b border-[#1E2E4A] px-4 py-4">
          <BrandLogo variant="horizontal" />
          <button
            type="button"
            onClick={onCloseMobile}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#14243D] hover:text-white lg:hidden"
            aria-label="Fechar menu de navegação"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Menu principal" className="space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => {
                  onSelect(item.id);
                  onCloseMobile();
                }}
                className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? "border border-[#D6A84B]/50 bg-[#14243D] text-[#F0D48A]"
                    : "text-[#CBD5E1] hover:bg-[#14243D]/70 hover:text-white"
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? "text-[#D6A84B]" : "text-[#94A3B8]"}`}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-[#1E2E4A] px-4 py-4 text-xs text-[#94A3B8]">
        {authenticated && user ? (
          <div className="rounded-lg border border-[#1E2E4A] bg-[#0A111F] p-3">
            <div className="flex items-center gap-2 font-semibold text-white">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#22C55E]" />
              <span className="truncate">{user.name}</span>
            </div>
            <div className="mt-0.5 truncate text-xs text-[#94A3B8]">
              {user.email} · {user.role === "admin" ? "Admin" : "Investidor"}
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="mt-2.5 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-md border border-[#1E2E4A] bg-[#14243D] px-3 py-1.5 text-xs font-semibold text-[#F0D48A] hover:border-[#D6A84B]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Encerrar Sessão
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onSelect("carteira");
              onCloseMobile();
            }}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#D6A84B]/50 bg-[#14243D] px-3 py-2 text-xs font-bold text-[#F0D48A] hover:bg-[#1B3152]"
          >
            <LogIn className="h-4 w-4" />
            Entrar na Conta
          </button>
        )}

        <div>
          <p className="font-semibold text-[#CBD5E1]">Dados Oficiais Integrados</p>
          <p className="mt-0.5 text-xs text-[#94A3B8]">Tesouro Transparente · BCB SGS · CVM</p>
          {latestTesouroDate && (
            <p className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
              Base Tesouro: {latestTesouroDate}
            </p>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-68 shrink-0 lg:block print:hidden">{navContent}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden print:hidden" role="dialog" aria-modal="true" aria-label="Navegação">
          <div className="w-76 max-w-[85vw]">{navContent}</div>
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
