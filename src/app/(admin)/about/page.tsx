"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Copy,
  Download,
  HelpCircle,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  AlertTriangle,
} from "lucide-react";
import { useAppVersionStatus } from "@/components/pwa/AppUpdateBanner";

const FAQS = [
  {
    q: "Why didn't my call duration record automatically?",
    a: "Your phone must allow both Call logs and Phone state permissions for Rachakonda CRM. On Android 13, 14, or 15, sideloaded apps can have Call logs blocked under Restricted Settings: open App Settings → tap ⋮ (top-right) → Allow restricted settings → Permissions → Call logs & Phone → Allow.",
  },
  {
    q: "Why is Talk Time shorter than the time I waited on the phone?",
    a: "We intentionally exclude ringing time and record only true connected talk time from Android's Call Log. If a student never picked up, talk time is 0s and must be saved as Not connected.",
  },
  {
    q: "What happens when a call is Not Connected?",
    a: "Marking No Answer, Busy, Switched Off, Not Reachable, or Out of Coverage moves the student to the Retry Backlog and advances to the next student automatically. An auto-retry is scheduled, and Team Leads / Admins can release not-connected students to other teams for retry.",
  },
  {
    q: "How do I get more student leads to call?",
    a: "Save call outcomes for all remaining untouched students in your queue first. Once your untouched count reaches 0, open My Day and request a new batch of 10 or 20 students.",
  },
  {
    q: "Does the CRM record call audio or read my personal calls?",
    a: "No. It never records audio, never uploads your personal call history, and only checks the outgoing work number you tapped Call on inside the Dialer within the call window.",
  },
  {
    q: "How do I update the Android app?",
    a: "When a newer version is released, you will see a banner at the top of the app and status below. From v0.3.0 onward, tapping Update Now downloads the APK inside the app — pull down the notification bar and tap it to install in-place without losing your login.",
  },
];

export default function AboutPage() {
  const { app, server, hasUpdate, checking, check } = useAppVersionStatus();
  const [copied, setCopied] = useState(false);
  const [downloadStarted, setDownloadStarted] = useState(false);

  const crmUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/crm/login`
      : "https://crm.rachakondasolutions.com/crm/login";

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(crmUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt("Copy this link and open it in Chrome:", crmUrl);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-10">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
          About &amp; Help
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          How Rachakonda CRM works, call permissions, app updates, and frequently asked questions.
        </p>
      </header>

      {/* App Version & Updates */}
      <section className="crm-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-emerald-600" />
            <h2 className="text-base font-bold">App Information &amp; Updates</h2>
          </div>
          {app.isNativeApp && (
            <button
              type="button"
              disabled={checking}
              onClick={() => void check()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-default)] px-3 text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
              Check for updates
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-4 text-xs sm:grid-cols-3">
          <div>
            <p className="text-[var(--text-secondary)]">Installed mode</p>
            <strong className="mt-0.5 block text-sm">
              {app.isNativeApp
                ? `Android App v${app.installedVersionName} (build ${app.installedVersionCode})`
                : "Web Browser"}
            </strong>
          </div>
          <div>
            <p className="text-[var(--text-secondary)]">Latest release</p>
            <strong className="mt-0.5 block text-sm">
              {server?.available
                ? `v${server.latestVersionName ?? server.latestVersionCode} (build ${server.latestVersionCode})`
                : app.isNativeApp
                  ? checking
                    ? "Checking…"
                    : "Unavailable"
                  : "Available in menu"}
            </strong>
          </div>
          <div>
            <p className="text-[var(--text-secondary)]">Status</p>
            <div className="mt-0.5">
              {!app.isNativeApp ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-900 dark:bg-blue-950/60 dark:text-blue-200">
                  Browser session
                </span>
              ) : hasUpdate ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                  Update available
                </span>
              ) : server?.available ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Up to date
                </span>
              ) : (
                <span className="text-[11px] text-[var(--text-muted)]">Checking…</span>
              )}
            </div>
          </div>
        </div>

        {hasUpdate && server?.releaseNotes && (
          <p className="text-xs text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">What&apos;s new:</strong> {server.releaseNotes}
          </p>
        )}

        {hasUpdate && !app.supportsInAppDownload && (
          <div className="space-y-2 rounded-xl border border-amber-300/70 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100">
            <p className="font-semibold">One-time update via Chrome</p>
            <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed">
              <li>Open <strong>Chrome</strong> on this phone.</li>
              <li>Open the CRM link below and sign in.</li>
              <li>Tap Menu (<strong>☰</strong>) → <strong>Download Android app</strong> and install.</li>
            </ol>
            <button
              type="button"
              onClick={copyLink}
              className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? "Link copied!" : "Copy CRM Link for Chrome"}
            </button>
          </div>
        )}

        {hasUpdate && app.supportsInAppDownload && (
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="/api/v1/android/download"
              download
              onClick={() => setDownloadStarted(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <Download className="h-4 w-4" />
              Update Now to v{server?.latestVersionName}
            </a>
            {downloadStarted && (
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                Download started — pull down your notification bar and tap to install.
              </span>
            )}
          </div>
        )}

        {/* Live Android Call Permission Check */}
        {app.isNativeApp && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] p-3.5 text-xs">
            <div className="flex items-start gap-2.5">
              {app.permsGranted === true ? (
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : app.permsGranted === false ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              ) : (
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              )}
              <div>
                <p className="font-semibold">
                  Call-Log &amp; Phone Permissions:{" "}
                  {app.permsGranted === true
                    ? "Granted"
                    : app.permsGranted === false
                      ? "Missing — required before calling"
                      : "Verified when you tap Call (update to v0.4.0 for live check)"}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  Required to capture exact outgoing talk duration (ringing excluded). Audio &amp; personal calls are never accessed.
                </p>
              </div>
            </div>
            {app.installedVersionCode >= 4 && app.permsGranted === false && (
              <a
                href="rscrm://open-permissions"
                className="inline-flex h-9 items-center rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Allow Permissions
              </a>
            )}
          </div>
        )}
      </section>

      {/* How the App Works */}
      <section className="crm-card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <PhoneCall className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-bold">How the App Works</h2>
        </div>
        <ol className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          {[
            {
              step: "1. Open your queue",
              desc: "Go to My Day or Dialer to see your next student or due callback.",
            },
            {
              step: "2. Call from the app",
              desc: "Tap the green Call button. Make sure Call logs & Phone permissions are allowed first.",
            },
            {
              step: "3. Automatic duration",
              desc: "When the call ends and you return to the app, start time, end time, and connected talk time fill automatically.",
            },
            {
              step: "4. Save result & follow up",
              desc: "Pick Connected / Not Connected, interest level, objections, notes, and callback time. Brochure emails go out automatically for interested students.",
            },
          ].map((item) => (
            <li
              key={item.step}
              className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3.5"
            >
              <strong className="block text-sm text-[var(--text-primary)]">{item.step}</strong>
              <p className="mt-1 leading-relaxed text-[var(--text-secondary)]">{item.desc}</p>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2 pt-1 text-xs">
          <Link href="/dialer" className="rounded-lg bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700">
            Open Dialer
          </Link>
          <Link href="/leads" className="rounded-lg border border-[var(--border-default)] px-3 py-2 font-semibold hover:bg-[var(--bg-subtle)]">
            Open My Leads
          </Link>
        </div>
      </section>

      {/* FAQ */}
      <section className="crm-card p-5 space-y-3">
        <div className="flex items-center gap-2">
          <HelpCircle className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-bold">Frequently Asked Questions</h2>
        </div>
        <div className="divide-y divide-[var(--border-default)]">
          {FAQS.map((item) => (
            <details key={item.q} className="group py-3">
              <summary className="cursor-pointer list-none text-sm font-semibold text-[var(--text-primary)] flex items-center justify-between gap-2">
                <span>{item.q}</span>
                <span className="text-xs text-[var(--text-muted)] group-open:rotate-45 transition-transform">+</span>
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <p className="text-center text-xs text-[var(--text-muted)]">
        Rachakonda Solutions Admissions CRM · EAPCET · NEET · POLYCET · Helpdesk: +91 9640333313
      </p>
    </div>
  );
}
