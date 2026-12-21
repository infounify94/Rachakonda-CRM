"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  ClipboardList,
  Copy,
  ExternalLink,
  FileText,
  Mail,
  MessageSquare,
  ShieldAlert,
} from "lucide-react";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";

export default function CommunicationsHubPage() {
  const { showToast } = useUi();
  const [origin, setOrigin] = useState("");
  const [utmSource, setUtmSource] = useState("whatsapp");
  const [utmMedium, setUtmMedium] = useState("counsellor_share");
  const [utmCampaign, setUtmCampaign] = useState("NEET-2027-Summer");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const generatedLink = useMemo(() => {
    const params = new URLSearchParams();
    if (utmSource.trim()) params.set("utm_source", utmSource.trim());
    if (utmMedium.trim()) params.set("utm_medium", utmMedium.trim());
    if (utmCampaign.trim()) params.set("utm_campaign", utmCampaign.trim());
    return `${origin}/enquiry?${params.toString()}`;
  }, [origin, utmSource, utmMedium, utmCampaign]);

  const copyLink = async () => {
    await navigator.clipboard.writeText(generatedLink);
    setCopied(true);
    showToast({ title: "Copied campaign-tracked enquiry link", tone: "success" });
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Communication & Survey Readiness Hub
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Transparent integration status for WhatsApp Business Cloud API, Email, Templates, and live UTM Enquiry Links
          </p>
        </div>
        <Link
          href="/settings"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          Integration Settings
        </Link>
      </div>

      {/* Live Working Tool: Verified Public Enquiry & UTM Link Generator */}
      <div className="crm-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Live Student Enquiry & Survey Link Builder
            </h2>
          </div>
          <Badge tone="success">Active Now (/enquiry)</Badge>
        </div>
        <p className="mb-4 text-xs text-slate-600 dark:text-slate-400">
          Every submission from your public enquiry form automatically deduplicates phone numbers, calculates a rule-based lead score, records consent flags, and feeds attribution in{" "}
          <Link href="/marketing" className="font-semibold text-blue-600 hover:underline">
            Campaigns & Attribution
          </Link>
          .
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              utm_source
            </label>
            <input
              value={utmSource}
              onChange={(e) => setUtmSource(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              utm_medium
            </label>
            <input
              value={utmMedium}
              onChange={(e) => setUtmMedium(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              utm_campaign
            </label>
            <input
              value={utmCampaign}
              onChange={(e) => setUtmCampaign(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
          <code className="mono-code flex-1 truncate text-xs text-slate-800 dark:text-slate-200">
            {generatedLink}
          </code>
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy Link"}
          </button>
          <a
            href={generatedLink || "/enquiry"}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            Preview <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Phase 5 Deferred Integration Status Cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <ReadinessCard
          icon={MessageSquare}
          title="WhatsApp Business Cloud API"
          status="Unconfigured — Phase 5"
          description="Shared team inbox, 24h customer-service window enforcement, approved brochure templates, and inbound delivery/read webhooks. Unofficial WhatsApp scraping is intentionally blocked."
          prerequisites={[
            "Verified Meta Business Manager & WABA ID",
            "Approved coaching brochure & counselling templates",
            "Consent enforcement (allow_whatsapp + is_dnc)",
          ]}
        />
        <ReadinessCard
          icon={Mail}
          title="Email Centre & Gmail OAuth"
          status="Unconfigured — Phase 5"
          description="Separates 1:1 agent follow-up mail (Gmail OAuth) from automated transactional confirmations and brochure dispatch (SPF/DKIM authenticated provider)."
          prerequisites={[
            "Google Workspace OAuth Client credentials",
            "Authenticated transactional sender domain",
            "Unsubscribe & bounce suppression webhook",
          ]}
        />
        <ReadinessCard
          icon={FileText}
          title="Templates & Dynamic Survey Builder"
          status="Planned — Phase 5"
          description="Per-exam customizable student questionnaires (NEET, EAPCET, JEE, ECET) writing structured JSON answers directly onto each student's lead timeline."
          prerequisites={[
            "Public /enquiry form currently handles core intake",
            "Custom field survey builder scheduled for Phase 5",
          ]}
        />
      </div>
    </div>
  );
}

function ReadinessCard({
  icon: Icon,
  title,
  status,
  description,
  prerequisites,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  status: string;
  description: string;
  prerequisites: string[];
}) {
  return (
    <div className="crm-card flex flex-col justify-between p-5">
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Icon className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          </div>
          <Badge tone="warning">
            <ShieldAlert className="h-3 w-3" /> {status}
          </Badge>
        </div>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">{description}</p>
        <ul className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
          {prerequisites.map((item) => (
            <li key={item}>• {item}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
