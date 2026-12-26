"use client";


import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { LeadStage } from "@prisma/client";
import {
  BookmarkPlus,
  CheckSquare,
  Columns3,
  Filter,
  List,
  PhoneCall,
  Plus,
  Radio,
  Search,
  ShieldOff,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/client-api";
import { isAndroidCrm } from "@/lib/android-timing";
import {
  CONNECTIVITY_DISPOSITIONS,
  INTEREST_DISPOSITIONS,
  LEAD_STAGE_META,
} from "@/lib/crm-constants";
import { useUi } from "@/components/providers/UiProvider";
import { Badge } from "@/components/ui/Badge";
import { EmptyState, ErrorNotice, LoadingRows } from "@/components/ui/StateNotice";

interface LeadItem {
  id: string;
  leadCode: string;
  studentName: string;
  guardianName: string | null;
  contactPersonType: string;
  district?: string | null;
  allowCall?: boolean;
  primaryPhoneDisplay: string;
  guardianPhoneDisplay: string;
  phonesMasked: boolean;
  city: string | null;
  preferredLanguage: string;
  learningMode: string;
  examYear: number | null;
  campaignName: string | null;
  stage: LeadStage;
  latestConnectivity: string | null;
  latestInterest: string | null;
  isDnc: boolean;
  leadScore: number;
  totalCallAttempts: number;
  lastContactedAt: string | null;
  nextFollowUpAt: string | null;
  admissionFormSubmittedAt?: string | null;
  createdAt: string;
  course: { id: string; code: string; name: string } | null;
  source: { id: string; code: string; name: string } | null;
  assignedAgent: { id: string; name: string } | null;
}

interface CourseOption {
  id: string;
  code: string;
  name: string;
}

interface SourceOption {
  id: string;
  code: string;
  name: string;
}

interface AgentOption {
  id: string;
  name: string;
  role: string;
  isActive: boolean;
}

interface CustomSavedView {
  id: string;
  name: string;
  queryString: string;
}

const COURSE_TONE: Record<string, "success" | "info" | "warning" | "neutral"> = {
  NEET: "success",
  EAPCET: "info",
  JEE: "info",
  ECET: "warning",
};

const PIPELINE_STAGES: LeadStage[] = [
  "NEW",
  "ASSIGNED",
  "ATTEMPTING_CONTACT",
  "QUALIFIED_INTERESTED",
  "COUNSELLING_BOOKED",
  "ADMITTED",
  "CLOSED_NOT_CONVERTED",
];

const SAVED_VIEWS_STORAGE_KEY = "crm_saved_lead_views_v1";

function formatShortDate(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function LeadsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { showToast } = useUi();

  const [items, setItems] = useState<LeadItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [sources, setSources] = useState<SourceOption[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [actorRole, setActorRole] = useState<string>("TELECALLER");

  // URL-backed filters
  const query = searchParams.get("q") ?? "";
  const stageFilter = searchParams.get("stage") ?? "";
  const courseFilter = searchParams.get("courseId") ?? "";
  const sourceFilter = searchParams.get("sourceId") ?? "";
  const agentFilter = searchParams.get("assignedAgentId") ?? "";
  const interestFilter = searchParams.get("interest") ?? "";
  const connectivityFilter = searchParams.get("connectivity") ?? "";
  const campaignFilter = searchParams.get("campaign") ?? "";
  const pipeline = searchParams.get("pipeline") ?? "";
  const unassignedOnly = searchParams.get("unassigned") === "true";
  const dncOnly = searchParams.get("dnc") === "true";
  const viewMode: "table" | "pipeline" = searchParams.get("view") === "pipeline" ? "pipeline" : "table";
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);

  const [searchDraft, setSearchDraft] = useState(query);
  const [campaignDraft, setCampaignDraft] = useState(campaignFilter);
  const [details,setDetails] = useState(false);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selection & bulk action state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkMode, setBulkMode] = useState<"ROUND_ROBIN" | "COURSE_BASED" | "LANGUAGE_BASED" | "WORKLOAD_BASED" | "MANUAL">("ROUND_ROBIN");
  const [bulkAgentId, setBulkAgentId] = useState("");
  const [bulkStage, setBulkStage] = useState<LeadStage>("ATTEMPTING_CONTACT");
  const [bulkBusy, setBulkBusy] = useState(false);

  // Custom saved views (localStorage)
  const [customViews, setCustomViews] = useState<CustomSavedView[]>([]);
  const [showSaveViewModal, setShowSaveViewModal] = useState(false);
  const [newViewName, setNewViewName] = useState("");

  // Add lead modal
  const [showAdd, setShowAdd] = useState(false);
  const [formState, setFormState] = useState({
    studentName: "",
    guardianName: "",
    contactPersonType: "BOTH",
    primaryPhone: "",
    guardianPhone: "",
    courseId: "",
    examYear: "2027",
    city: "",
    district: "",
    assignedAgentId: "",
    preferredLanguage: "Telugu",
    learningMode: "OFFLINE",
    campaignName: "",
    notes: "",
  });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setSearchDraft(query);
  }, [query]);

  useEffect(() => {
    setCampaignDraft(campaignFilter);
  }, [campaignFilter]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(SAVED_VIEWS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as CustomSavedView[];
        if (Array.isArray(parsed)) setCustomViews(parsed);
      }
    } catch {
      // Ignore storage parse failure
    }
  }, []);

  const updateParams = useCallback(
    (patch: Record<string, string | null>, resetPage = true) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (!v) next.delete(k);
        else next.set(k, v);
      }
      if (resetPage && !("page" in patch)) {
        next.delete("page");
      }
      const qs = next.toString();
      router.replace(qs ? `/leads?${qs}` : "/leads", { scroll: false });
    },
    [router, searchParams],
  );

  // Debounce search & campaign inputs into URL params
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchDraft.trim() !== query) {
        updateParams({ q: searchDraft.trim() || null });
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchDraft, query, updateParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (campaignDraft.trim() !== campaignFilter) {
        updateParams({ campaign: campaignDraft.trim() || null });
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [campaignDraft, campaignFilter, updateParams]);

  // Load reference dropdowns once
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [coursesRes, sourcesRes, usersRes, meRes] = await Promise.all([
          apiFetch<{ courses: CourseOption[] }>("/api/v1/courses"),
          apiFetch<{ sources: SourceOption[] }>("/api/v1/sources"),
          apiFetch<{ users: AgentOption[] }>("/api/v1/users"),
          apiFetch<{ user: { role: string } }>("/api/v1/auth/me"),
        ]);
        if (cancelled) return;
        setCourses(coursesRes.courses);
        setSources(sourcesRes.sources);
        setAgents(
          usersRes.users.filter(
            (u) => u.isActive && ["TELECALLER", "COUNSELLOR", "SUPERVISOR"].includes(u.role),
          ),
        );
        setActorRole(meRes.user.role);
      } catch {
        // Non-fatal fallback; individual screen requests surface critical errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadVersion=React.useRef(0);
  const loadLeads = useCallback(async () => {
    const version=++loadVersion.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (stageFilter) params.set("stage", stageFilter);
      if (courseFilter) params.set("courseId", courseFilter);
      if (sourceFilter) params.set("sourceId", sourceFilter);
      if (agentFilter) params.set("assignedAgentId", agentFilter);
      if (interestFilter) params.set("interest", interestFilter);
      if (connectivityFilter) params.set("connectivity", connectivityFilter);
      if (campaignFilter) params.set("campaign", campaignFilter);
      if (pipeline) params.set("pipeline",pipeline);
      if (unassignedOnly) params.set("unassigned", "true");
      if (dncOnly) params.set("dnc", "true");
      params.set("page", String(page));
      params.set("pageSize", viewMode === "pipeline" ? "60" : "25");

      const leadsRes = await apiFetch<{
        items: LeadItem[];
        total: number;
        totalPages: number;
      }>(`/api/v1/leads?${params.toString()}`);

      if(version!==loadVersion.current)return;
      setItems(leadsRes.items);
      setTotal(leadsRes.total);
      setTotalPages(leadsRes.totalPages);
      setSelectedIds([]);
    } catch (err) {
      if(version!==loadVersion.current)return;
      setItems([]);
      setError(err instanceof ApiError ? err.message : "Failed to load leads");
    } finally {
      if(version===loadVersion.current)setLoading(false);
    }
  }, [
    query,
    stageFilter,
    courseFilter,
    sourceFilter,
    agentFilter,
    interestFilter,
    connectivityFilter,
    campaignFilter,
    pipeline,
    unassignedOnly,
    dncOnly,
    page,
    viewMode,
  ]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  const canManageBulk = ["SUPER_ADMIN", "ADMIN", "SUPERVISOR"].includes(actorRole);
  const canImport = actorRole === "SUPER_ADMIN" || actorRole === "ADMIN";
  const canCreateLead = ["SUPER_ADMIN", "ADMIN", "SUPERVISOR"].includes(actorRole);

  const toggleSelectAll = () => {
    if (selectedIds.length === items.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((l) => l.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const handleBulkAssign = async () => {
    if (selectedIds.length === 0) return;
    if (bulkMode === "MANUAL" && !bulkAgentId) {
      showToast({ title: "Select an agent first for manual assignment", tone: "error" });
      return;
    }
    setBulkBusy(true);
    try {
      const res = await apiFetch<{ assigned?: unknown[]; skipped?: unknown[] }>("/api/v1/assignments", {
        method: "POST",
        body: JSON.stringify({
          leadIds: selectedIds,
          mode: bulkMode,
          targetAgentId: bulkMode === "MANUAL" ? bulkAgentId : null,
          reason: `Bulk assign (${bulkMode}) from Leads table`,
        }),
      });
      const assignedCount = Array.isArray(res.assigned) ? res.assigned.length : 0;
      const skippedCount = Array.isArray(res.skipped) ? res.skipped.length : 0;
      showToast({
        title: `Assigned ${assignedCount} lead${assignedCount === 1 ? "" : "s"}`,
        description: skippedCount > 0 ? `${skippedCount} skipped (DNC, ineligible, or cap reached).` : undefined,
        tone: assignedCount > 0 ? "success" : "info",
      });
      loadLeads();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Bulk assignment failed",
        tone: "error",
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkStage = async () => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await apiFetch<{ updatedCount: number }>("/api/v1/leads/bulk", {
        method: "POST",
        body: JSON.stringify({
          action: "SET_STAGE",
          leadIds: selectedIds,
          stage: bulkStage,
          reason: `Moved via Leads bulk bar to ${bulkStage}`,
        }),
      });
      showToast({
        title: `Moved ${res.updatedCount} lead(s) to ${LEAD_STAGE_META[bulkStage].label}`,
        tone: "success",
      });
      loadLeads();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Bulk stage change failed",
        tone: "error",
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDnc = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Mark ${selectedIds.length} selected lead(s) as Do Not Contact? This cancels pending callbacks and disables outreach.`)) {
      return;
    }
    setBulkBusy(true);
    try {
      const res = await apiFetch<{ updatedCount: number }>("/api/v1/leads/bulk", {
        method: "POST",
        body: JSON.stringify({
          action: "MARK_DNC",
          leadIds: selectedIds,
          reason: "Admin/Supervisor bulk DNC suppression",
        }),
      });
      showToast({
        title: `Suppressed ${res.updatedCount} lead(s) as Do Not Contact`,
        tone: "info",
      });
      loadLeads();
    } catch (err) {
      showToast({
        title: err instanceof ApiError ? err.message : "Bulk DNC update failed",
        tone: "error",
      });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      await apiFetch("/api/v1/leads", {
        method: "POST",
        body: JSON.stringify({
          studentName: formState.studentName,
          guardianName: formState.guardianName || null,
          contactPersonType: formState.contactPersonType,
          primaryPhone: formState.primaryPhone,
          guardianPhone: formState.guardianPhone || null,
          courseId: formState.courseId || null,
          examYear: formState.examYear ? Number(formState.examYear) : null,
          city: formState.city || null,
          district: formState.district || null,
          assignedAgentId: formState.assignedAgentId || null,
          preferredLanguage: formState.preferredLanguage,
          learningMode: formState.learningMode,
          campaignName: formState.campaignName || null,
          notes: formState.notes || null,
        }),
      });
      setShowAdd(false);
      setFormState({
        studentName: "",
        guardianName: "",
        contactPersonType: "BOTH",
        primaryPhone: "",
        guardianPhone: "",
        courseId: "",
        examYear: "2027",
        city: "",
        district: "",
        assignedAgentId: "",
        preferredLanguage: "Telugu",
        learningMode: "OFFLINE",
        campaignName: "",
        notes: "",
      });
      showToast({ title: "Student lead created successfully", tone: "success" });
      loadLeads();
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : "Could not save lead");
    } finally {
      setSaving(false);
    }
  };

  const saveCurrentView = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newViewName.trim()) return;
    const next: CustomSavedView = {
      id: `custom-${Date.now()}`,
      name: newViewName.trim(),
      queryString: searchParams.toString(),
    };
    const updated = [...customViews, next];
    setCustomViews(updated);
    window.localStorage.setItem(SAVED_VIEWS_STORAGE_KEY, JSON.stringify(updated));
    setNewViewName("");
    setShowSaveViewModal(false);
    showToast({ title: `Saved view "${next.name}"`, tone: "success" });
  };

  const deleteCustomView = (id: string) => {
    const updated = customViews.filter((v) => v.id !== id);
    setCustomViews(updated);
    window.localStorage.setItem(SAVED_VIEWS_STORAGE_KEY, JSON.stringify(updated));
    showToast({ title: "Removed saved view", tone: "info" });
  };

  const activeFilterCount = useMemo(() => {
    let c = 0;
    if (query) c++;
    if (stageFilter) c++;
    if (courseFilter) c++;
    if (sourceFilter) c++;
    if (agentFilter) c++;
    if (interestFilter) c++;
    if (connectivityFilter) c++;
    if (campaignFilter) c++;
    if (unassignedOnly) c++;
    if (dncOnly) c++;
    return c;
  }, [
    query,
    stageFilter,
    courseFilter,
    sourceFilter,
    agentFilter,
    interestFilter,
    connectivityFilter,
    campaignFilter,
    unassignedOnly,
    dncOnly,
  ]);

  const clearAllFilters = () => {
    setSearchDraft("");
    setCampaignDraft("");
    router.replace(viewMode === "pipeline" ? "/leads?view=pipeline" : "/leads", { scroll: false });
  };

  const applyPreset = (qs: string) => {
    router.replace(qs ? `/leads?${qs}` : "/leads", { scroll: false });
  };

  const presetViews =
    actorRole === "TELECALLER"
      ? [
          { label: "All My Leads", qs: "", active: activeFilterCount === 0 && !pipeline && viewMode === "table" },
          { label: "Pending to call", qs: "pipeline=remaining", active: pipeline === "remaining" },
          { label: "Calls logged", qs: "pipeline=contacted", active: pipeline === "contacted" },
          { label: "Interested", qs: "pipeline=interested", active: pipeline === "interested" },
          { label: "Parent Call", qs: "pipeline=parent_discussion", active: pipeline === "parent_discussion" },
          { label: "Ready for Form", qs: "pipeline=ready", active: pipeline === "ready" },
          { label: "Callbacks", qs: "pipeline=callbacks", active: pipeline === "callbacks" },
          { label: "Not Connected", qs: "pipeline=not_connected", active: pipeline === "not_connected" },
          { label: "Not Interested", qs: "pipeline=declined", active: pipeline === "declined" },
          { label: "Admitted", qs: "stage=ADMITTED", active: stageFilter === "ADMITTED" },
          { label: "DNC", qs: "dnc=true", active: dncOnly },
        ]
      : [
          { label: "All Active", qs: "", active: activeFilterCount === 0 && !pipeline && viewMode === "table" },
          { label: "Unassigned", qs: "unassigned=true", active: unassignedOnly },
          { label: "Pending to call", qs: "pipeline=remaining", active: pipeline === "remaining" },
          { label: "Calls logged", qs: "pipeline=contacted", active: pipeline === "contacted" },
          { label: "Interested", qs: "pipeline=interested", active: pipeline === "interested" || stageFilter === "QUALIFIED_INTERESTED" },
          { label: "Parent Call", qs: "pipeline=parent_discussion", active: pipeline === "parent_discussion" },
          { label: "Ready for Form", qs: "pipeline=ready", active: pipeline === "ready" },
          { label: "Not Connected", qs: "pipeline=not_connected", active: pipeline === "not_connected" },
          { label: "Not Interested", qs: "pipeline=declined", active: pipeline === "declined" },
          { label: "Counselling", qs: "stage=COUNSELLING_BOOKED", active: stageFilter === "COUNSELLING_BOOKED" },
          { label: "Admitted", qs: "stage=ADMITTED", active: stageFilter === "ADMITTED" },
          { label: "Do Not Contact", qs: "dnc=true", active: dncOnly },
        ];

  return (
    <div className="space-y-3">
      {pipeline && actorRole !== "TELECALLER" && <div className="flex items-center justify-between rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
        <span>
          {pipeline === "ready"
            ? "Interested students ready for the admission form — click a student to open their profile or form."
            : pipeline === "parent_discussion"
              ? "Students waiting for parent / guardian discussion."
              : pipeline === "not_connected"
                ? "Not-Connected Retry Backlog — calls that did not connect yet. Managers can release these from Assignments so other teams can retry."
                : pipeline === "declined"
                  ? "Students marked Not Interested / Not Eligible / Enrolled Elsewhere."
                  : `Section filter · ${pipeline.replaceAll("_", " ")}`}
        </span>
        <button className="font-semibold underline" onClick={()=>updateParams({pipeline:null,assignedAgentId:null,page:null})}>Clear filter ×</button>
      </div>}
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{actorRole === "TELECALLER" ? "My students" : "Student leads"}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {loading ? "Loading students…" : total.toLocaleString("en-IN")+" matching students"}
          </p>
        </div>

        <div className="empty:hidden flex flex-wrap items-center gap-2">
          {viewMode === "table" && <button type="button" aria-pressed={details}
            className="hidden rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs font-medium md:inline-flex"
            onClick={()=>setDetails(v=>!v)}>{details?"Fewer columns":"More columns"}</button>}
          <div className="hidden rounded-lg border border-slate-200 bg-white p-0.5 sm:inline-flex dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => updateParams({ view: null })}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                viewMode === "table"
                  ? "bg-slate-900 text-white dark:bg-blue-600"
                  : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => updateParams({ view: "pipeline" })}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium ${
                viewMode === "pipeline"
                  ? "bg-slate-900 text-white dark:bg-blue-600"
                  : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" />
              Kanban Pipeline
            </button>
          </div>

          {canImport && (
            <Link
              href="/imports"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Bulk Import
            </Link>
          )}

          {canCreateLead && (
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3.5 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
            >
              <Plus className="h-4 w-4" />
              Add Lead
            </button>
          )}
        </div>
      </div>

      <label className="flex items-center justify-between gap-2 text-sm font-semibold sm:hidden">
        Status
        <select aria-label="Student status" className="h-11 min-w-0 flex-1 rounded-xl border border-[var(--border-default)] pl-3 text-sm"
          value={presetViews.find(v=>v.active)?.qs ?? ""} onChange={e=>applyPreset(e.target.value)}>
          {presetViews.map(p=><option key={p.label} value={p.qs}>{p.label}</option>)}
          {customViews.map(v=><option key={v.queryString} value={v.queryString}>{v.name}</option>)}
        </select>
      </label>
      <div className="hidden sm:flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible">
        <span className="hidden text-[11px] font-semibold tracking-wide text-slate-500 uppercase sm:inline dark:text-slate-400">
          Sections:
        </span>
        {presetViews.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => applyPreset(preset.qs)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap transition ${
              preset.active
                ? "bg-[var(--brand-primary)] text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            {preset.label}
          </button>
        ))}

        {customViews.map((cv) => (
          <div
            key={cv.id}
            className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
          >
            <button type="button" onClick={() => applyPreset(cv.queryString)}>
              {cv.name}
            </button>
            <button
              type="button"
              onClick={() => deleteCustomView(cv.id)}
              className="rounded-full p-0.5 hover:bg-indigo-200/70 dark:hover:bg-indigo-900"
              aria-label={`Remove ${cv.name}`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}

        {activeFilterCount > 0 && (
          <button
            type="button"
            onClick={() => setShowSaveViewModal(true)}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Save View
          </button>
        )}
      </div>

      {/* Filter Builder Bar */}
      <div className={`lead-filters crm-card space-y-3 p-3 ${showFiltersPanel ? "expanded" : ""}`}>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-0 sm:min-w-[230px] flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Name, phone or city"
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-sm outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <select aria-label="Stage"
            value={stageFilter}
            onChange={(e) => updateParams({ stage: e.target.value || null })}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="">All Stages</option>
            {Object.entries(LEAD_STAGE_META).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>

          <select aria-label="Course"
            value={courseFilter}
            onChange={(e) => updateParams({ courseId: e.target.value || null })}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="">All Courses</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowFiltersPanel((v) => !v)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium ${
              showFiltersPanel || sourceFilter || agentFilter || interestFilter || connectivityFilter || campaignFilter
                ? "border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-200"
                : "border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            More Filters
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] text-white">
                {activeFilterCount}
              </span>
            )}
          </button>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>

        {showFiltersPanel && (
          <div className="grid grid-cols-1 gap-2.5 border-t border-slate-200 pt-3 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-800">
            <select
              value={sourceFilter}
              onChange={(e) => updateParams({ sourceId: e.target.value || null })}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="">All Lead Sources</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            {canManageBulk && <select
              value={agentFilter}
              onChange={(e) => updateParams({ assignedAgentId: e.target.value || null, unassigned: null })}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="">All Assigned Agents</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.role})
                </option>
              ))}
            </select>}

            <select
              value={interestFilter}
              onChange={(e) => updateParams({ interest: e.target.value || null })}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="">Any Interest Status</option>
              {INTEREST_DISPOSITIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={connectivityFilter}
              onChange={(e) => updateParams({ connectivity: e.target.value || null })}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option value="">Any Connectivity</option>
              {CONNECTIVITY_DISPOSITIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={campaignDraft}
              onChange={(e) => setCampaignDraft(e.target.value)}
              placeholder="Filter campaign name..."
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            />
          </div>
        )}
      </div>

      {/* Bulk Operations Bar */}
      {canManageBulk && selectedIds.length > 0 && (
        <div className="crm-card flex flex-wrap items-center justify-between gap-3 border-blue-200 bg-blue-50/70 p-3 dark:border-blue-800 dark:bg-blue-950/40">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-900 dark:text-blue-200">
            <CheckSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            {selectedIds.length} lead(s) selected
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="ml-1 text-[11px] font-medium underline"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Bulk Assign */}
            <div className="flex items-center gap-1.5">
              <select
                value={bulkMode}
                onChange={(e) => setBulkMode(e.target.value as typeof bulkMode)}
                className="h-8 rounded-lg border border-blue-200 bg-white px-2 text-xs dark:border-blue-800 dark:bg-slate-900"
              >
                <option value="ROUND_ROBIN">Round Robin</option>
                <option value="COURSE_BASED">Course Based</option>
                <option value="LANGUAGE_BASED">Language Based</option>
                <option value="WORKLOAD_BASED">Workload Based</option>
                <option value="MANUAL">Manual Agent</option>
              </select>
              {bulkMode === "MANUAL" && (
                <select
                  value={bulkAgentId}
                  onChange={(e) => setBulkAgentId(e.target.value)}
                  className="h-8 rounded-lg border border-blue-200 bg-white px-2 text-xs dark:border-blue-800 dark:bg-slate-900"
                >
                  <option value="">Choose Agent...</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleBulkAssign}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--brand-primary)] px-2.5 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
              >
                <Users className="h-3.5 w-3.5" />
                Assign
              </button>
            </div>

            {/* Bulk Stage */}
            <div className="flex items-center gap-1.5 border-l border-blue-200 pl-2 dark:border-blue-800">
              <select
                value={bulkStage}
                onChange={(e) => setBulkStage(e.target.value as LeadStage)}
                className="h-8 rounded-lg border border-blue-200 bg-white px-2 text-xs dark:border-blue-800 dark:bg-slate-900"
              >
                {PIPELINE_STAGES.filter((st) => st !== "ADMITTED").map((st) => (
                  <option key={st} value={st}>
                    {LEAD_STAGE_META[st].label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleBulkStage}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Move Stage
              </button>
            </div>

            {/* Bulk DNC */}
            <button
              type="button"
              disabled={bulkBusy}
              onClick={handleBulkDnc}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-300 bg-white px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Mark DNC
            </button>
          </div>
        </div>
      )}

      {error && <ErrorNotice message={error} onRetry={loadLeads} />}

      <div className="crm-card overflow-hidden">
        {loading ? (
          <LoadingRows rows={7} />
        ) : items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching leads found"
              description={
                canImport
                  ? "Clear search filters, add a lead, or import a student spreadsheet."
                  : "Try clearing filters or grab your next batch from My day."
              }
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {(activeFilterCount > 0 || pipeline) && (
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <Filter className="h-4 w-4" />
                      Reset Filters
                    </button>
                  )}
                  {canCreateLead ? (
                    <button
                      type="button"
                      onClick={() => setShowAdd(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-medium text-white"
                    >
                      <UserPlus className="h-4 w-4" />
                      Add First Lead
                    </button>
                  ) : (
                    <Link
                      href="/workspace"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-medium text-white"
                    >
                      Go to My Day
                    </Link>
                  )}
                </div>
              }
            />
          </div>
        ) : viewMode === "pipeline" ? (
          <div className="overflow-x-auto p-4">
            <div className="grid min-w-[1320px] grid-cols-7 gap-3">
              {PIPELINE_STAGES.map((stageKey) => {
                const colLeads = items.filter((l) => l.stage === stageKey);
                const meta = LEAD_STAGE_META[stageKey];
                return (
                  <div
                    key={stageKey}
                    className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    <div className="mb-3 flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {meta.label}
                      </span>
                      <Badge tone={meta.tone}>{colLeads.length}</Badge>
                    </div>
                    <div className="space-y-2.5">
                      {colLeads.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-[11px] text-slate-400 dark:border-slate-800">
                          Empty
                        </div>
                      ) : (
                        colLeads.map((lead) => (
                          <Link
                            key={lead.id}
                            href={pipeline==="ready"?`/admissions/new?leadId=${lead.id}`:`/leads/${lead.id}`}
                            className="block rounded-lg border border-slate-200 bg-white p-2.5 shadow-xs transition hover:border-blue-400 dark:border-slate-800 dark:bg-slate-950"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {lead.studentName}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                                {lead.leadScore}
                              </span>
                            </div>
                            <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {lead.primaryPhoneDisplay}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                              <span>{lead.course?.code ?? "General"}</span>
                              <span>{lead.assignedAgent?.name?.split(" ")[0] ?? "Unassigned"}</span>
                            </div>
                          </Link>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <>
          {/* Clean Compact Mobile Student Rows (natural phone feel) */}
          <div className="student-list divide-y divide-slate-100 md:hidden dark:divide-slate-800">
            {items.map((lead) => {
              const stageMeta = LEAD_STAGE_META[lead.stage];
              const isOverdueFollowup =
                Boolean(lead.nextFollowUpAt) &&
                new Date(lead.nextFollowUpAt as string).getTime() < Date.now() &&
                !lead.isDnc &&
                lead.stage !== "ADMITTED";
              const closed = lead.stage === "ADMITTED" || lead.stage === "CLOSED_NOT_CONVERTED";
              const callable = !closed && !lead.isDnc && lead.allowCall !== false;
              const dialHref =
                callable && !lead.phonesMasked && lead.primaryPhoneDisplay
                  ? `/dialer?student=${lead.id}&filters=${encodeURIComponent(searchParams.toString())}`
                  : null;
              const place = lead.district || lead.city || "";
              const statusBadge = lead.isDnc ? (
                <Badge tone="danger">DNC</Badge>
              ) : closed ? (
                <Badge tone={stageMeta.tone}>{stageMeta.label}</Badge>
              ) : lead.admissionFormSubmittedAt ? (
                <Badge tone="info">Form sent</Badge>
              ) : lead.latestInterest ? (
                <Badge
                  tone={
                    ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_COUNSELLING", "WANTS_DEMO"].includes(lead.latestInterest)
                      ? "success"
                      : lead.latestInterest === "NOT_INTERESTED"
                        ? "danger"
                        : "info"
                  }
                >
                  {lead.latestInterest.replaceAll("_", " ")}
                </Badge>
              ) : lead.latestConnectivity ? (
                <Badge tone="warning">{lead.latestConnectivity.replaceAll("_", " ")}</Badge>
              ) : actorRole !== "TELECALLER" && lead.stage !== "ASSIGNED" ? (
                <Badge tone={stageMeta.tone}>{stageMeta.label}</Badge>
              ) : null;

              return (
                <div key={lead.id} className="flex items-center justify-between gap-2.5 px-3.5 py-2.5">
                  <Link
                    href={pipeline === "ready" ? `/admissions/new?leadId=${lead.id}` : `/leads/${lead.id}`}
                    className="min-w-0 flex-1"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate text-[14px] font-semibold text-slate-900 dark:text-slate-100">
                        {lead.studentName}
                      </span>
                      {lead.course && (
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {lead.course.code}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono text-slate-700 dark:text-slate-300">{lead.primaryPhoneDisplay}</span>
                      {place && <span className="truncate max-w-[110px]">· {place}</span>}
                      {statusBadge}
                      {callable && isOverdueFollowup && (
                        <span className="rounded bg-rose-100 px-1 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                          Overdue
                        </span>
                      )}
                    </div>
                  </Link>

                  <div className="flex shrink-0 items-center">
                    {pipeline === "ready" ? (
                      <Link
                        className="rounded-lg bg-blue-700 px-2.5 py-1.5 text-xs font-semibold text-white"
                        href={`/admissions/new?leadId=${lead.id}`}
                      >
                        Form
                      </Link>
                    ) : dialHref ? (
                      <Link
                        href={dialHref}
                        onClick={(e) => {
                          if (isAndroidCrm()) {
                            e.preventDefault();
                            router.push(`/dialer?student=${lead.id}&filters=${encodeURIComponent(searchParams.toString())}`);
                          }
                        }}
                        aria-label={`Call ${lead.studentName}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-white shadow-xs active:bg-emerald-700"
                      >
                        <PhoneCall className="h-4 w-4" />
                      </Link>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className={`lead-grid w-full text-left text-xs ${details?"min-w-[1520px]":"min-w-[760px]"}`}>
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  {canManageBulk && (
                    <th className="w-9 px-3 py-3">
                      <input
                        type="checkbox"
                        checked={items.length > 0 && selectedIds.length === items.length}
                        onChange={toggleSelectAll}
                        aria-label="Select all visible leads"
                        className="rounded border-slate-300"
                      />
                    </th>
                  )}
                  <th className="px-3 py-3">Student</th>
                  <th className="px-3 py-3">Phone</th>
                  <th className="px-3 py-3">Course</th>
                  {details && <>
                  <th className="px-3 py-3">Exam</th>
                  <th className="px-3 py-3">Lead Source</th>
                  <th className="px-3 py-3">Campaign</th>
                  <th className="px-3 py-3">Assigned Agent</th>
                      </>}
                  <th className="px-3 py-3">Last Call</th>
                  <th className="px-3 py-3">Interest</th>
                  <th className="px-3 py-3">Next Follow-up</th>
                  <th className="px-3 py-3 text-right">Stage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((lead) => {
                  const stageMeta = LEAD_STAGE_META[lead.stage];
                  const canLog=actorRole==="TELECALLER" && !lead.phonesMasked && !lead.isDnc && lead.allowCall!==false && !["ADMITTED","CLOSED_NOT_CONVERTED"].includes(lead.stage);
                  const isOverdueFollowup =
                    Boolean(lead.nextFollowUpAt) &&
                    new Date(lead.nextFollowUpAt as string).getTime() < Date.now() &&
                    !lead.isDnc &&
                    lead.stage !== "ADMITTED";

                  return (
                    <tr
                      key={lead.id}
                      className="transition hover:bg-slate-50/90 dark:hover:bg-slate-900/60"
                    >
                      {canManageBulk && (
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(lead.id)}
                            onChange={() => toggleSelectOne(lead.id)}
                            aria-label={`Select ${lead.studentName}`}
                            className="rounded border-slate-300"
                          />
                        </td>
                      )}
                      <td className="min-w-36 px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={pipeline==="ready"?`/admissions/new?leadId=${lead.id}`:`/leads/${lead.id}`}
                            className="font-semibold text-slate-900 hover:text-blue-600 hover:underline dark:text-slate-100"
                          >
                            {lead.studentName}
                          </Link>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {lead.leadScore}
                          </span>
                        </div>
                        {lead.guardianName && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Parent: {lead.guardianName}
                          </p>
                        )}
                      </td>

                      <td className="px-3 py-2 whitespace-nowrap">
                        <p className="font-mono text-slate-800 dark:text-slate-200">{lead.primaryPhoneDisplay}</p>
                        {lead.phonesMasked && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                            <Radio className="h-2.5 w-2.5" /> Masked
                          </span>
                        )}
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        {lead.course ? (
                          <Badge tone={COURSE_TONE[lead.course.code] ?? "neutral"}>{lead.course.code}</Badge>
                        ) : (
                          <span className="text-slate-400">Unmapped</span>
                        )}
                      </td>

                      {details && <>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <p className="font-medium text-slate-800 dark:text-slate-200">
                          {lead.examYear ?? "—"}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">{lead.learningMode}</p>
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {lead.source?.name ?? "Direct"}
                      </td>

                      <td className="px-3 py-3 max-w-[140px] truncate text-slate-600 dark:text-slate-400">
                        {lead.campaignName ?? "—"}
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        {lead.assignedAgent ? (
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {lead.assignedAgent.name}
                          </span>
                        ) : (
                          <Badge tone="warning">Unassigned</Badge>
                        )}
                      </td>
                      </>}

                      <td className="px-3 py-3 whitespace-nowrap">
                        <p className="text-slate-700 dark:text-slate-300">
                          {formatShortDate(lead.lastContactedAt)}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {lead.totalCallAttempts} call{lead.totalCallAttempts === 1 ? "" : "s"}
                          {lead.latestConnectivity
                            ? ` · ${lead.latestConnectivity.replaceAll("_", " ")}`
                            : ""}
                        </p>
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        {lead.isDnc ? (
                          <Badge tone="danger">
                            <ShieldOff className="h-3 w-3" /> Do Not Contact
                          </Badge>
                        ) : lead.latestInterest ? (
                          <Badge
                            tone={
                              ["HIGHLY_INTERESTED", "INTERESTED", "WANTS_COUNSELLING", "WANTS_DEMO"].includes(
                                lead.latestInterest,
                              )
                                ? "success"
                                : lead.latestInterest === "NOT_INTERESTED"
                                  ? "danger"
                                  : "info"
                            }
                          >
                            {lead.latestInterest.replaceAll("_", " ")}
                          </Badge>
                        ) : (
                          <span className="text-slate-400">Pending</span>
                        )}
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        {lead.nextFollowUpAt ? (
                          <span
                            className={
                              isOverdueFollowup
                                ? "font-semibold text-rose-600 dark:text-rose-400"
                                : "text-slate-700 dark:text-slate-300"
                            }
                          >
                            {formatShortDate(lead.nextFollowUpAt)}
                            {isOverdueFollowup ? " (Overdue)" : ""}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          {!(actorRole === "TELECALLER" && lead.stage === "ASSIGNED") && (
                            <Badge tone={stageMeta.tone}>{stageMeta.label}</Badge>
                          )}
                          {pipeline === "ready" ? (
                            <Link
                              href={`/admissions/new?leadId=${lead.id}`}
                              className="inline-flex h-7 items-center rounded-md bg-blue-700 px-2.5 text-[11px] font-semibold text-white hover:bg-blue-800"
                            >
                              Form
                            </Link>
                          ) : canLog ? (
                            <Link
                              href={`/dialer?student=${lead.id}&filters=${encodeURIComponent(searchParams.toString())}`}
                              title="Call student"
                              aria-label={`Call ${lead.studentName}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                              <PhoneCall className="h-3.5 w-3.5" />
                            </Link>
                          ) : (
                            <Link
                              href={`/leads/${lead.id}`}
                              className="inline-flex h-7 items-center rounded-md border border-slate-200 px-2 text-[11px] font-medium text-slate-700 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:text-slate-200"
                            >
                              Open
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}

        {/* Pagination */}
        {!loading && items.length > 0 && viewMode === "table" && totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
            <span>
              Page {page} of {totalPages} ({total.toLocaleString("en-IN")} leads)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => updateParams({ page: String(page - 1) }, false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium disabled:opacity-40 dark:border-slate-700"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => updateParams({ page: String(page + 1) }, false)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium disabled:opacity-40 dark:border-slate-700"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Save View Modal */}
      {showSaveViewModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[1px]">
          <div className="max-h-[86dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-2xl">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">Save Current Filter View</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Adds a quick chip above your leads table for one-click filtering.
            </p>
            <form onSubmit={saveCurrentView} className="mt-4 space-y-3">
              <input
                required
                value={newViewName}
                onChange={(e) => setNewViewName(e.target.value)}
                placeholder="e.g., NEET Hyderabad Unassigned"
                className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowSaveViewModal(false)}
                  className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-medium dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-9 rounded-lg bg-[var(--brand-primary)] px-4 text-xs font-semibold text-white"
                >
                  Save View
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Lead Modal — Scrollable body + sticky Save footer so mobile keyboard never hides buttons */}
      {showAdd && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/60 p-2 sm:items-center sm:p-4 backdrop-blur-[1px]"
          onClick={() => !saving && setShowAdd(false)}
        >
          <form
            onSubmit={handleCreateLead}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[86dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[var(--border-default)] px-5 py-3.5">
              <div>
                <h2 className="text-base font-bold">Add Student Enquiry</h2>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                  Duplicates by phone are automatically merged safely.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                aria-label="Close add student form"
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 overflow-y-auto px-5 py-4">
              {saveError && (
                <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950 dark:text-rose-200">
                  {saveError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Student Name *
                  </label>
                  <input
                    required
                    value={formState.studentName}
                    onChange={(e) => setFormState({ ...formState, studentName: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Parent / Guardian Name
                  </label>
                  <input
                    value={formState.guardianName}
                    onChange={(e) => setFormState({ ...formState, guardianName: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Primary Phone (+91) *
                  </label>
                  <input
                    required
                    inputMode="tel"
                    value={formState.primaryPhone}
                    onChange={(e) => setFormState({ ...formState, primaryPhone: e.target.value })}
                    placeholder="9876543210"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Guardian Phone
                  </label>
                  <input
                    inputMode="tel"
                    value={formState.guardianPhone}
                    onChange={(e) => setFormState({ ...formState, guardianPhone: e.target.value })}
                    placeholder="9876543211"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Course
                  </label>
                  <select
                    value={formState.courseId}
                    onChange={(e) => setFormState({ ...formState, courseId: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Select...</option>
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Language
                  </label>
                  <select
                    value={formState.preferredLanguage}
                    onChange={(e) => setFormState({ ...formState, preferredLanguage: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="Telugu">Telugu</option>
                    <option value="English">English</option>
                    <option value="Hindi">Hindi</option>
                  </select>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Exam Year
                  </label>
                  <input
                    type="number"
                    value={formState.examYear}
                    onChange={(e) => setFormState({ ...formState, examYear: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    District
                  </label>
                  <input
                    value={formState.district}
                    onChange={(e) => setFormState({ ...formState, district: e.target.value })}
                    placeholder="e.g. Karimnagar"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    City / Town
                  </label>
                  <input
                    value={formState.city}
                    onChange={(e) => setFormState({ ...formState, city: e.target.value })}
                    placeholder="Hyderabad"
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              {["SUPER_ADMIN", "ADMIN", "SUPERVISOR"].includes(actorRole) && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Assign To (Optional)
                  </label>
                  <select
                    value={formState.assignedAgentId}
                    onChange={(e) => setFormState({ ...formState, assignedAgentId: e.target.value })}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Keep Unassigned (Team Reserve)</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.role === "SUPERVISOR" ? "Team Lead" : a.role})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Campaign Name
                </label>
                <input
                  value={formState.campaignName}
                  onChange={(e) => setFormState({ ...formState, campaignName: e.target.value })}
                  placeholder="NEET-Summer-2027"
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={formState.notes}
                  onChange={(e) => setFormState({ ...formState, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            {/* Sticky Footer — Always Visible Above Mobile Bottom Bar / Keyboard */}
            <div className="flex items-center justify-end gap-2 border-t border-[var(--border-default)] bg-[var(--bg-surface)] px-5 py-3">
              <button
                type="button"
                disabled={saving}
                onClick={() => setShowAdd(false)}
                className="h-10 rounded-lg border border-slate-300 px-4 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 rounded-lg bg-[var(--brand-primary)] px-5 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                {saving ? "Saving..." : "Save Lead"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function LeadsPage() {
  return (
    <Suspense fallback={<LoadingRows rows={6} />}>
      <LeadsContent />
    </Suspense>
  );
}
