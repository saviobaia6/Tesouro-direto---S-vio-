import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserPlus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useAuth } from "../context/AuthContext.tsx";
import { BrandLogo } from "./BrandLogo.tsx";

interface AuthGateProps {
  title?: string;
  subtitle?: string;
  children: ReactNode;
}

export function AuthGate({
  title = "Área Protegida Sávio CDI",
  subtitle = "Autentique-se para gerenciar sua carteira, lotes, backups e configurações com segurança.",
  children,
}: AuthGateProps) {
  const {
    authenticated,
    needsSetup,
    loading,
    sessionError,
    clearSessionError,
    login,
    setupAdmin,
    register,
    requestRecovery,
    confirmRecovery,
  } = useAuth();

  const [mode, setMode] = useState<"login" | "register" | "recovery">("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<"request" | "confirm">("request");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="flex min-h-[320px] items-center justify-center rounded-2xl border border-[#334155] bg-[#1E293B] p-8 text-sm text-[#94A3B8]">
        Verificando sessão segura Sávio CDI...
      </div>
    );
  }

  if (authenticated) {
    return <>{children}</>;
  }

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const res = await setupAdmin({ email, name: name || "Administrador Sávio CDI", password });
    if (!res.ok) setError(res.error || "Erro na configuração inicial.");
    setSubmitting(false);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    clearSessionError();
    const res = await login(email, password);
    if (!res.ok) setError(res.error || "Credenciais inválidas.");
    setSubmitting(false);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const res = await register({ email, name, password });
    if (!res.ok) setError(res.error || "Não foi possível criar sua conta.");
    setSubmitting(false);
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    if (recoveryStep === "request") {
      const res = await requestRecovery(email);
      if (!res.ok) {
        setError(res.error || "Falha ao solicitar token.");
      } else {
        setNotice(res.message || "Token temporário gerado nos registros do servidor.");
        setRecoveryStep("confirm");
      }
    } else {
      const res = await confirmRecovery({ email, token, newPassword });
      if (!res.ok) {
        setError(res.error || "Token inválido ou expirado.");
      } else {
        setNotice(res.message || "Senha atualizada. Você já pode entrar.");
        setMode("login");
        setRecoveryStep("request");
      }
    }
    setSubmitting(false);
  };

  return (
    <div className="mx-auto max-w-lg py-4 sm:py-6">
      <div className="space-y-6 rounded-2xl border border-[#334155] bg-[#1E293B] p-6 shadow-xl sm:p-8">
        <div className="flex flex-col items-start gap-4 border-b border-[#334155] pb-5">
          <BrandLogo variant="horizontal" showSubtitle />
          <div>
            <h1 className="heading-section text-xl font-bold text-[#F8FAFC]">
              {needsSetup ? "Configuração Inicial de Acesso" : title}
            </h1>
            <p className="mt-1 text-sm leading-relaxed text-[#94A3B8]">
              {needsSetup
                ? "Crie a conta administradora local para proteger sua carteira, trilhas de auditoria e backups."
                : subtitle}
            </p>
          </div>
        </div>

        {(error || sessionError) && (
          <div
            role="alert"
            className="rounded-xl border border-[#F87171]/40 bg-[#DC2626]/15 px-4 py-3 text-sm text-[#FCA5A5]"
          >
            {error || sessionError}
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="rounded-xl border border-[#10B981]/40 bg-[#10B981]/15 px-4 py-3 text-sm text-[#6EE7B7]"
          >
            {notice}
          </div>
        )}

        {needsSetup ? (
          <form onSubmit={handleSetupSubmit} className="space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#0B1120] px-3.5 py-2.5 text-xs text-[#FCD34D]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#F59E0B]" />
              <span>Primeiro acesso detectado: defina sua senha de administrador local.</span>
            </div>

            <div>
              <label htmlFor="setup-name" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                Nome Completo
              </label>
              <input
                id="setup-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Administrador Sávio CDI"
                className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#10B981] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="setup-email" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                E-mail de Acesso
              </label>
              <input
                id="setup-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@exemplo.com"
                className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#10B981] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="setup-pass" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                Senha Forte (mínimo 8 caracteres)
              </label>
              <div className="relative">
                <input
                  id="setup-pass"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] pl-3.5 pr-12 py-2.5 text-sm text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Ocultar senha" : "Ver senha"}
                  className="absolute right-1 top-1/2 -translate-y-1/2 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4 text-[#F59E0B]" /> : <Eye className="h-4 w-4 text-[#10B981]" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-sm font-bold text-[#0B1120] transition-colors hover:bg-[#34D399] disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              {submitting ? "Configurando..." : "Criar Administrador e Entrar"}
            </button>
          </form>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#334155] bg-[#0B1120] p-1">
              {[
                { id: "login", label: "Entrar" },
                { id: "register", label: "Criar Conta" },
                { id: "recovery", label: "Recuperar" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setMode(t.id as "login" | "register" | "recovery");
                    setError(null);
                    setNotice(null);
                  }}
                  className={`min-h-[40px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    mode === t.id
                      ? "border border-[#10B981]/50 bg-[#1E293B] text-[#10B981]"
                      : "text-[#94A3B8] hover:text-[#F8FAFC]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {mode === "login" && (
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label htmlFor="login-email" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                    E-mail
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="login-pass" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                    Senha
                  </label>
                  <div className="relative">
                    <input
                      id="login-pass"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] pl-3.5 pr-12 py-2.5 text-sm text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Ocultar senha" : "Ver senha"}
                      className="absolute right-1 top-1/2 -translate-y-1/2 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4 text-[#F59E0B]" /> : <Eye className="h-4 w-4 text-[#10B981]" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-sm font-bold text-[#0B1120] transition-colors hover:bg-[#34D399] disabled:opacity-50"
                >
                  <Lock className="h-4 w-4" />
                  {submitting ? "Autenticando..." : "Entrar na Conta"}
                </button>
              </form>
            )}

            {mode === "register" && (
              <form onSubmit={handleRegisterSubmit} className="space-y-4">
                <div>
                  <label htmlFor="reg-name" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                    Nome
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="reg-email" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                    E-mail
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="reg-pass" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                    Senha (mínimo 8 caracteres)
                  </label>
                  <div className="relative">
                    <input
                      id="reg-pass"
                      type={showPassword ? "text" : "password"}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] pl-3.5 pr-12 py-2.5 text-sm text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Ocultar senha" : "Ver senha"}
                      className="absolute right-1 top-1/2 -translate-y-1/2 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4 text-[#F59E0B]" /> : <Eye className="h-4 w-4 text-[#10B981]" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-sm font-bold text-[#0B1120] transition-colors hover:bg-[#34D399] disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  {submitting ? "Criando conta..." : "Criar Conta Privada"}
                </button>
              </form>
            )}

            {mode === "recovery" && (
              <form onSubmit={handleRecoverySubmit} className="space-y-4">
                <div>
                  <label htmlFor="rec-email" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                    E-mail da Conta
                  </label>
                  <input
                    id="rec-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                  />
                </div>

                {recoveryStep === "confirm" && (
                  <>
                    <div>
                      <label htmlFor="rec-token" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                        Token de Recuperação (15 min)
                      </label>
                      <input
                        id="rec-token"
                        type="text"
                        required
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] px-3.5 py-2.5 font-mono text-sm text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="rec-newpass" className="mb-1.5 block text-xs font-semibold text-[#F8FAFC]">
                        Nova Senha (mínimo 8 caracteres)
                      </label>
                      <div className="relative">
                        <input
                          id="rec-newpass"
                          type={showNewPassword ? "text" : "password"}
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="min-h-[44px] w-full rounded-xl border border-[#334155] bg-[#0B1120] pl-3.5 pr-12 py-2.5 text-sm text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPassword((prev) => !prev)}
                          aria-label={showNewPassword ? "Ocultar nova senha" : "Ver nova senha"}
                          className="absolute right-1 top-1/2 -translate-y-1/2 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
                        >
                          {showNewPassword ? <EyeOff className="h-4 w-4 text-[#F59E0B]" /> : <Eye className="h-4 w-4 text-[#10B981]" />}
                        </button>
                      </div>
                    </div>
                  </>
                )}

                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#10B981] px-4 py-2.5 text-sm font-bold text-[#0B1120] hover:bg-[#34D399] disabled:opacity-50"
                  >
                    <KeyRound className="h-4 w-4" />
                    {recoveryStep === "request" ? "Solicitar Token Seguro" : "Confirmar Redefinição"}
                  </button>
                  {recoveryStep === "confirm" && (
                    <button
                      type="button"
                      onClick={() => setRecoveryStep("request")}
                      className="min-h-[44px] rounded-xl border border-[#334155] bg-[#0B1120] px-3 text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
                    >
                      Voltar
                    </button>
                  )}
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
