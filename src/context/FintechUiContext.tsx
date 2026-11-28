import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { TriggeredAlert } from "../types/finance.ts";
import { useAuth } from "./AuthContext.tsx";

const READ_ALERTS_STORAGE_KEY = "savio_cdi_read_alerts_v1";
const PRIVACY_STORAGE_KEY = "savio_cdi_privacy_mode_v1";

interface FintechUiContextValue {
  hideBalances: boolean;
  toggleHideBalances: () => void;
  maskValue: (formattedValue: string) => string;
  alerts: TriggeredAlert[];
  unreadCount: number;
  readAlertIds: string[];
  alertsLoading: boolean;
  alertsUpdatedAt: string | null;
  refreshAlerts: () => Promise<void>;
  markAlertAsRead: (id: string) => void;
  markAllAlertsAsRead: () => void;
}

const FintechUiContext = createContext<FintechUiContextValue | null>(null);

function loadStoredArray(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function loadStoredPrivacy(): boolean {
  try {
    return window.localStorage.getItem(PRIVACY_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function FintechUiProvider({ children }: { children: ReactNode }) {
  const { authenticated, authFetch } = useAuth();
  const [hideBalances, setHideBalances] = useState<boolean>(() => loadStoredPrivacy());
  const [alerts, setAlerts] = useState<TriggeredAlert[]>([]);
  const [readAlertIds, setReadAlertIds] = useState<string[]>(() =>
    loadStoredArray(READ_ALERTS_STORAGE_KEY)
  );
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertsUpdatedAt, setAlertsUpdatedAt] = useState<string | null>(null);

  const toggleHideBalances = useCallback(() => {
    setHideBalances((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(PRIVACY_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const maskValue = useCallback(
    (formattedValue: string) => {
      if (!hideBalances) return formattedValue;
      return "R$ •••••";
    },
    [hideBalances]
  );

  const refreshAlerts = useCallback(async () => {
    setAlertsLoading(true);
    try {
      const res = await authFetch("/api/market-hub/alerts");
      if (res.ok) {
        const json = (await res.json()) as {
          triggered?: TriggeredAlert[];
          evaluatedAt?: string;
        };
        if (Array.isArray(json.triggered)) {
          setAlerts(json.triggered);
        }
        setAlertsUpdatedAt(json.evaluatedAt ?? new Date().toISOString());
      }
    } catch {
      // Keep existing alert state on network error
    } finally {
      setAlertsLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void refreshAlerts();
  }, [refreshAlerts, authenticated]);

  const markAlertAsRead = useCallback((id: string) => {
    setReadAlertIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id].slice(-120);
      try {
        window.localStorage.setItem(READ_ALERTS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  const markAllAlertsAsRead = useCallback(() => {
    setReadAlertIds((prev) => {
      const set = new Set([...prev, ...alerts.map((a) => a.id)]);
      const next = Array.from(set).slice(-120);
      try {
        window.localStorage.setItem(READ_ALERTS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, [alerts]);

  const unreadCount = useMemo(() => {
    const readSet = new Set(readAlertIds);
    return alerts.filter((a) => !readSet.has(a.id)).length;
  }, [alerts, readAlertIds]);

  const value = useMemo<FintechUiContextValue>(
    () => ({
      hideBalances,
      toggleHideBalances,
      maskValue,
      alerts,
      unreadCount,
      readAlertIds,
      alertsLoading,
      alertsUpdatedAt,
      refreshAlerts,
      markAlertAsRead,
      markAllAlertsAsRead,
    }),
    [
      hideBalances,
      toggleHideBalances,
      maskValue,
      alerts,
      unreadCount,
      readAlertIds,
      alertsLoading,
      alertsUpdatedAt,
      refreshAlerts,
      markAlertAsRead,
      markAllAlertsAsRead,
    ]
  );

  return <FintechUiContext.Provider value={value}>{children}</FintechUiContext.Provider>;
}

export function useFintechUi(): FintechUiContextValue {
  const ctx = useContext(FintechUiContext);
  if (!ctx) {
    throw new Error("useFintechUi deve ser utilizado dentro de FintechUiProvider.");
  }
  return ctx;
}
