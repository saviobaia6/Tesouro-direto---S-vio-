import { Bell, Check, CheckCheck, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useFintechUi } from "../context/FintechUiContext.tsx";
import { fmtDateTime } from "../utils/formatters.ts";

interface NotificationBellProps {
  onOpenAlertsConfig?: () => void;
}

export function NotificationBell({ onOpenAlertsConfig }: NotificationBellProps) {
  const {
    alerts,
    unreadCount,
    readAlertIds,
    alertsLoading,
    alertsUpdatedAt,
    refreshAlerts,
    markAlertAsRead,
    markAllAlertsAsRead,
  } = useFintechUi();

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const readSet = new Set(readAlertIds);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (
        window.innerWidth >= 768 &&
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, [open]);

  const severityStyle = (severity: string) => {
    if (severity === "Alta") return "text-[#F59E0B] border-[#F59E0B]/40 bg-[#F59E0B]/10";
    if (severity === "Média") return "text-[#38BDF8] border-[#38BDF8]/40 bg-[#38BDF8]/10";
    return "text-[#10B981] border-[#10B981]/40 bg-[#10B981]/10";
  };

  const renderNotificationsList = () => (
    <div className="space-y-2.5">
      {alerts.length === 0 ? (
        <div className="rounded-xl border border-[#334155] bg-[#0B1120] p-4 text-center text-xs text-[#94A3B8]">
          Nenhum alerta disparado no momento. As regras de Selic, IPCA, taxas do Tesouro e vencimentos estão sendo monitoradas.
        </div>
      ) : (
        alerts.map((alert) => {
          const isRead = readSet.has(alert.id);
          return (
            <div
              key={alert.id}
              className={`rounded-xl border p-3.5 transition-colors ${
                isRead
                  ? "border-[#334155]/70 bg-[#0B1120]/60 opacity-80"
                  : "border-[#334155] bg-[#0B1120]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-semibold ${isRead ? "text-[#94A3B8]" : severityStyle(alert.severity).split(" ")[0]}`}>
                      {alert.severity}
                    </span>
                    <span aria-hidden="true" className="text-[#94A3B8]">
                      ·
                    </span>
                    <span className="truncate text-[#94A3B8]">{alert.source}</span>
                  </div>
                  <p className="mt-1 text-xs font-semibold leading-snug text-[#F8FAFC]">
                    {alert.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{alert.detail}</p>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#334155]/60 pt-2">
                <span className="font-mono text-xs tabular-nums text-[#94A3B8]">
                  {fmtDateTime(alert.triggeredAt)}
                </span>
                {isRead ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#10B981]">
                    <Check className="h-3.5 w-3.5" />
                    Lida
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => markAlertAsRead(alert.id)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#334155] bg-[#1E293B] px-2.5 py-1 text-xs font-semibold text-[#F8FAFC] transition-colors hover:border-[#10B981] hover:text-[#10B981]"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Marcar como lida
                  </button>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notificações e alertas (${unreadCount} não lidas)`}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#334155] bg-[#1E293B] text-[#F8FAFC] transition-colors hover:border-[#10B981]"
      >
        <Bell className="h-5 w-5 text-[#F59E0B]" />
        {unreadCount > 0 && (
          <span
            aria-label={`${unreadCount} alertas não lidos`}
            className="absolute -top-1 -right-1 inline-flex min-h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[#F59E0B] px-1.5 font-mono text-xs font-bold tabular-nums text-[#0B1120]"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {/* Popover Desktop (>= 768px) */}
      {open && (
        <div
          role="dialog"
          aria-label="Central de Notificações"
          className="hidden md:block absolute right-0 top-full z-50 mt-2 w-[400px] rounded-2xl border border-[#334155] bg-[#1E293B] shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-[#334155] px-4 py-3">
            <div>
              <h2 className="font-['Plus_Jakarta_Sans'] text-sm font-bold text-[#F8FAFC]">
                Alertas Inteligentes
              </h2>
              {alertsUpdatedAt && (
                <p className="font-mono text-xs tabular-nums text-[#94A3B8]">
                  Atualizado: {fmtDateTime(alertsUpdatedAt)}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void refreshAlerts()}
                disabled={alertsLoading}
                aria-label="Atualizar alertas"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#0B1120] hover:text-[#F8FAFC]"
              >
                <RefreshCw className={`h-4 w-4 ${alertsLoading ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fechar notificações"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#0B1120] hover:text-[#F8FAFC]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="max-h-[380px] overflow-y-auto p-3">{renderNotificationsList()}</div>

          <div className="flex items-center justify-between gap-2 border-t border-[#334155] px-4 py-2.5">
            {unreadCount > 0 ? (
              <button
                type="button"
                onClick={markAllAlertsAsRead}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#10B981] hover:underline"
              >
                <CheckCheck className="h-4 w-4" />
                Marcar todas como lidas
              </button>
            ) : (
              <span className="text-xs text-[#94A3B8]">Tudo em dia</span>
            )}

            {onOpenAlertsConfig && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenAlertsConfig();
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#334155] bg-[#0B1120] px-3 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#10B981]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#F59E0B]" />
                Gerenciar Regras
              </button>
            )}
          </div>
        </div>
      )}

      {/* Bottom Sheet Mobile (< 768px) */}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Central de Notificações Mobile"
          className="fixed inset-0 z-50 flex flex-col justify-end md:hidden"
        >
          <div
            className="absolute inset-0 bg-black/65 backdrop-blur-xs"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div className="relative flex max-h-[82vh] flex-col rounded-t-3xl border-t border-[#334155] bg-[#1E293B] shadow-2xl">
            <div className="mx-auto my-2.5 h-1.5 w-10 rounded-full bg-[#334155]" aria-hidden="true" />
            <div className="flex items-center justify-between border-b border-[#334155] px-4 pb-3">
              <div>
                <h2 className="font-['Plus_Jakarta_Sans'] text-base font-bold text-[#F8FAFC]">
                  Notificações & Alertas
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  {unreadCount} não lida(s) · {alerts.length} ativa(s)
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void refreshAlerts()}
                  disabled={alertsLoading}
                  aria-label="Atualizar alertas"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#94A3B8] hover:bg-[#0B1120] hover:text-[#F8FAFC]"
                >
                  <RefreshCw className={`h-4 w-4 ${alertsLoading ? "animate-spin" : ""}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Fechar notificações"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#94A3B8] hover:bg-[#0B1120] hover:text-[#F8FAFC]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">{renderNotificationsList()}</div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#334155] bg-[#0B1120] p-4">
              {unreadCount > 0 ? (
                <button
                  type="button"
                  onClick={markAllAlertsAsRead}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 px-3.5 py-2 text-xs font-semibold text-[#10B981]"
                >
                  <CheckCheck className="h-4 w-4" />
                  Marcar todas como lidas
                </button>
              ) : (
                <span className="text-xs text-[#94A3B8]">Todas as notificações foram lidas</span>
              )}

              {onOpenAlertsConfig && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenAlertsConfig();
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#10B981] px-4 py-2 text-xs font-bold text-[#0B1120]"
                >
                  <SlidersHorizontal className="h-4 w-4" />
                  Configurar Alertas
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
