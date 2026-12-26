"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import Performance from "@/components/Performance";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { UserRole } from "@prisma/client";
import {
  Activity,
  BarChart3,
  Building2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileSpreadsheet,
  FileDown,
  Flame,
  GitBranch,
  Headphones,
  IndianRupee,
  Info,
  KeyRound,
  LayoutDashboard,
  LineChart,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  PhoneCall,
  Settings,
  Sun,
  Users,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import { ROLE_LABELS } from "@/lib/crm-constants";
import { Badge } from "@/components/ui/Badge";
import { PwaInstaller } from "@/components/pwa/PwaInstaller";
import { AppUpdateBanner, useAppVersionStatus } from "@/components/pwa/AppUpdateBanner";
import { CommandSearch } from "@/components/layout/CommandSearch";
import { useUi } from "@/components/providers/UiProvider";

export interface ShellActor {
  single?: boolean;
  androidRelease?: boolean;
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

function getNavGroupsForRole(role: UserRole): NavGroup[] {
  const item = (href: string, label: string, icon: NavItem["icon"]) => ({ href, label, icon });
  const group = (title: string, ...items: NavItem[]) => ({title, items});
  const leads = item("/leads", "Students", Users);
  const follow = item("/follow-ups", "Callbacks", CalendarClock);
  const urgent = item("/urgent", "Priority leads", Flame);
  const register = item("/admissions", "Admissions", Building2);
  const visits = item("/visits", "Visits", Building2);
  const fees = item("/payments", "Payments", IndianRupee);
  const eod = item("/eod", "Daily summaries", ClipboardCheck);
  const calls = item("/calls", "Call history", PhoneCall);
  const reports = item("/reports", "Reports", FileDown);
  const assign = item("/assignments", "Assignments", GitBranch);
  const team = item("/team-lead", "Team desk", LayoutDashboard);
  const activity = item("/live", "Team activity", Activity);
  if (role === "TELECALLER") return [
    group("My day", item("/workspace","My day",Headphones), eod),
    group("Dialer", item("/dialer","Dialer",PhoneCall), calls),
    group("My leads", item("/leads","My leads",Users)),
    group("Callbacks", follow, urgent),
    group("Admissions", register, visits, fees),
  ];
  if (role === "SUPERVISOR") return [
    group("Dashboard", team, item("/workspace","My day",Headphones), activity), group("Team leads", leads, assign, urgent),
    group("My team", item("/teams", "Team & callers", Users)),
    group("Calls", item("/dialer","Dialer",PhoneCall), calls, follow), group("Admissions", register, visits, fees), group("Reports", reports, eod),
  ];
  if (role === "COUNSELLOR") return [
    group("Department",reports,item("/reports/weekly","Weekly results",BarChart3),item("/teams","Employees",Users)),
    group("Activity",activity,item("/analytics","Call analysis",LineChart),eod),
    group("Follow up",leads,urgent,follow,calls),
    group("Admissions",register,visits,fees),
  ];
  if(role==="AUDITOR")return [group("Admission audit",register,fees)];
  if (role === "MARKETING") return [
    group("Home",item("/overview","Overview",BarChart3)),group("Students",leads),
    group("Reports", reports,item("/analytics","Call analysis",LineChart),item("/marketing","Campaigns",Megaphone)),
  ];
  const admin = role === "SUPER_ADMIN" || role === "ADMIN";
  return [
    group("Dashboard", ...(admin ? [item("/command","Today",LayoutDashboard)] : []), item("/overview","Overview",BarChart3)),
    group("Leads", leads, ...(admin ? [item("/imports","Import leads",FileSpreadsheet), assign] : [])),
    group("Calling", calls, follow, urgent),
    group("Admissions", register, visits, fees),
    group("Team", item("/agents","Performance",Headphones), team, activity, ...(admin ? [item("/teams","Staff & roles",Users)] : [])),
    group("Reports", reports, ...(admin ? [item("/reports/weekly","Weekly performance",CalendarClock)] : []), eod, item("/analytics","Call analysis",LineChart), item("/marketing","Campaigns",Megaphone)),
    group("Settings", item("/settings","Settings & audit",Settings)),
  ];
}

const ROLE_BADGE_TONE: Record<UserRole, "info" | "success" | "warning" | "neutral"> = {
  SUPER_ADMIN: "info",
  ADMIN: "info",
  SUPERVISOR: "success",
  TELECALLER: "warning",
  COUNSELLOR: "success",
  MARKETING: "neutral",
  AUDITOR: "neutral",
};

export function AdminShell({
  actor,
  children,
}: {
  actor: ShellActor;
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg-canvas)]" />}>
      <AdminShellInner actor={actor}>
        {children}
      </AdminShellInner>
    </Suspense>
  );
}

function AdminShellInner({
  actor,
  children,
}: {
  actor: ShellActor;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentPipeline = searchParams.get("pipeline");

  const router = useRouter();
  const { theme, toggleTheme } = useUi();
  const [nativeApp,setNativeApp] = useState(false);
  useEffect(()=>setNativeApp(navigator.userAgent.includes("RachakondaAndroid/1")),[]);
  const { hasUpdate } = useAppVersionStatus();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("crm-sidebar-collapsed");
    if (saved === "1") setCollapsed(true);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      window.localStorage.setItem("crm-sidebar-collapsed", next ? "1" : "0");
      return next;
    });
  };

  const handleLogout = async () => {
    if (actor.single) {
      const response = await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
      if (!response?.ok) return window.alert("Sign out failed. Check your connection and try again.");
      window.location.replace("/crm/login?logged_out=true");
      return;
    }
    await apiFetch("/api/v1/auth/logout", { method: "POST" }).catch(() => null);
    window.location.replace("/login?logged_out=true");
  };

  const navGroups = getNavGroupsForRole(actor.role).map(group => actor.single ? {
    ...group,
    items: group.items.filter(item => item.href !== "/teams").map(item =>
      item.href === "/command" ? { ...item, href: "/crm" } : item),
  } : group);
  const isItemActive = (href: string) => {
    const [base, query] = href.split("?");
    if (query) {
      const targetPipeline = new URLSearchParams(query).get("pipeline");
      return pathname === base && currentPipeline === targetPipeline;
    }
    if (base === "/reports" && pathname !== "/reports") return false;
    return pathname === base || pathname.startsWith(base + "/");
  };
  const activeGroup = navGroups.find(g => g.items.some(i => {
    const base = i.href.split("?")[0];
    return pathname === base || pathname.startsWith(base + "/");
  }));
  const mobileTabs = navGroups.slice(0, 5).map(g => ({
    ...g.items[0], label: g.title === "Dashboard" ? "Home" : g.title === "Admissions" ? "Admissions" : g.title,
  }));
  const initials = actor.name
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const renderSidebar = (isMobileDrawer = false) => {
    const compact = collapsed && !isMobileDrawer;
    return (
      <div className="flex h-full flex-col bg-[var(--bg-sidebar)] text-[var(--text-on-dark)]">
        <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-4">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <img
              src="/icon.png"
              alt="Rachakonda CRM"
              className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
            />
            {!compact && (
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">Rachakonda CRM</div>
                <div className="truncate text-[10px] text-slate-400">EAPCET · NEET · POLYCET</div>
              </div>
            )}
          </div>
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="hidden rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white lg:inline-flex"
              aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            >
              {compact ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          )}
        </div>

        {actor.androidRelease && !nativeApp && !compact && (
          <a href="/api/v1/android/download" download className="mx-3 rounded-xl bg-emerald-700 p-3 text-center text-sm font-semibold text-white">
            Download Android app
          </a>
        )}
        <nav aria-label="Main" className="flex-1 space-y-1 overflow-y-auto px-3 py-5">
          {!compact && <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[.16em] text-slate-400">Workspace</p>}
          {navGroups.map(group => {
            const {href, icon: Icon} = group.items[0];
            const active = group === activeGroup;
            return (
              <div key={group.title} className="space-y-0.5">
                <Link href={href} onClick={() => setMobileOpen(false)}
                  title={group.title} aria-label={group.title} aria-current={active ? "location" : undefined}
                  className={`flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors ${active ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-slate-800 hover:text-white"}`}>
                  <Icon className="size-[18px] shrink-0" />{!compact && group.title}
                </Link>
                {!compact && group.items.length > 1 && (
                  <div className="ml-6 space-y-0.5 border-l border-slate-800 pl-3 pb-1">
                    {group.items.slice(group.items[0].label === group.title ? 1 : 0).map(sub => {
                      const subActive = isItemActive(sub.href);
                      return (
                        <Link key={sub.href} href={sub.href} onClick={() => setMobileOpen(false)}
                          aria-current={subActive ? "page" : undefined}
                          className={`block rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${subActive ? "bg-slate-800 text-white" : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"}`}>
                          {sub.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-slate-800/80 p-3">
          {!compact ? (
            <>
              <Link
                href="/about"
                onClick={() => setMobileOpen(false)}
                className={`mb-2 flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                  pathname === "/about"
                    ? "bg-blue-600 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Info className="h-4 w-4 shrink-0" />
                  About &amp; Help
                </span>
                {hasUpdate && (
                  <span
                    className="h-2 w-2 rounded-full bg-amber-400"
                    title="Update available"
                    aria-label="Update available"
                  />
                )}
              </Link>
              <div className="mb-2.5 flex items-center gap-2.5 rounded-xl bg-slate-900/90 p-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600/20 text-xs font-semibold text-blue-300 ring-1 ring-blue-500/30">
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-white">{actor.name}</div>
                  <div className="truncate text-[10px] font-medium text-blue-300">
                    {ROLE_LABELS[actor.role]}
                  </div>
                </div>
              </div>
              <div className="flex gap-1.5">
                {!actor.single && <Link
                  href="/change-password"
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700/80 px-2 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                >
                  <KeyRound className="h-3 w-3" />
                  Password
                </Link>}
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700/80 px-2 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800"
                >
                  <LogOut className="h-3 w-3" />
                  Sign out
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              className="flex w-full items-center justify-center rounded-lg border border-slate-700/80 py-2 text-slate-300 hover:bg-slate-800"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)]">
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden shrink-0 transition-[width] duration-200 lg:block ${
          collapsed ? "w-[72px]" : "w-56"
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(false)}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-68 max-w-[82vw]">{renderSidebar(true)}</div>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-[var(--border-default)] bg-[var(--bg-surface)]/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[var(--border-default)] p-2 text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <CommandSearch />
            <div className="hidden xl:inline-flex">
              <Badge tone={ROLE_BADGE_TONE[actor.role]}>{ROLE_LABELS[actor.role]}</Badge>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <PwaInstaller />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              title={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            >
              {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
            <span className="hidden items-center gap-2 text-xs font-medium text-[var(--text-secondary)] sm:flex">
              <PhoneCall className="size-4" /> {nativeApp ? "Android call tracking" : "Calling desk"}
            </span>
          </div>
        </header>

        <main className="crm-main min-w-0 flex-1 p-3 pb-24 sm:p-6 sm:pb-24 lg:p-7 lg:pb-8">
          <AppUpdateBanner />
          {activeGroup && activeGroup.items.length > 1 && (
            <nav aria-label={activeGroup.title} className="mb-3 flex flex-wrap gap-x-4 gap-y-1 border-b border-[var(--border-default)]">
              {activeGroup.items.map(({href,label}) => {
                const active = isItemActive(href);
                return <Link key={href} href={href} aria-current={active ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center whitespace-nowrap border-b-2 text-sm font-medium ${active ? "border-blue-600 text-blue-600 dark:text-blue-400" : "border-transparent text-[var(--text-secondary)] hover:text-blue-500"}`}>{label}</Link>;
              })}
            </nav>
          )}
          {(pathname === "/crm" || pathname === "/command" || pathname === "/team-lead") && (
            <details className="crm-card mb-4 px-4 py-3 text-sm">
              <summary className="cursor-pointer font-semibold text-blue-700 dark:text-blue-300">How to run {actor.role === "SUPERVISOR" ? "your team" : "admissions"} today</summary>
              <ol className="mt-3 list-decimal space-y-2 pl-5">
                {!actor.single && actor.role !== "SUPERVISOR" && <li>Check <Link className="underline" href="/teams">staff</Link> and <Link className="underline" href="/imports">import students</Link>. Choose a team to reserve the file for its supervisor, or keep it in the shared reserve.</li>}
                <li>Open <Link className="underline" href="/assignments">Assignments</Link> to distribute leads, review requests or transfer open cases.</li>
                <li>Check <Link className="underline" href="/calls">call history</Link> by caller and date. Staff save each result. Check unfinished dials and review Android timing or manually entered duration. Review <Link className="underline" href="/follow-ups">overdue callbacks</Link> with each caller.</li>
                <li>Review <Link className="underline" href="/payments">payments</Link> and <Link className="underline" href="/admissions">confirmed admissions</Link>. An interested student still needs follow-up.</li>
              </ol>
            </details>
          )}
          {!actor.single && ["SUPER_ADMIN","ADMIN","SUPERVISOR","COUNSELLOR","TELECALLER"].includes(actor.role)
            && ["/command","/crm","/reports","/workspace","/team-lead","/overview"].includes(pathname) &&
            <Performance role={actor.role}/>}
          {children}
        </main>

        {/* Role-Specific Mobile Bottom Tab Bar */}
        <nav aria-label="Quick navigation" className="crm-bottom fixed right-0 bottom-0 left-0 z-30 flex h-16 items-center justify-around border-t border-[var(--border-default)] bg-[var(--bg-surface)]/95 px-1 backdrop-blur-sm lg:hidden">
          {mobileTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeGroup?.items[0].href === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined} className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg px-0.5 py-2 text-[10px] font-semibold ${
                  active
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
