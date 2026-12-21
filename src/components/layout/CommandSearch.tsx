"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Search, User, X } from "lucide-react";
import { apiFetch } from "@/lib/client-api";

interface SearchLeadResult {
  id: string;
  leadCode: string;
  studentName: string;
  primaryPhoneDisplay: string;
  stage: string;
  course: { code: string } | null;
}

const QUICK_ROUTES = [
  { label: "Executive Dashboard", href: "/overview" },
  { label: "Team activity", href: "/live" },
  { label: "All Students & Pipeline", href: "/leads" },
  { label: "Mobile call list", href: "/dialer" },
  { label: "Agent Performance", href: "/agents" },
  { label: "Advanced Analytics & Heatmaps", href: "/analytics" },
  { label: "Follow-up Manager", href: "/follow-ups" },
  { label: "Bulk CSV / XLSX Import", href: "/imports" },
];

export function CommandSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchLeadResult[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      setSearching(true);
      apiFetch<{ items: SearchLeadResult[] }>(
        `/api/v1/leads?q=${encodeURIComponent(query.trim())}&pageSize=6`,
      )
        .then((res) => setResults(res.items))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 200);
    return () => clearTimeout(timer);
  }, [open, query]);

  const navigate = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  const filteredRoutes = QUICK_ROUTES.filter((r) =>
    r.label.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
      >
        <Search className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Search students, phone, screens...</span>
        <span className="sm:hidden">Search</span>
        <kbd className="hidden rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-muted)] md:inline">
          Ctrl K
        </kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 px-4 pt-20 backdrop-blur-[1px]"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-[var(--border-default)] px-4 py-3">
              <Search className="h-4 w-4 text-[var(--text-muted)]" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type student name, +91 phone, lead ID, or page..."
                className="w-full bg-transparent text-sm text-[var(--text-primary)] outline-none"
              />
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label="Close search"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2">
              {query.trim().length >= 2 && (
                <div className="mb-2">
                  <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-muted)]">
                    {searching ? "Searching students..." : "Matching Students"}
                  </div>
                  {results.length === 0 && !searching ? (
                    <div className="px-2.5 py-2 text-xs text-[var(--text-muted)]">
                      No matching students found.
                    </div>
                  ) : (
                    results.map((lead) => (
                      <button
                        key={lead.id}
                        type="button"
                        onClick={() => navigate(`/leads/${lead.id}`)}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-[var(--bg-subtle)]"
                      >
                        <div className="flex items-center gap-2.5">
                          <User className="h-3.5 w-3.5 text-blue-600" />
                          <div>
                            <div className="font-semibold text-[var(--text-primary)]">
                              {lead.studentName}
                            </div>
                            <div className="mono-code text-[11px] text-[var(--text-muted)]">
                              {lead.primaryPhoneDisplay} · {lead.leadCode}
                            </div>
                          </div>
                        </div>
                        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                          {lead.course?.code ?? lead.stage}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}

              <div>
                <div className="px-2.5 py-1 text-[11px] font-semibold text-[var(--text-muted)]">
                  Navigate to Screen
                </div>
                {filteredRoutes.map((r) => (
                  <button
                    key={r.href}
                    type="button"
                    onClick={() => navigate(r.href)}
                    className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    <span>{r.label}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
