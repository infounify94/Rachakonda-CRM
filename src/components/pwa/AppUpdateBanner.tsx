"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Copy, Download, X } from "lucide-react";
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
  permsGranted: boolean | null;
}

export function detectAndroidApp(): DetectedAppState {
  if (typeof navigator === "undefined") {
    return {
      isNativeApp: false,
      installedVersionCode: 0,
      installedVersionName: "",
      supportsInAppDownload: false,
      permsGranted: null,
    };
  }
  const ua = navigator.userAgent;
  if (!ua.includes("RachakondaAndroid/1")) {
    return {
      isNativeApp: false,
      installedVersionCode: 0,
      installedVersionName: "",
      supportsInAppDownload: false,
      permsGranted: null,
    };
  }
  const permsGranted = ua.includes("RachakondaAndroid/perms=ok")
    ? true
    : ua.includes("RachakondaAndroid/perms=missing")
      ? false
      : null;

  const vcMatch = ua.match(/RachakondaAndroid\/vc=(\d+)/);
  if (vcMatch) {
    const vc = Number.parseInt(vcMatch[1], 10);
    return {
      isNativeApp: true,
      installedVersionCode: vc,
      installedVersionName: vc === 5 ? "0.5.0" : vc === 4 ? "0.4.0" : vc === 3 ? "0.3.0" : `0.${vc}.0`,
      supportsInAppDownload: vc >= 3,
      permsGranted,
    };
  }
  if (ua.includes("RachakondaAndroid/2")) {
    return {
      isNativeApp: true,
      installedVersionCode: 2,
      installedVersionName: "0.2.0",
      supportsInAppDownload: false,
      permsGranted,
    };
  }
  return {
    isNativeApp: true,
    installedVersionCode: 1,
    installedVersionName: "0.1.0",
    supportsInAppDownload: false,
    permsGranted,
  };
}

export function useAppVersionStatus() {
  const [app, setApp] = useState<DetectedAppState>({
    isNativeApp: false,
    installedVersionCode: 0,
    installedVersionName: "",
    supportsInAppDownload: false,
    permsGranted: null,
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
      // ignore transient errors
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

export function AppUpdateBanner() {
  const { app, server, hasUpdate } = useAppVersionStatus();
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloadStarted, setDownloadStarted] = useState(false);

  if (!hasUpdate || !server || dismissed) return null;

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
      role="status"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/70 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100"
    >
      <div className="min-w-0 flex-1">
        <div className="font-bold">
          App update available: v{server.latestVersionName ?? server.latestVersionCode}
        </div>
        {app.supportsInAppDownload ? (
          <p className="mt-0.5 text-[11px] opacity-85">
            {downloadStarted
              ? "Download started — pull down your notification bar and tap the APK to install."
              : server.releaseNotes}
          </p>
        ) : (
          <p className="mt-0.5 text-[11px] opacity-85">
            One-time install via <strong>Chrome</strong> (future updates work inside the app).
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
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
          >
            <Copy className="h-3.5 w-3.5" />
            {copied ? "Copied!" : "Copy Link"}
          </button>
        )}
        <Link
          href="/about"
          className="inline-flex h-9 items-center rounded-lg border border-amber-500/60 bg-white px-2.5 text-xs font-semibold text-amber-900 dark:bg-slate-900 dark:text-amber-100"
        >
          About &amp; Help
        </Link>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss update banner"
          title="Check anytime under Menu → About & Help"
          className="rounded-lg p-1.5 opacity-70 hover:bg-amber-900/10 hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
