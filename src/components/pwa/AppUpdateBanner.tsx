"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Copy, Download, RefreshCw, Smartphone, X } from "lucide-react";
import { apiFetch } from "@/lib/client-api";

export interface AppVersionInfo {
  available: boolean;
  latestVersionCode: number;
  latestVersionName: string | null;
  releaseNotes: string | null;
}

export interface DetectedAppState {
  isNativeApp: boolean;
  installedVersionCode: number;
  installedVersionName: string;
  supportsInAppDownload: boolean;
}

export function detectAndroidApp(): DetectedAppState {
  if (typeof navigator === "undefined") {
    return {
      isNativeApp: false,
      installedVersionCode: 0,
      installedVersionName: "",
      supportsInAppDownload: false,
    };
  }
  const ua = navigator.userAgent;
  if (!ua.includes("RachakondaAndroid/1")) {
    return {
      isNativeApp: false,
      installedVersionCode: 0,
      installedVersionName: "",
      supportsInAppDownload: false,
    };
  }
  const vcMatch = ua.match(/RachakondaAndroid\/vc=(\d+)/);
  if (vcMatch) {
    const vc = Number.parseInt(vcMatch[1], 10);
    return {
      isNativeApp: true,
      installedVersionCode: vc,
      installedVersionName: vc === 3 ? "0.3.0" : `0.${vc}.0`,
      supportsInAppDownload: vc >= 3,
    };
  }
  if (ua.includes("RachakondaAndroid/2")) {
    return {
      isNativeApp: true,
      installedVersionCode: 2,
      installedVersionName: "0.2.0",
      supportsInAppDownload: false,
    };
  }
  return {
    isNativeApp: true,
    installedVersionCode: 1,
    installedVersionName: "0.1.0",
    supportsInAppDownload: false,
  };
}

function useAppVersionStatus() {
  const [app, setApp] = useState<DetectedAppState>({
    isNativeApp: false,
    installedVersionCode: 0,
    installedVersionName: "",
    supportsInAppDownload: false,
  });
  const [server, setServer] = useState<AppVersionInfo | null>(null);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    const detected = detectAndroidApp();
    setApp(detected);
    if (!detected.isNativeApp) return;
    setChecking(true);
    try {
      const info = await apiFetch<AppVersionInfo>("/api/v1/android/version");
      setServer(info);
    } catch {
      // ignore transient network failures
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  const hasUpdate = Boolean(
    app.isNativeApp &&
      server?.available &&
      server.latestVersionCode > app.installedVersionCode,
  );

  return { app, server, hasUpdate, checking, check };
}

function AppVersionDialog({
  open,
  onClose,
  app,
  server,
  hasUpdate,
  checking,
  onCheck,
}: {
  open: boolean;
  onClose: () => void;
  app: DetectedAppState;
  server: AppVersionInfo | null;
  hasUpdate: boolean;
  checking: boolean;
  onCheck: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [downloadStarted, setDownloadStarted] = useState(false);

  if (!open) return null;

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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-version-title"
        className="w-full max-w-sm rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 text-[var(--text-primary)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-emerald-600" />
            <h2 id="app-version-title" className="text-base font-bold">
              Android App Version
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close app version dialog"
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Installed on this phone</span>
            <strong className="tabular-nums">
              v{app.installedVersionName} (build {app.installedVersionCode})
            </strong>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">Latest available</span>
            <strong className="tabular-nums">
              {server?.available
                ? `v${server.latestVersionName ?? server.latestVersionCode} (build ${server.latestVersionCode})`
                : checking
                  ? "Checking…"
                  : "—"}
            </strong>
          </div>
          <div className="flex items-center justify-between border-t border-[var(--border-default)] pt-2">
            <span className="text-[var(--text-secondary)]">Status</span>
            {hasUpdate ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
                Update available
              </span>
            ) : server?.available ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                <CheckCircle2 className="h-3 w-3" />
                Up to date
              </span>
            ) : (
              <span className="text-[11px] text-[var(--text-muted)]">Checking…</span>
            )}
          </div>
        </div>

        {hasUpdate && server?.releaseNotes && (
          <p className="mt-3 text-xs text-[var(--text-secondary)]">{server.releaseNotes}</p>
        )}

        {hasUpdate && !app.supportsInAppDownload && (
          <div className="mt-3 space-y-2 rounded-xl border border-amber-300/70 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100">
            <p className="font-semibold">One-time update via Chrome</p>
            <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed">
              <li>Open <strong>Chrome</strong> on this phone.</li>
              <li>Paste &amp; open the CRM link below and sign in.</li>
              <li>Tap Menu (<strong>☰</strong>) → <strong>Download Android app</strong> and install.</li>
            </ol>
            <p className="text-[10px] opacity-85">
              Your login &amp; data stay safe. After v0.3.0, future updates download directly inside the app.
            </p>
            <button
              type="button"
              onClick={copyLink}
              className="mt-1 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-amber-600 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? "Link copied — open Chrome!" : "Copy CRM Link for Chrome"}
            </button>
          </div>
        )}

        {hasUpdate && app.supportsInAppDownload && (
          <div className="mt-3 space-y-2">
            <a
              href="/api/v1/android/download"
              download
              onClick={() => setDownloadStarted(true)}
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <Download className="h-4 w-4" />
              Update Now to v{server?.latestVersionName}
            </a>
            {downloadStarted && (
              <p className="text-center text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                Download started — pull down your notification bar and tap the APK to install.
              </p>
            )}
          </div>
        )}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            disabled={checking}
            onClick={onCheck}
            className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] text-xs font-semibold hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
            Check again
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white dark:bg-slate-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppVersionSidebarButton() {
  const { app, server, hasUpdate, checking, check } = useAppVersionStatus();
  const [open, setOpen] = useState(false);

  if (!app.isNativeApp) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void check();
        }}
        className={`mb-2 flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
          hasUpdate
            ? "border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
            : "border-slate-700/80 bg-slate-900/60 text-slate-300 hover:bg-slate-800"
        }`}
      >
        <span className="inline-flex items-center gap-1.5">
          <Smartphone className="h-3.5 w-3.5" />
          App v{app.installedVersionName}
        </span>
        <span className="text-[10px] font-bold">
          {hasUpdate ? "Update →" : server?.available ? "Up to date" : "Check"}
        </span>
      </button>
      <AppVersionDialog
        open={open}
        onClose={() => setOpen(false)}
        app={app}
        server={server}
        hasUpdate={hasUpdate}
        checking={checking}
        onCheck={() => void check()}
      />
    </>
  );
}

export function AppUpdateBanner() {
  const { app, server, hasUpdate, checking, check } = useAppVersionStatus();
  const [dismissed, setDismissed] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloadStarted, setDownloadStarted] = useState(false);

  if (!hasUpdate || !server) return null;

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
    <>
      {!dismissed && (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/70 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100"
        >
          <div className="min-w-0 flex-1">
            <div className="font-bold">
              App update available: v{server.latestVersionName ?? server.latestVersionCode}
              <span className="ml-1.5 font-normal opacity-75">
                (installed v{app.installedVersionName})
              </span>
            </div>
            {app.supportsInAppDownload ? (
              <p className="mt-0.5 text-[11px] opacity-85">
                {downloadStarted
                  ? "Download started — pull down your notification bar and tap the APK to install."
                  : server.releaseNotes}
              </p>
            ) : (
              <p className="mt-0.5 text-[11px] opacity-85">
                One-time install via <strong>Chrome</strong> (future updates work directly inside the app).
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {app.supportsInAppDownload ? (
              <a
                href="/api/v1/android/download"
                download
                onClick={() => setDownloadStarted(true)}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Download className="h-3.5 w-3.5" />
                Update Now
              </a>
            ) : (
              <>
                <button
                  type="button"
                  onClick={copyLink}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copied ? "Copied!" : "Copy Link"}
                </button>
                <button
                  type="button"
                  onClick={() => setDialogOpen(true)}
                  className="inline-flex h-9 items-center rounded-lg border border-amber-500/60 bg-white px-2.5 text-xs font-semibold text-amber-900 dark:bg-slate-900 dark:text-amber-100"
                >
                  Steps
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setDismissed(true)}
              aria-label="Dismiss update banner"
              title="You can still check anytime in Menu → App version"
              className="rounded-lg p-1.5 opacity-70 hover:bg-amber-900/10 hover:opacity-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
      <AppVersionDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        app={app}
        server={server}
        hasUpdate={hasUpdate}
        checking={checking}
        onCheck={() => void check()}
      />
    </>
  );
}
