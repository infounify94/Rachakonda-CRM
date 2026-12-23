"use client";

import React, { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function PwaInstaller() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const help = useRef<HTMLDialogElement>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    if (navigator.userAgent.includes("RachakondaAndroid/1")) {setInstalled(true);return;}
    const standalone = window.matchMedia("(display-mode: standalone)");
    const check = () => setInstalled(standalone.matches || !!(navigator as Navigator & {standalone?: boolean}).standalone);
    const done = () => setInstalled(true);
    check();
    standalone.addEventListener("change", check);
    window.addEventListener("appinstalled", done);


    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => null);
    }

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener("beforeinstallprompt", handler);
    return () => {
      standalone.removeEventListener("change", check);
      window.removeEventListener("appinstalled", done);
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);

  if (installed) return null;

  async function install() {
    if (!deferredPrompt) return help.current?.showModal();
    setDeferredPrompt(null);
    try {
      await deferredPrompt.prompt();
      if ((await deferredPrompt.userChoice).outcome === "accepted") setInstalled(true);
    } catch {
      help.current?.showModal();
    }
  }

  return <>
    <button type="button" onClick={install} className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100">
      <Download className="size-4" /> Install app
    </button>
    <dialog ref={help} aria-labelledby="install-title" className="fixed inset-0 m-auto w-[90vw] max-w-sm rounded-2xl bg-[var(--bg-surface)] p-6 text-left text-sm text-[var(--text-primary)] shadow-xl backdrop:bg-slate-950/50">
      <h2 id="install-title" className="text-lg font-semibold">Install Rachakonda CRM</h2>
      <p className="mt-3">Open your organisation’s HTTPS CRM link on your phone. The local preview on your computer only works on that computer.</p>
      <p className="mt-4"><strong>Android</strong> · In Chrome, tap ⋮ → Add to Home screen → Install.</p>
      <p className="mt-3"><strong>iPhone</strong> · In Safari, tap Share → Add to Home Screen → Add.</p>
      <p className="mt-4 text-xs">Sign in with your usual account. You need internet access to save calls and admissions.</p>
      <button type="button" onClick={() => help.current?.close()} className="mt-5 w-full rounded-lg bg-blue-700 py-3 font-medium text-white">Got it</button>
    </dialog>
  </>;
}
