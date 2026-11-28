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
  Menu,
  PieChart,
  Settings,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.tsx";
import { BrandLogo } from "./BrandLogo.tsx";
import { PWAInstallButton } from "./PWAInstallButton.tsx";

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
  { id: "comparador_titulos", label: "Comparador de Títulos", icon: GitCompare },
  { id: "historico", label: "Histórico de Mercado", icon: Activity },
  { id: "simulador", label: "Simulador de Investimentos", icon: Calculator },
  { id: "comparacao_rentabilidade", label: "Comparação de Rentabilidade", icon: BarChart3 },
  { id: "fundos", label: "Fundos de Investimento", icon: PieChart },
  { id: "carteira", label: "Minha Carteira", icon: Briefcase },
  { id: "relatorios", label: "Relatórios", icon: FileSpreadsheet },
  { id: "configuracoes", label: "Configurações", icon: Settings },
];

const SECONDARY_MOBILE_ITEMS: NavItem[] = NAV_ITEMS.filter(
  (item) => !["dashboard", "carteira", "tesouro", "simulador"].includes(item.id)
);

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

  return (
    <>
      {/* Desktop Sidebar (>= 768px) */}
      <aside className="hidden w-68 shrink-0 border-r border-[#334155] bg-[#0B1120] md:flex md:flex-col md:justify-between print:hidden">
        <div>
          <div className="flex items-center justify-between border-b border-[#334155] px-4 py-4">
            <BrandLogo variant="horizontal" />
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
                  onClick={() => onSelect(item.id)}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? "border border-[#10B981]/50 bg-[#1E293B] text-[#10B981]"
                      : "text-[#F8FAFC] hover:bg-[#1E293B]/70 hover:text-[#10B981]"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${isActive ? "text-[#10B981]" : "text-[#94A3B8]"}`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-[#334155] px-4 py-4 text-xs text-[#94A3B8]">
          {authenticated && user ? (
            <div className="rounded-xl border border-[#334155] bg-[#1E293B] p-3">
              <div className="flex items-center gap-2 font-semibold text-[#F8FAFC]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#10B981]" />
                <span className="truncate">{user.name}</span>
              </div>
              <div className="mt-0.5 truncate text-xs text-[#94A3B8]">
                {user.email} · {user.role === "admin" ? "Admin" : "Investidor"}
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                className="mt-2.5 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#F59E0B] hover:text-[#F59E0B]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Encerrar Sessão
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onSelect("carteira")}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-3 py-2 text-xs font-bold text-[#0B1120] transition-colors hover:bg-[#34D399]"
            >
              <LogIn className="h-4 w-4" />
              Entrar na Conta
            </button>
          )}

          <div>
            <p className="font-semibold text-[#F8FAFC]">Dados Oficiais Integrados</p>
            <p className="mt-0.5 text-xs text-[#94A3B8]">Tesouro Transparente · BCB SGS · CVM</p>
            {latestTesouroDate && (
              <p className="mt-1 font-mono text-xs tabular-nums text-[#94A3B8]">
                Base Tesouro: {latestTesouroDate}
              </p>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer / Modal "Menu" (< 768px) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end md:hidden print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mais módulos e configurações"
        >
          <div
            className="absolute inset-0 bg-black/65 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative flex max-h-[84vh] flex-col rounded-t-3xl border-t border-[#334155] bg-[#1E293B] shadow-2xl">
            <div className="mx-auto my-2.5 h-1.5 w-10 rounded-full bg-[#334155]" aria-hidden="true" />
            <div className="flex items-center justify-between border-b border-[#334155] px-5 pb-3">
              <BrandLogo variant="compact" />
              <button
                type="button"
                onClick={onCloseMobile}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#94A3B8] hover:bg-[#0B1120] hover:text-[#F8FAFC]"
                aria-label="Fechar menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav aria-label="Demais módulos" className="flex-1 space-y-1.5 overflow-y-auto p-4">
              {SECONDARY_MOBILE_ITEMS.map((item) => {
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
                    className={`flex min-h-[48px] w-full items-center gap-3 rounded-xl border px-4 py-2.5 text-left text-sm font-medium transition-colors ${
                      isActive
                        ? "border-[#10B981]/60 bg-[#0B1120] text-[#10B981]"
                        : "border-[#334155]/70 bg-[#0B1120]/60 text-[#F8FAFC] hover:border-[#10B981]/40"
                    }`}
                  >
                    <Icon className={`h-5 w-5 shrink-0 ${isActive ? "text-[#10B981]" : "text-[#F59E0B]"}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="px-4 pb-2">
              <PWAInstallButton variant="menuItem" />
            </div>

            <div className="border-t border-[#334155] bg-[#0B1120] p-4">
              {authenticated && user ? (
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#F8FAFC]">
                      <ShieldCheck className="h-4 w-4 shrink-0 text-[#10B981]" />
                      <span className="truncate">{user.name}</span>
                    </div>
                    <div className="truncate text-xs text-[#94A3B8]">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void logout();
                      onCloseMobile();
                    }}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border border-[#334155] bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-[#F8FAFC]"
                  >
                    <LogOut className="h-4 w-4 text-[#F59E0B]" />
                    Sair
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onSelect("carteira");
                    onCloseMobile();
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-sm font-bold text-[#0B1120]"
                >
                  <LogIn className="h-4 w-4" />
                  Entrar na Minha Carteira
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

interface MobileBottomNavProps {
  active: ModuleId;
  menuOpen: boolean;
  onSelect: (id: ModuleId) => void;
  onOpenMenu: () => void;
}

export function MobileBottomNav({ active, menuOpen, onSelect, onOpenMenu }: MobileBottomNavProps) {
  const isSecondaryActive = SECONDARY_MOBILE_ITEMS.some((i) => i.id === active);

  const items: Array<{
    key: string;
    label: string;
    icon: typeof LayoutDashboard;
    isActive: boolean;
    onClick: () => void;
  }> = [
    {
      key: "dashboard",
      label: "Início",
      icon: LayoutDashboard,
      isActive: active === "dashboard" && !menuOpen,
      onClick: () => onSelect("dashboard"),
    },
    {
      key: "carteira",
      label: "Carteira",
      icon: Wallet,
      isActive: active === "carteira" && !menuOpen,
      onClick: () => onSelect("carteira"),
    },
    {
      key: "tesouro",
      label: "Tesouro",
      icon: Landmark,
      isActive: active === "tesouro" && !menuOpen,
      onClick: () => onSelect("tesouro"),
    },
    {
      key: "simulador",
      label: "Simular",
      icon: Calculator,
      isActive: active === "simulador" && !menuOpen,
      onClick: () => onSelect("simulador"),
    },
    {
      key: "menu",
      label: "Menu",
      icon: Menu,
      isActive: menuOpen || isSecondaryActive,
      onClick: onOpenMenu,
    },
  ];

  return (
    <nav
      aria-label="Navegação inferior mobile"
      className="fixed bottom-0 left-0 right-0 z-40 grid h-16 grid-cols-5 items-center border-t border-[#334155] bg-[#0B1120]/95 px-1 backdrop-blur-md md:hidden print:hidden"
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.key}
            type="button"
            onClick={item.onClick}
            aria-current={item.isActive ? "page" : undefined}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-xs font-semibold transition-colors ${
              item.isActive ? "text-[#10B981]" : "text-[#94A3B8] hover:text-[#F8FAFC]"
            }`}
          >
            <Icon className={`h-5 w-5 ${item.isActive ? "text-[#10B981]" : "text-[#94A3B8]"}`} />
            <span className="truncate leading-tight">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
