"use client";
import { PwaInstaller } from "@/components/pwa/PwaInstaller";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Moon,
  PhoneCall,
  ShieldCheck,
  Smartphone,
  Sun,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { useUi } from "@/components/providers/UiProvider";

export default function LoginPage() {
  const router = useRouter();
  const { theme, toggleTheme, showToast } = useUi();

  const [mode, setMode] = useState<"login" | "reset">("login");
  const [email, setEmail] = useState("");
  const [rememberEmail, setRememberEmail] = useState(true);
  const [password, setPassword] = useState("");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("rc_crm_saved_email");
      if (saved) setEmail(saved);
    } catch {}
    const isLoggedOut = new URLSearchParams(window.location.search).get("logged_out") === "true";
    if (!isLoggedOut) {
      fetch("/api/v1/auth/refresh", { method: "POST", credentials: "include" })
        .then((res) => {
          if (res.ok) window.location.replace("/");
        })
        .catch(() => null);
    }
  }, []);
  const [showPassword, setShowPassword] = useState(false);

  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [otherDevicePrompt, setOtherDevicePrompt] = useState<{
    message: string;
    deviceName: string;
  } | null>(null);

  const getDeviceId = () => {
    if (typeof window === "undefined") return undefined;
    let id = window.localStorage.getItem("rc_crm_device_id");
    if (!id) {
      id = crypto.randomUUID();
      window.localStorage.setItem("rc_crm_device_id", id);
    }
    return id;
  };

  const performLogin = async (forceReplace = false) => {
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        user: { name?: string; role: string; mustChangePassword: boolean };
      }>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email,
          password,
          clientType: "web",
          deviceId: getDeviceId(),
          deviceName: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 80) : "Browser",
          forceReplace,
        }),
      });

      setOtherDevicePrompt(null);
      try {
        if (rememberEmail && email.trim()) window.localStorage.setItem("rc_crm_saved_email", email.trim());
        else window.localStorage.removeItem("rc_crm_saved_email");
      } catch {}
      showToast({
        title: "Signed in successfully",
        description: res.user.mustChangePassword
          ? "Please update your temporary password to continue."
          : `Welcome back${res.user.name ? `, ${res.user.name}` : ""}.`,
        tone: "success",
      });

      if (res.user.mustChangePassword) {
        router.push("/change-password");
      } else if (res.user.role === "TELECALLER") {
        router.push("/workspace");
      } else if (res.user.role === "SUPERVISOR") {
        router.push("/team-lead");
      } else if (res.user.role === "SUPER_ADMIN" || res.user.role === "ADMIN") {
        router.push("/command");
      } else {
        router.push("/overview");
      }
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError && err.code === "SESSION_ACTIVE_OTHER_DEVICE") {
        setOtherDevicePrompt({
          message: err.message,
          deviceName: "Another browser / phone",
        });
        return;
      }
      const msg = err instanceof ApiError ? err.message : "Unable to sign in";
      setError(msg);
      showToast({ title: "Sign-in failed", description: msg, tone: "error" });
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin(false);
  };

  const handleResetWithToken = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      await apiFetch("/api/v1/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      const msg = "Password updated. You can now sign in with your new password.";
      setSuccess(msg);
      showToast({ title: "Password updated", description: msg, tone: "success" });
      setMode("login");
      setResetToken("");
      setNewPassword("");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Unable to reset password";
      setError(msg);
      showToast({ title: "Reset failed", description: msg, tone: "error" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen grid-cols-1 bg-[var(--bg-canvas)] text-[var(--text-primary)] lg:grid-cols-12">
      {/* Left Enterprise SaaS Showcase Panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-slate-950 p-10 text-white lg:col-span-6 lg:flex xl:p-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.35) 1px, transparent 0)",
            backgroundSize: "24px 24px",
          }}
        />

        <div className="relative z-10">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-sm font-bold text-white shadow-sm">
                RC
              </div>
              <div>
                <div className="text-base font-bold tracking-tight">Rachakonda CRM</div>
                <div className="text-xs text-slate-400">
                  Student Acquisition & Telecalling Command Centre
                </div>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              PostgreSQL + RBAC Active
            </span>
          </div>

          <h2 className="mt-10 max-w-xl text-3xl font-bold leading-tight tracking-tight text-white">
            One central CRM for student acquisition, live telecalling operations, and admission analytics.
          </h2>
          <p className="mt-3 max-w-lg text-sm leading-relaxed text-slate-300">
            Designed for NEET, EAPCET, JEE, and ECET admission teams—combining supervisor live monitoring, 7×24 calling heatmaps, and an installable telecaller PWA.
          </p>

          {/* SaaS Module Preview Grid */}
          <div className="mt-8 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <ShowcaseCard
              icon={Activity}
              badge="Live Ops"
              title="Real-Time Telecalling Monitor"
              desc="Live agent state, active calls, break adherence, and queue backlog."
            />
            <ShowcaseCard
              icon={BarChart3}
              badge="Analytics"
              title="8-Stage Funnel & 7×24 Heatmap"
              desc="Day-wise calling trends, repeat-call yield, and SLA tracking."
            />
            <ShowcaseCard
              icon={PhoneCall}
              badge="Workflow"
              title="Dual-Axis Call Dispositions"
              desc="Separates connectivity outcomes from true student & parent interest."
            />
            <ShowcaseCard
              icon={Smartphone}
              badge="Mobile PWA"
              title="Installable Agent Workspace"
              desc="Dialer queues, follow-ups, and lead requests without APK sideloading."
            />
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/90 pt-5 text-xs text-slate-400">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>Role-Based Phone Masking · DNC Suppression Enforced</span>
          </div>
          <Link
            href="/enquiry"
            className="font-medium text-blue-400 transition-colors hover:text-blue-300"
          >
            Public Student Enquiry Form →
          </Link>
        </div>
      </div>

      {/* Right Authentication Workspace */}
      <div className="relative flex flex-col justify-between px-4 py-8 sm:px-8 lg:col-span-6 lg:py-10">
        {/* Top utility row (Mobile brand + Theme toggle) */}
        <div className="mx-auto flex w-full max-w-md items-center justify-between">
          <div className="flex items-center gap-2.5 lg:invisible">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-xs font-bold text-white">
              RC
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">Rachakonda CRM</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Admissions & Telecalling</div>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            aria-label="Toggle Light/Dark theme"
          >
            {theme === "dark" ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" />
                Light
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-slate-600" />
                Dark
              </>
            )}
          </button>
        </div>

        {/* Center Sign-In Card */}
        <div className="mx-auto my-auto w-full max-w-md py-6">
          <div className="crm-card p-7 sm:p-8">
            <div className="mb-6">
              <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Sign in to Rachakonda CRM
              </h1>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Use the staff account provided by your administrator.
              </p>
              <div className="mt-3"><PwaInstaller /></div>
            </div>

            <div className="mb-6 flex rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError(null);
                }}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-all ${
                  mode === "login"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Staff Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("reset");
                  setError(null);
                }}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-all ${
                  mode === "reset"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                }`}
              >
                Use Reset Token
              </button>
            </div>

            {error && (
              <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
                {error}
              </div>
            )}
            {success && (
              <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                {success}
              </div>
            )}

            {mode === "login" ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    htmlFor="email"
                  >
                    Email or username
                  </label>
                  <input
                    id="email"
                    type="text"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@rachakondasolutions.com"
                    className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-blue-900/40"
                  />
                </div>

                <div>
                  <label
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    htmlFor="password"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white pr-10 pl-3.5 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-blue-900/40"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 select-none">
                  <input
                    type="checkbox"
                    checked={rememberEmail}
                    onChange={(e) => setRememberEmail(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Remember my email (stays signed in until you sign out)</span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
                >
                  <Lock className="h-4 w-4" />
                  {loading ? "Signing in..." : "Sign in"}
                </button>

                <p className="pt-1 text-center text-xs text-slate-500 dark:text-slate-400">
                  Forgot your password? Ask your Admin for a temporary password or one-time reset token.
                </p>
              </form>
            ) : (
              <form onSubmit={handleResetWithToken} className="space-y-4">
                <div>
                  <label
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    htmlFor="token"
                  >
                    Admin-Issued Reset Token
                  </label>
                  <input
                    id="token"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste one-time reset token"
                    className="mono-code h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-blue-900/40"
                  />
                </div>

                <div>
                  <label
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    htmlFor="newPassword"
                  >
                    New Password
                  </label>
                  <div className="relative">
                    <input
                      id="newPassword"
                      type={showNewPassword ? "text" : "password"}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 8 chars, upper, lower, digit/symbol"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white pr-10 pl-3.5 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-blue-900/40"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                      className="absolute top-1/2 right-3 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 select-none">
                  <input
                    type="checkbox"
                    checked={rememberEmail}
                    onChange={(e) => setRememberEmail(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Remember my email (stays signed in until you sign out)</span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
                >
                  <KeyRound className="h-4 w-4" />
                  {loading ? "Updating..." : "Set new password"}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Footer links */}
        <div className="mx-auto flex w-full max-w-md items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>Rachakonda Solutions · Admissions CRM</span>
          <Link href="/enquiry" className="font-medium text-blue-600 hover:underline dark:text-blue-400">
            Student Enquiry Form
          </Link>
        </div>

        {/* NeoDove-style Single-Device Login Guard Modal */}
        {otherDevicePrompt && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]">
            <div className="crm-card w-full max-w-sm space-y-4 p-6 shadow-xl">
              <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
                <Smartphone className="h-5 w-5" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Already Logged In Elsewhere
                </h2>
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {otherDevicePrompt.message}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setOtherDevicePrompt(null)}
                  className="h-10 flex-1 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => performLogin(true)}
                  className="h-10 flex-1 rounded-xl bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {loading ? "Switching…" : "Continue Here"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ShowcaseCard({
  icon: Icon,
  badge,
  title,
  desc,
}: {
  icon: React.ComponentType<{ className?: string }>;
  badge: string;
  title: string;
  desc: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/75 p-4 transition hover:border-slate-700">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="rounded-lg bg-slate-800 p-1.5 text-blue-400">
          <Icon className="h-4 w-4" />
        </div>
        <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
          {badge}
        </span>
      </div>
      <div className="text-xs font-semibold text-white">{title}</div>
      <div className="mt-1 text-[11px] leading-relaxed text-slate-400">{desc}</div>
    </div>
  );
}
