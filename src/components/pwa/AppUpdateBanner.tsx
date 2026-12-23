"use client";

import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { apiFetch } from "@/lib/client-api";

interface VersionInfo {
  available: boolean;
  latestVersionCode: number;
  latestVersionName: string | null;
  releaseNotes: string | null;
}

function getInstalledVersionCode(ua: string): number {
  const vcMatch = ua.match(/RachakondaAndroid\/vc=(\d+)/);
  if (vcMatch) return Number.parseInt(vcMatch[1], 10);
  if (ua.includes("RachakondaAndroid/2")) return 2;
  if (ua.includes("RachakondaAndroid/1")) return 1;
  return 0;
}

export function AppUpdateBanner() {
  const [update, setUpdate] = useState<VersionInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    if (!ua.includes("RachakondaAndroid/1")) return;
    const installedVc = getInstalledVersionCode(ua);
    if (installedVc <= 0) return;

    let active = true;
    apiFetch<VersionInfo>("/api/v1/android/version")
      .then((info) => {
        if (!active) return;
        if (info.available && info.latestVersionCode > installedVc) {
          setUpdate(info);
        }
      })
      .catch(() => null);

    return () => {
      active = false;
    };
  }, []);

  if (!update || dismissed) return null;

  return (
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400/60 bg-emerald-50 px-4 py-3 text-xs text-emerald-950 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-100"
    >
      <div className="min-w-0 flex-1">
        <div className="font-bold">
          App update available (v{update.latestVersionName ?? update.latestVersionCode})
        </div>
        {update.releaseNotes && (
          <p className="mt-0.5 text-[11px] opacity-85">{update.releaseNotes}</p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <a
          href="/api/v1/android/download"
          download
          className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
        >
          <Download className="h-3.5 w-3.5" />
          Update Now
        </a>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss update banner"
          className="rounded-lg p-1.5 opacity-70 hover:bg-emerald-900/10 hover:opacity-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
