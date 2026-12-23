"use client";

import { useEffect, useState } from "react";
import { Lock, Mail, ArrowRight, CheckCircle2, Globe } from "lucide-react";
import Link from "next/link";
import "./login.css";

export default function Login({ isLoggedOut, staff }: { isLoggedOut: boolean; staff: boolean }) {
  const [email, setEmail] = useState("");
  const [rememberEmail, setRememberEmail] = useState(true);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("rc_crm_saved_email");
      if (saved) setEmail(saved);
    } catch {}
    // Silently refresh valid 14-day refresh session unless user explicitly signed out
    if (staff && !isLoggedOut) {
      fetch("/api/v1/auth/refresh", { method: "POST", credentials: "include" })
        .then((res) => {
          if (res.ok) window.location.replace("/");
        })
        .catch(() => null);
    }
  }, [staff, isLoggedOut]);

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      let deviceId = localStorage.getItem("rc_crm_device_id");
      if (staff && !deviceId) {
        deviceId = crypto.randomUUID();
        localStorage.setItem("rc_crm_device_id", deviceId);
      }
      const result = await fetch(staff ? "/api/v1/auth/login" : "/api/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, ...(staff ? { deviceId, clientType: "web" } : {}) }),
      });
      if (result.ok) {
        try {
          if (rememberEmail && email.trim()) localStorage.setItem("rc_crm_saved_email", email.trim());
          else localStorage.removeItem("rc_crm_saved_email");
        } catch {}
        window.location.replace(staff ? "/" : "/crm");
        return;
      }
      const problem = await result.json();
      if (problem.error === "SESSION_ACTIVE_OTHER_DEVICE") {
        window.location.assign("/login");
        return;
      }
      setError(problem.message || "Unable to sign in.");
    } catch {
      setError("Unable to reach CRM. Please try again.");
    }
    setLoading(false);
  }

  return (
    <div className="rs-login min-h-screen text-slate-900 bg-slate-50 flex flex-col justify-center pt-24 pb-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
      {/* Top Navbar linking back to main site */}
      <div className="absolute top-4 left-4 right-4 sm:top-6 sm:left-8 sm:right-8 flex items-center justify-between z-20">
        <Link href="https://rachakondasolutions.com/" className="flex items-center gap-2 group">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold group-hover:scale-105 transition-transform">
            R
          </div>
          <span className="text-base font-extrabold text-slate-900 tracking-tight">
            Solutions<span className="text-blue-600">.</span>
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href="https://rachakondasolutions.com/"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-blue-700 bg-white hover:bg-slate-50 px-3.5 py-1.5 rounded-xl border border-slate-200 shadow-2xs transition-all"
          >
            <Globe className="w-3.5 h-3.5 text-blue-600" />
            <span>← Back to Website</span>
          </Link>
        </div>
      </div>

      {/* Background decoration */}
      <div className="absolute top-0 left-0 w-full h-full overflow-hidden z-0 pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-600/10 rounded-full blur-3xl"></div>
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-amber-500/10 rounded-full blur-3xl"></div>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md relative z-10">
        <Link href="https://rachakondasolutions.com/" className="flex justify-center mb-6">
          <h2 className="text-3xl font-bold text-slate-900 tracking-tight">
            Rachakonda <span className="text-amber-500">CRM</span>
          </h2>
        </Link>
        <h2 className="mt-2 text-center text-2xl font-bold tracking-tight text-slate-900">
          Welcome Back
        </h2>
        <p className="mt-2 text-center text-sm text-slate-600">
          Sign in to manage your leads and performance
        </p>
      </div>

      <div className="mt-8 sm:mx-auto w-full sm:max-w-md relative z-10">
        <div 
          className="rs-login-card bg-white py-8 px-6 shadow-xl shadow-slate-200/50 rounded-3xl sm:px-10 border border-slate-100"
        >
          {isLoggedOut && (
            <div className="mb-6 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl p-4 flex items-center justify-between text-xs font-bold shadow-2xs">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                Signed out successfully from CRM.
              </span>
              <Link href="https://rachakondasolutions.com/" className="text-blue-700 hover:underline">Go to Website →</Link>
            </div>
          )}

          <form className="space-y-6" onSubmit={handleLogin}>
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700">
                {staff ? "Email or username" : "Email address"}
              </label>
              <div className="mt-2 relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Mail className="h-5 w-5 text-slate-400" />
                </div>
                <input
                  id="email"
                  name="email"
                  type={staff ? "text" : "email"}
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="block w-full text-slate-900 pl-10 pr-3 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 sm:text-sm transition-all bg-slate-50 focus:bg-white outline-none"
                  placeholder="admin@rachakondasolutions.com"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                Password
              </label>
              <div className="mt-2 relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Lock className="h-5 w-5 text-slate-400" />
                </div>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="block w-full text-slate-900 pl-10 pr-3 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 sm:text-sm transition-all bg-slate-50 focus:bg-white outline-none"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600 select-none">
              <input
                type="checkbox"
                checked={rememberEmail}
                onChange={(e) => setRememberEmail(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Remember my email on this device (stay signed in up to 14 days unless you sign out)</span>
            </label>

            {error && (
              <div role="alert" className="text-red-500 text-sm bg-red-50 p-3 rounded-lg border border-red-100">
                {error}
              </div>
            )}

            <div>
              <button
                type="submit"
                disabled={loading}
                className="w-full flex justify-center items-center py-3 px-4 border border-transparent rounded-xl shadow-sm text-sm font-medium text-white bg-blue-900 hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-900 transition-all disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {loading ? 'Signing in...' : 'Sign in'}
                {!loading && <ArrowRight className="ml-2 w-4 h-4" />}
              </button>
            </div>
          </form>
        </div>

        <div className="mt-6 flex flex-col items-center gap-2 text-center">
          <Link
            href="https://rachakondasolutions.com/"
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-blue-700 bg-white/90 hover:bg-white px-4 py-2.5 rounded-xl border border-slate-200/90 shadow-2xs transition-all"
          >
            <Globe className="w-3.5 h-3.5 text-blue-600" />
            <span>Return to Rachakonda Solutions Homepage</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
