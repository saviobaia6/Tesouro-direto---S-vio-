import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AuthUser } from "../types/finance.ts";

interface AuthContextValue {
  user: AuthUser | null;
  authenticated: boolean;
  needsSetup: boolean;
  loading: boolean;
  sessionError: string | null;
  clearSessionError: () => void;
  refreshAuth: () => Promise<void>;
  login: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  setupAdmin: (params: {
    email: string;
    name: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  register: (params: {
    email: string;
    name: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  requestRecovery: (email: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  confirmRecovery: (params: {
    email: string;
    token: string;
    newPassword: string;
  }) => Promise<{ ok: boolean; message?: string; error?: string }>;
  authFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  // Tokens mantidos exclusivamente em memória (nunca em localStorage/sessionStorage)
  const csrfTokenRef = useRef<string>("");
  const sessionTokenRef = useRef<string>("");

  const clearSessionError = useCallback(() => setSessionError(null), []);

  const refreshAuth = useCallback(async () => {
    try {
      const headers = new Headers();
      if (sessionTokenRef.current) {
        headers.set("Authorization", `Bearer ${sessionTokenRef.current}`);
      }
      const res = await fetch("/api/auth/me", { credentials: "include", headers });
      if (res.ok) {
        const json = await res.json();
        setUser(json.authenticated ? json.user : null);
        setNeedsSetup(Boolean(json.needsSetup));
        if (typeof json.csrfToken === "string") {
          csrfTokenRef.current = json.csrfToken;
        }
        if (typeof json.sessionToken === "string") {
          sessionTokenRef.current = json.sessionToken;
        } else if (!json.authenticated) {
          sessionTokenRef.current = "";
        }
      }
    } catch {
      // Falha de rede tratada mantendo estado atual
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const ensureCsrf = useCallback(async (): Promise<string> => {
    if (csrfTokenRef.current) return csrfTokenRef.current;
    const headers = new Headers();
    if (sessionTokenRef.current) {
      headers.set("Authorization", `Bearer ${sessionTokenRef.current}`);
    }
    const res = await fetch("/api/auth/me", { credentials: "include", headers });
    if (res.ok) {
      const json = await res.json();
      if (typeof json.csrfToken === "string") {
        csrfTokenRef.current = json.csrfToken;
      }
    }
    return csrfTokenRef.current;
  }, []);

  const authFetch = useCallback(
    async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
      const method = (init.method || "GET").toUpperCase();
      const headers = new Headers(init.headers || {});
      if (sessionTokenRef.current && !headers.has("Authorization")) {
        headers.set("Authorization", `Bearer ${sessionTokenRef.current}`);
      }
      if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
        const token = await ensureCsrf();
        if (token) {
          headers.set("X-CSRF-Token", token);
        }
      }
      const res = await fetch(input, {
        ...init,
        headers,
        credentials: "include",
      });
      if (res.status === 401) {
        setUser(null);
        sessionTokenRef.current = "";
        setSessionError(
          "Sua sessão expirou. Entre novamente para acessar sua carteira."
        );
      }
      return res;
    },
    [ensureCsrf]
  );

  const login = useCallback(async (email: string, password: string) => {
    setSessionError(null);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ email, password }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json.error || "Falha ao entrar." };
    }
    setUser(json.user ?? null);
    setNeedsSetup(false);
    if (typeof json.csrfToken === "string") {
      csrfTokenRef.current = json.csrfToken;
    }
    if (typeof json.sessionToken === "string") {
      sessionTokenRef.current = json.sessionToken;
    }
    return { ok: true };
  }, []);

  const setupAdmin = useCallback(
    async (params: { email: string; name: string; password: string }) => {
      const res = await fetch("/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(params),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: json.error || "Não foi possível concluir a configuração." };
      }
      setUser(json.user ?? null);
      setNeedsSetup(false);
      if (typeof json.csrfToken === "string") {
        csrfTokenRef.current = json.csrfToken;
      }
      if (typeof json.sessionToken === "string") {
        sessionTokenRef.current = json.sessionToken;
      }
      return { ok: true };
    },
    []
  );

  const register = useCallback(
    async (params: { email: string; name: string; password: string }) => {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(params),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { ok: false, error: json.error || "Não foi possível criar a conta." };
      }
      setUser(json.user ?? null);
      setNeedsSetup(false);
      if (typeof json.csrfToken === "string") {
        csrfTokenRef.current = json.csrfToken;
      }
      if (typeof json.sessionToken === "string") {
        sessionTokenRef.current = json.sessionToken;
      }
      return { ok: true };
    },
    []
  );

  const logout = useCallback(async () => {
    await authFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    csrfTokenRef.current = "";
    sessionTokenRef.current = "";
    await refreshAuth();
  }, [authFetch, refreshAuth]);

  const requestRecovery = useCallback(async (email: string) => {
    const res = await fetch("/api/auth/recovery/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ email }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json.error || "Falha ao solicitar recuperação." };
    return { ok: true, message: json.message };
  }, []);

  const confirmRecovery = useCallback(
    async (params: { email: string; token: string; newPassword: string }) => {
      const res = await fetch("/api/auth/recovery/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(params),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: json.error || "Token inválido ou expirado." };
      return { ok: true, message: json.message };
    },
    []
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      authenticated: Boolean(user),
      needsSetup,
      loading,
      sessionError,
      clearSessionError,
      refreshAuth,
      login,
      setupAdmin,
      register,
      logout,
      requestRecovery,
      confirmRecovery,
      authFetch,
    }),
    [
      user,
      needsSetup,
      loading,
      sessionError,
      clearSessionError,
      refreshAuth,
      login,
      setupAdmin,
      register,
      logout,
      requestRecovery,
      confirmRecovery,
      authFetch,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth deve ser utilizado dentro de AuthProvider.");
  }
  return ctx;
}
