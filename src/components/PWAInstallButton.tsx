import { Download, Smartphone, X } from "lucide-react";
import { useState } from "react";
import { usePWAInstall } from "../hooks/usePWAInstall.ts";

interface PWAInstallButtonProps {
  variant?: "default" | "compact" | "menuItem";
  className?: string;
}

export function PWAInstallButton({ variant = "default", className = "" }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Se já estiver rodando como PWA nativo (standalone), não precisa exibir o botão
  if (isInstalled) {
    return null;
  }

  const handleAction = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      {variant === "compact" && (
        <button
          type="button"
          onClick={handleAction}
          title="Instalar aplicativo na tela inicial"
          aria-label="Instalar aplicativo"
          className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#334155] bg-[#1E293B] text-[#10B981] transition-colors hover:border-[#10B981] hover:bg-[#10B981]/10 ${className}`}
        >
          <Smartphone className="h-5 w-5" />
        </button>
      )}

      {variant === "default" && (
        <button
          type="button"
          onClick={handleAction}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#10B981]/50 bg-[#1E293B] px-3.5 py-2 text-xs font-bold text-[#10B981] transition-colors hover:bg-[#10B981] hover:text-[#0B1120] ${className}`}
        >
          <Download className="h-4 w-4" />
          <span>Instalar App</span>
        </button>
      )}

      {variant === "menuItem" && (
        <button
          type="button"
          onClick={handleAction}
          className={`flex w-full items-center gap-3 rounded-xl border border-[#334155] bg-[#0B1120] p-3 text-left text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#10B981] hover:text-[#10B981] ${className}`}
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#10B981]/15 text-[#10B981]">
            <Smartphone className="h-4 w-4" />
          </div>
          <div>
            <div className="font-bold">Instalar na Tela Inicial</div>
            <div className="text-xs text-[#94A3B8]">
              {isIOS ? "Adicionar ao iPhone / iPad via Safari" : "Instalar no Android ou Desktop como App"}
            </div>
          </div>
        </button>
      )}

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#334155] bg-[#1E293B] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#10B981]/15 text-[#10B981]">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 id="pwa-install-title" className="text-sm font-bold text-[#F8FAFC]">
                    Instalar Sávio CDI no Celular
                  </h3>
                  <p className="text-xs text-[#94A3B8]">Aplicativo PWA Independente</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Fechar instruções de instalação"
                className="rounded-lg p-1 text-[#94A3B8] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs text-[#CBD5E1]">
              <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-3 space-y-2">
                <div className="font-semibold text-[#10B981]">No iPhone ou iPad (Safari):</div>
                <ol className="list-decimal pl-4 space-y-1.5 leading-relaxed text-[#94A3B8]">
                  <li>
                    Toque no botão <strong className="text-[#F8FAFC]">Compartilhar</strong> (ícone de quadrado com seta para cima) na barra inferior do Safari.
                  </li>
                  <li>
                    Role as opções e toque em <strong className="text-[#F8FAFC]">Adicionar à Tela de Início</strong>.
                  </li>
                  <li>
                    Toque em <strong className="text-[#F8FAFC]">Adicionar</strong> no canto superior direito.
                  </li>
                </ol>
              </div>

              <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-3 space-y-2">
                <div className="font-semibold text-[#F59E0B]">No Android (Chrome):</div>
                <p className="leading-relaxed text-[#94A3B8]">
                  Toque nos três pontinhos no canto superior direito do navegador e selecione <strong className="text-[#F8FAFC]">Instalar aplicativo</strong> ou <strong className="text-[#F8FAFC]">Adicionar à tela inicial</strong>.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-[#10B981] text-xs font-bold text-[#0B1120] transition-colors hover:bg-[#34D399]"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
}
