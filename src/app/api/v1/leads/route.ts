import { studentFilters } from "@/server/modules/leads/pipeline";
import { queueFilter, queueOrder } from "@/server/modules/calls/queue";
import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { ConnectivityDisposition, InterestDisposition, LeadStage } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { normalizeIndianPhone } from "@/lib/phone";
import { buildLeadScopeWhere, requireApiAuth } from "@/server/auth/rbac";
import { getDistrictMatchTerms } from "@/lib/district-normalize";
import { writeAuditLog } from "@/server/modules/audit";
import {
  buildNonDestructiveMerge,
  computeRuleBasedLeadScore,
  serializeLeadPhonesForActor,
} from "@/server/modules/leads/lead-utils";

export const dynamic = "force-dynamic";

const createLeadSchema = z.object({
  studentName: z.string().min(2).max(160),
  guardianName: z.string().max(160).optional().nullable(),
  contactPersonType: z.enum(["STUDENT", "PARENT_GUARDIAN", "BOTH"]).optional().default("STUDENT"),
  primaryPhone: z.string().min(8),
  guardianPhone: z.string().optional().nullable(),
  alternatePhone: z.string().optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  courseId: z.string().uuid().optional().nullable(),
  examYear: z.number().int().min(2024).max(2035).optional().nullable(),
  academicCycle: z.string().max(60).optional().nullable(),
  learningMode: z.enum(["ONLINE", "OFFLINE", "HYBRID", "UNDECIDED"]).optional().default("UNDECIDED"),
  city: z.string().max(100).optional().nullable(),
  district: z.string().max(100).optional().nullable(),
  assignedAgentId: z.string().uuid().optional().nullable(),
  preferredLanguage: z.string().max(40).optional().default("Telugu"),
  preferredCentre: z.string().max(100).optional().nullable(),
  sourceCode: z.string().max(60).optional(),
  campaignName: z.string().max(120).optional().nullable(),
  allowCall: z.boolean().optional().default(true),
  allowWhatsapp: z.boolean().optional().default(false),
  allowEmail: z.boolean().optional().default(false),
  consentNotes: z.string().max(255).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const url = new URL(request.url);
  const search = url.searchParams.get("q")?.trim() ?? "";
  const stage = url.searchParams.get("stage") as LeadStage | null;
  const courseId = url.searchParams.get("courseId");
  const sourceId = url.searchParams.get("sourceId");
  const assignedAgentId = url.searchParams.get("assignedAgentId");
  const interest = url.searchParams.get("interest") as InterestDisposition | null;
  const connectivity = url.searchParams.get("connectivity") as ConnectivityDisposition | null;
  const campaign = url.searchParams.get("campaign")?.trim() ?? "";
  const dncOnly = url.searchParams.get("dnc") === "true";
  const unassignedOnly = url.searchParams.get("unassigned") === "true";
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1"));
  const pageSize = Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") ?? "25")));

  const scopeWhere = buildLeadScopeWhere(auth.actor);

  const pool = url.searchParams.get("assignmentPool");
  const poolTeam = url.searchParams.get("poolTeam");
  const districtParam = url.searchParams.get("district")?.trim() ?? "";
  const flaggedForDeletion = url.searchParams.get("flaggedForDeletion") === "true";

  // Supervisors can view & assign from the shared unassigned reserve pool (district-wise).
  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const supTeams = Array.from(new Set([...auth.actor.teamIds, ...auth.actor.ledTeamIds]));
  const canViewSharedUnassigned = isSupervisor && (pool === "unassigned" || unassignedOnly || flaggedForDeletion);
  const filters: Prisma.LeadWhereInput[] = [
    canViewSharedUnassigned
      ? {
          OR: [
            { assignedAgentId: null, assignedTeamId: null },
            ...(supTeams.length > 0 ? [{ assignedTeamId: { in: supTeams } }] : []),
            { assignedAgentId: auth.actor.id },
          ],
        }
      : scopeWhere,
  ];

  const pipeline = url.searchParams.get("pipeline");
  if (pipeline && Object.hasOwn(studentFilters,pipeline)) filters.push(studentFilters[pipeline as keyof typeof studentFilters]);
  const queue = url.searchParams.get("queue");
  if (queue) filters.push(queueFilter(queue === "untouched"));
  if (search) {
    const phoneAttempt = normalizeIndianPhone(search);
    filters.push({
      OR: [
        { studentName: { contains: search, mode: "insensitive" } },
        { guardianName: { contains: search, mode: "insensitive" } },
        { leadCode: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } },
        ...(phoneAttempt.e164
          ? [
              { primaryPhoneE164: phoneAttempt.e164 },
              { guardianPhoneE164: phoneAttempt.e164 },
            ]
          : [
              { primaryPhoneE164: { contains: search } },
              { guardianPhoneE164: { contains: search } },
            ]),
      ],
    });
  }

  if (stage) filters.push({ stage });
  if (courseId) filters.push({ courseId });
  if (sourceId) filters.push({ sourceId });
  if (assignedAgentId) filters.push({ assignedAgentId });
  if (interest) filters.push({ latestInterest: interest });
  if (connectivity) filters.push({ latestConnectivity: connectivity });
  if (campaign) {
    filters.push({
      OR: [
        { campaignName: { contains: campaign, mode: "insensitive" } },
        { utmCampaign: { contains: campaign, mode: "insensitive" } },
      ],
    });
  }
  if (dncOnly) filters.push({ isDnc: true });
  if (districtParam) {
    if (districtParam === "(UNSPECIFIED)") {
      filters.push({ OR: [{ district: null }, { district: "" }] });
    } else {
      const terms = getDistrictMatchTerms(districtParam);
      filters.push({
        OR: terms.map((term) => ({ district: { equals: term, mode: "insensitive" } })),
      });
    }
  }
  if (flaggedForDeletion) {
    filters.push({
      customFields: { path: ["deletionFlag", "requestedAt"], not: Prisma.JsonNull },
    });
  }
  if (pool === "unassigned" && poolTeam) filters.push({OR: [{assignedTeamId:null},{assignedTeamId:poolTeam}]});
  if (pool === "unassigned" || pool === "owned") filters.push({
    assignedAgentId: pool === "unassigned" ? null : {not: null},
    isDnc: false, allowCall: true, stage: {notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"]},
  });
  if (unassignedOnly) filters.push({ assignedAgentId: null, isDnc: false });

  const where: Prisma.LeadWhereInput = { AND: filters };

  const [total, rows] = await Promise.all([
    prisma.lead.count({ where }),
    prisma.lead.findMany({
      where,
      include: {
        course: { select: { id: true, code: true, name: true } },
        source: { select: { id: true, code: true, name: true } },
        assignedAgent: { select: { id: true, name: true, email: true } },
      },
      orderBy: queue ? queueOrder : [{ createdAt: "desc" }, {id:"asc"}],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return NextResponse.json({
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    items: rows.map((lead) => serializeLeadPhonesForActor(lead, auth.actor)),
  });
}

export async function POST(request: Request) {
  const auth = await requireApiAuth(request, { permission: "leads:create" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = createLeadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid lead data" },
      { status: 400 },
    );
  }

  const primaryPhone = normalizeIndianPhone(parsed.data.primaryPhone);
  if (!primaryPhone.valid || !primaryPhone.e164) {
    return NextResponse.json(
      { error: "INVALID_PHONE", message: primaryPhone.error ?? "Invalid primary phone" },
      { status: 400 },
    );
  }

  const guardianPhone = parsed.data.guardianPhone
    ? normalizeIndianPhone(parsed.data.guardianPhone)
    : null;
  if (guardianPhone && !guardianPhone.valid) {
    return NextResponse.json(
      { error: "INVALID_GUARDIAN_PHONE", message: guardianPhone.error ?? "Invalid guardian phone" },
      { status: 400 },
    );
  }

  const alternatePhone = parsed.data.alternatePhone
    ? normalizeIndianPhone(parsed.data.alternatePhone)
    : null;
  if (alternatePhone && !alternatePhone.valid) {
    return NextResponse.json(
      { error: "INVALID_ALTERNATE_PHONE", message: alternatePhone.error ?? "Invalid alternate phone" },
      { status: 400 },
    );
  }

  const existing = await prisma.lead.findUnique({
    where: { primaryPhoneE164: primaryPhone.e164 },
  });

  if (existing) {
    const patch = buildNonDestructiveMerge(existing, {
      studentName: parsed.data.studentName,
      guardianName: parsed.data.guardianName,
      guardianPhoneE164: guardianPhone?.e164 ?? null,
      alternatePhoneE164: alternatePhone?.e164 ?? null,
      email: parsed.data.email || null,
      courseId: parsed.data.courseId,
      examYear: parsed.data.examYear,
      academicCycle: parsed.data.academicCycle,
      learningMode: parsed.data.learningMode,
      city: parsed.data.city,
      preferredLanguage: parsed.data.preferredLanguage,
      preferredCentre: parsed.data.preferredCentre,
      campaignName: parsed.data.campaignName,
      notes: parsed.data.notes,
    });

    const updated = await prisma.$transaction(async (tx) => {
      const mergedLead = await tx.lead.update({
        where: { id: existing.id },
        data: patch,
        include: {
          course: { select: { id: true, code: true, name: true } },
          source: { select: { id: true, code: true, name: true } },
          assignedAgent: { select: { id: true, name: true } },
        },
      });
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          leadId: existing.id,
          action: "LEAD_MERGED_ON_CREATE",
          entityType: "Lead",
          entityId: existing.id,
          summary: `Duplicate phone matched ${existing.leadCode}; non-destructively enriched missing fields`,
        },
        tx,
      );
      return mergedLead;
    });

    return NextResponse.json(
      { merged: true, lead: serializeLeadPhonesForActor(updated, auth.actor) },
      { status: 200 },
    );
  }

  const source = parsed.data.sourceCode
    ? await prisma.leadSource.findUnique({ where: { code: parsed.data.sourceCode } })
    : await prisma.leadSource.findUnique({ where: { code: "WALKIN_REFERRAL" } });

  const { score } = computeRuleBasedLeadScore({
    courseId: parsed.data.courseId,
    examYear: parsed.data.examYear,
    city: parsed.data.city,
    guardianPhoneE164: guardianPhone?.e164 ?? null,
    email: parsed.data.email || null,
    learningMode: parsed.data.learningMode,
    allowCall: parsed.data.allowCall,
  });

  const leadCode = `LEAD-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

  // Auto-scope manually created leads to Supervisor's team & allow optional direct assignment
  const actorTeams = Array.from(new Set([...auth.actor.ledTeamIds, ...auth.actor.teamIds]));
  let initialTeamId: string | null = auth.actor.role === "SUPERVISOR" ? (actorTeams[0] ?? null) : null;
  let initialAgentId: string | null = null;
  if (parsed.data.assignedAgentId && ["SUPER_ADMIN", "ADMIN", "SUPERVISOR"].includes(auth.actor.role)) {
    const target = await prisma.user.findFirst({
      where: {
        id: parsed.data.assignedAgentId,
        isActive: true,
        ...(auth.actor.role === "SUPERVISOR" && actorTeams.length > 0
          ? { OR: [{ id: auth.actor.id }, { teamMemberships: { some: { teamId: { in: actorTeams } } } }] }
          : {}),
      },
      select: { id: true, teamMemberships: { take: 1, select: { teamId: true } } },
    });
    if (target) {
      initialAgentId = target.id;
      initialTeamId = initialTeamId ?? target.teamMemberships[0]?.teamId ?? null;
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.create({
      data: {
        leadCode,
        studentName: parsed.data.studentName.trim(),
        guardianName: parsed.data.guardianName?.trim() || null,
        contactPersonType: parsed.data.contactPersonType,
        primaryPhoneE164: primaryPhone.e164!,
        guardianPhoneE164: guardianPhone?.e164 ?? null,
        alternatePhoneE164: alternatePhone?.e164 ?? null,
        email: parsed.data.email ? parsed.data.email.trim().toLowerCase() : null,
        courseId: parsed.data.courseId ?? null,
        examYear: parsed.data.examYear ?? null,
        academicCycle: parsed.data.academicCycle ?? null,
        learningMode: parsed.data.learningMode,
        city: parsed.data.city?.trim() || null,
        district: parsed.data.district?.trim() || null,
        preferredLanguage: parsed.data.preferredLanguage,
        preferredCentre: parsed.data.preferredCentre?.trim() || null,
        sourceId: source?.id ?? null,
        campaignName: parsed.data.campaignName?.trim() || null,
        assignedTeamId: initialTeamId,
        assignedAgentId: initialAgentId,
        assignedAt: initialAgentId ? new Date() : null,
        stage: initialAgentId ? "ASSIGNED" : "NEW",
        allowCall: parsed.data.allowCall,
        allowWhatsapp: parsed.data.allowWhatsapp,
        allowEmail: parsed.data.allowEmail,
        consentNotes: parsed.data.consentNotes?.trim() || "Manual CRM entry",
        leadScore: score,
        notes: parsed.data.notes?.trim() || null,
      },
      include: {
        course: { select: { id: true, code: true, name: true } },
        source: { select: { id: true, code: true, name: true } },
        assignedAgent: { select: { id: true, name: true } },
      },
    });

    if (initialAgentId) {
      await tx.leadAssignment.create({
        data: {
          leadId: lead.id,
          fromAgentId: null,
          toAgentId: initialAgentId,
          assignedById: auth.actor.id,
          mode: "MANUAL",
          reason: "Assigned during manual lead creation",
        },
      });
    }

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        leadId: lead.id,
        action: "LEAD_CREATED",
        entityType: "Lead",
        entityId: lead.id,
        summary: `Created lead ${lead.leadCode} (${lead.studentName})`,
      },
      tx,
    );

    return lead;
  });

  return NextResponse.json(
    { merged: false, lead: serializeLeadPhonesForActor(created, auth.actor) },
    { status: 201 },
  );
}
