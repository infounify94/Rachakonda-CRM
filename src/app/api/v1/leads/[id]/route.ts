import {effort} from "@/server/modules/admissions/effort";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildLeadScopeWhere, hasPermission, isAdminRole, requireApiAuth } from "@/server/auth/rbac";
import { formatPhoneDisplay } from "@/lib/phone";
import { writeAuditLog } from "@/server/modules/audit";
import {
  computeRuleBasedLeadScore,
  serializeLeadPhonesForActor,
} from "@/server/modules/leads/lead-utils";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const dynamic = "force-dynamic";

const updateLeadSchema = z.object({
  studentName: z.string().min(2).max(160).optional(),
  guardianName: z.string().max(160).optional().nullable(),
  contactPersonType: z.enum(["STUDENT", "PARENT_GUARDIAN", "BOTH"]).optional(),
  stage: z
    .enum([
      "NEW",
      "ASSIGNED",
      "ATTEMPTING_CONTACT",
      "QUALIFIED_INTERESTED",
      "COUNSELLING_BOOKED",
      "ADMITTED",
      "CLOSED_NOT_CONVERTED",
    ])
    .optional(),
  courseId: z.string().uuid().optional().nullable(),
  examYear: z.number().int().min(2024).max(2035).optional().nullable(),
  academicCycle: z.string().max(60).optional().nullable(),
  learningMode: z.enum(["ONLINE", "OFFLINE", "HYBRID", "UNDECIDED"]).optional(),
  city: z.string().max(100).optional().nullable(),
  district: z.string().max(100).optional().nullable(),
  mandal: z.string().max(100).optional().nullable(),
  villageTown: z.string().max(120).optional().nullable(),
  schoolCollege: z.string().max(160).optional().nullable(),
  preferredCollege: z.string().max(160).optional().nullable(),
  educationLevel: z.string().max(80).optional().nullable(),
  coachingType: z.enum(["FREE", "PAID", "UNDECIDED"]).optional(),
  entranceExamScore: z.string().max(80).optional().nullable(),
  entranceExamRank: z.number().int().min(1).max(2000000).optional().nullable(),
  eligibilityStatus: z.enum(["PENDING", "ELIGIBLE", "NOT_ELIGIBLE"]).optional(),
  preferredLanguage: z.string().max(40).optional(),
  preferredCentre: z.string().max(100).optional().nullable(),
  isDnc: z.boolean().optional(),
  dncReason: z.string().max(255).optional().nullable(),
  allowCall: z.boolean().optional(),
  allowWhatsapp: z.boolean().optional(),
  allowEmail: z.boolean().optional(),
  notes: z.string().max(3000).optional().nullable(),
  stageChangeReason: z.string().max(255).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "INVALID_ID", message: "Invalid lead identifier" }, { status: 400 });
  }
  const scopeWhere = buildLeadScopeWhere(auth.actor);

  const lead = await prisma.lead.findFirst({
    where: {
      AND: [{ id }, scopeWhere],
    },
    include: {
      course: true,
      source: true,
      importBatch:{select:{fileName:true}},
      registrationPayments:{where:{status:"ADMIN_APPROVED"},select:{amountInr:true}},
      assignedAgent: { select: { id: true, name: true, email: true, role: true } },
      assignedTeam: { select: { id: true, name: true } },
      callRecords: {
        where: auth.actor.role === "TELECALLER" ? { agentId:auth.actor.id } : auth.actor.role==="COUNSELLOR"?{agent:{role:{not:"SUPER_ADMIN"}}}:undefined,
        orderBy: { startedAt: "desc" },
        include: { agent: { select: { id: true, name: true } } },
      },
      followUpTasks: {
        orderBy: [{ status: "asc" }, { dueAt: "asc" }],
        include: {
          assignedTo: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
        },
      },
      assignments: {
        where:auth.actor.role==="COUNSELLOR"?{assignedBy:{role:{not:"SUPER_ADMIN"}}}:undefined,
        orderBy: { createdAt: "desc" },
        include: {
          fromAgent: { select: { id: true, name: true } },
          toAgent: { select: { id: true, name: true } },
          assignedBy: { select: { id: true, name: true } },
        },
      },
      counsellingBookings: {
        orderBy: { scheduledAt: "desc" },
        include: {
          bookedBy: { select: { id: true, name: true } },
        },
      },
      admissions: {
        orderBy: { enrolledAt: "desc" },
        include: {
          course: { select: { code: true, name: true } },
          convertedByAgent:{select:{name:true}},
          admittedBy: { select: { id: true, name: true } },
        },
      },
      auditLogs: {
        omit: {metadata: !isAdminRole(auth.actor.role), ipAddress: !isAdminRole(auth.actor.role)},
        where: auth.actor.role === "TELECALLER" ? { actorId:auth.actor.id } : auth.actor.role==="COUNSELLOR"?{actor:{role:{not:"SUPER_ADMIN"}}}:undefined,
        orderBy: { createdAt: "desc" },
        take: 40,
        include: { actor: { select: { id: true, name: true } } },
      },
    },
  });

  if (!lead) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "Lead not found or access denied" },
      { status: 404 },
    );
  }

  const scoreInfo = computeRuleBasedLeadScore({
    isDnc: lead.isDnc,
    allowCall: lead.allowCall,
    courseId: lead.courseId,
    examYear: lead.examYear,
    city: lead.city,
    guardianPhoneE164: lead.guardianPhoneE164,
    email: lead.email,
    learningMode: lead.learningMode,
  });

  // Build unified chronological timeline
  type TimelineEntry = {
    id: string;
    type: "call" | "follow_up" | "assignment" | "counselling" | "audit";
    timestamp: string;
    title: string;
    subtitle: string;
    actorName: string;
    metadata?: Record<string, unknown>;
  };

  // After handoff, share conversation context without exposing raw call metadata or dialed numbers.
  const prior=auth.actor.role==="TELECALLER"?await prisma.callRecord.findMany({
    where:{leadId:lead.id,lead:{assignedAgentId:auth.actor.id},agentId:{not:auth.actor.id},provider:"manual",isSandbox:false,connectivityDisposition:{not:null}},
    select:{id:true,startedAt:true,connectivityDisposition:true,interestDisposition:true,whoSpoke:true,agentNotes:true,connectedDurationSeconds:true,agent:{select:{name:true}}}
  }):[];
  const timeline: TimelineEntry[] = [
    ...prior.map(c=>({id:"call-"+c.id,type:"call" as const,timestamp:c.startedAt.toISOString(),actorName:c.agent.name,
      title:"Previous call · "+c.connectivityDisposition,subtitle:[c.interestDisposition,c.whoSpoke,c.connectedDurationSeconds+"s",c.agentNotes].filter(Boolean).join(" · ")})),
    ...lead.callRecords.map((c) => ({
      id: `call-${c.id}`,
      type: "call" as const,
      timestamp: c.startedAt.toISOString(),
      title: `${c.provider === "manual" ? "Manual call" : "Call"} (${c.connectivityDisposition ?? c.callStatus})${c.isSandbox ? " [TEST MODE]" : ""}`,
      subtitle: [
        c.interestDisposition ? `Interest: ${c.interestDisposition}` : null,
        `Spoke with: ${c.whoSpoke}`,
        c.connectedDurationSeconds ? `Reported duration: ${c.connectedDurationSeconds}s` : null,
        c.agentNotes ? `Notes: ${c.agentNotes}` : null,
      ]
        .filter(Boolean)
        .join(" • "),
      actorName: c.agent.name,
    })),
    ...lead.followUpTasks.map((f) => ({
      id: `followup-${f.id}`,
      type: "follow_up" as const,
      timestamp: f.createdAt.toISOString(),
      title: `Follow-up ${f.status} (${f.priority})`,
      subtitle: `Due: ${f.dueAt.toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST • ${f.reason}`,
      actorName: f.createdBy.name,
    })),
    ...lead.assignments.map((a) => ({
      id: `assign-${a.id}`,
      type: "assignment" as const,
      timestamp: a.createdAt.toISOString(),
      title: `Assigned to ${a.toAgent?.name ?? "Unassigned"} (${a.mode})`,
      subtitle: a.reason ?? "Ownership updated",
      actorName: a.assignedBy?.name ?? "System",
    })),
    ...lead.counsellingBookings.map((b) => ({
      id: `counselling-${b.id}`,
      type: "counselling" as const,
      timestamp: b.scheduledAt.toISOString(),
      title: `Counselling ${b.status} (${b.mode})`,
      subtitle: `${b.centreName ?? "Main Campus"}${b.notes ? ` • ${b.notes}` : ""}`,
      actorName: b.bookedBy?.name ?? "Admissions Desk",
    })),
    ...lead.admissions.map((adm) => ({
      id: `admission-${adm.id}`,
      type: "counselling" as const,
      timestamp: adm.enrolledAt.toISOString(),
      title: `Admission Confirmed${adm.telecallingInfluenced ? " (Telecalling-Influenced)" : ""}`,
      subtitle: `${adm.course?.code ?? "Course"} • ${adm.studentIdCode ? `ID: ${adm.studentIdCode} • ` : ""}${adm.coachingType} • ${adm.batchName ?? "Enrolled"}`,
      actorName: adm.admittedBy?.name ?? "Admissions Desk",
    })),
    ...lead.auditLogs.map((al) => ({
      id: `audit-${al.id}`,
      type: "audit" as const,
      timestamp: al.createdAt.toISOString(),
      title: al.action,
      subtitle: al.summary,
      actorName: al.actor?.name ?? "System",
    })),
  ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const canViewUnmasked = hasPermission(auth.actor.role, "leads:unmasked_phone");
  const safeCallRecords = lead.callRecords.map((c) => ({
    ...c,
    dialedPhoneE164: canViewUnmasked ? c.dialedPhoneE164 : formatPhoneDisplay(c.dialedPhoneE164, true),
    rawProviderPayload: canViewUnmasked ? c.rawProviderPayload : null,
  }));

  return NextResponse.json({
    lead: {
      ...serializeLeadPhonesForActor({ ...lead, callRecords: safeCallRecords }, auth.actor),
      effort:effort(lead.callRecords.filter(c=>c.provider==="manual"),lead.counsellingBookings,lead.followUpTasks),
      approved:lead.registrationPayments.reduce((sum,p)=>sum+p.amountInr,0),
      admissionId:lead.admissions[0]?.id,credited:lead.admissions[0]?.convertedByAgent?.name,
      sourceFile:lead.importBatch?.fileName,
      canConfirm:auth.actor.role==="SUPER_ADMIN" && lead.coachingType==="FREE",
      scoreBreakdown: scoreInfo.breakdown,
    },
    timeline,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  if (auth.actor.role === "MARKETING" || auth.actor.role === "AUDITOR") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Your role does not have permission to edit student leads" },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "INVALID_ID", message: "Invalid lead identifier" }, { status: 400 });
  }
  const scopeWhere = buildLeadScopeWhere(auth.actor);
  const existing = await prisma.lead.findFirst({ where: { AND: [{ id }, scopeWhere] } });

  if (!existing) {
    return NextResponse.json(
      { error: "NOT_FOUND", message: "Lead not found or access denied" },
      { status: 404 },
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = updateLeadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid update" },
      { status: 400 },
    );
  }

  const d = parsed.data;
  if(d.stage && d.stage!==existing.stage && (d.stage==="ADMITTED" || existing.stage==="ADMITTED"))
    return NextResponse.json({message:"Use the confirmed admission workflow."},{status:409});
  const canClearDnc = isAdminRole(auth.actor.role) || auth.actor.role === "SUPERVISOR";
  if ((d.isDnc === false && existing.isDnc) || (d.allowCall === true && existing.isDnc)) {
    if (!canClearDnc) {
      return NextResponse.json(
        { error: "FORBIDDEN", message: "Only Admin or Supervisor can clear Do Not Contact suppression" },
        { status: 403 },
      );
    }
  }

  const nextIsDnc = d.isDnc ?? existing.isDnc;
  const nextAllowCall = nextIsDnc ? false : d.allowCall ?? existing.allowCall;

  const { score } = computeRuleBasedLeadScore({
    isDnc: nextIsDnc,
    allowCall: nextAllowCall,
    courseId: d.courseId !== undefined ? d.courseId : existing.courseId,
    examYear: d.examYear !== undefined ? d.examYear : existing.examYear,
    city: d.city !== undefined ? d.city : existing.city,
    guardianPhoneE164: existing.guardianPhoneE164,
    email: existing.email,
    learningMode: d.learningMode ?? existing.learningMode,
  });

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.lead.update({
      where: { id: existing.id },
      data: {
        studentName: d.studentName ?? existing.studentName,
        guardianName: d.guardianName !== undefined ? d.guardianName : existing.guardianName,
        contactPersonType: d.contactPersonType ?? existing.contactPersonType,
        stage: d.stage,
        courseId: d.courseId !== undefined ? d.courseId : existing.courseId,
        examYear: d.examYear !== undefined ? d.examYear : existing.examYear,
        academicCycle: d.academicCycle !== undefined ? d.academicCycle : existing.academicCycle,
        learningMode: d.learningMode ?? existing.learningMode,
        city: d.city !== undefined ? d.city : existing.city,
        district: d.district !== undefined ? d.district : existing.district,
        mandal: d.mandal !== undefined ? d.mandal : existing.mandal,
        villageTown: d.villageTown !== undefined ? d.villageTown : existing.villageTown,
        schoolCollege: d.schoolCollege !== undefined ? d.schoolCollege : existing.schoolCollege,
        preferredCollege: d.preferredCollege !== undefined ? d.preferredCollege : existing.preferredCollege,
        educationLevel: d.educationLevel !== undefined ? d.educationLevel : existing.educationLevel,
        coachingType: d.coachingType ?? existing.coachingType,
        entranceExamScore: d.entranceExamScore !== undefined ? d.entranceExamScore : existing.entranceExamScore,
        entranceExamRank: d.entranceExamRank !== undefined ? d.entranceExamRank : existing.entranceExamRank,
        eligibilityStatus: d.eligibilityStatus ?? existing.eligibilityStatus,
        preferredLanguage: d.preferredLanguage ?? existing.preferredLanguage,
        preferredCentre: d.preferredCentre !== undefined ? d.preferredCentre : existing.preferredCentre,
        isDnc: nextIsDnc,
        dncReason: nextIsDnc ? (d.dncReason ?? existing.dncReason ?? "Marked DNC") : null,
        dncUpdatedAt: d.isDnc !== undefined ? new Date() : existing.dncUpdatedAt,
        allowCall: nextAllowCall,
        allowWhatsapp: nextIsDnc ? false : d.allowWhatsapp ?? existing.allowWhatsapp,
        allowEmail: nextIsDnc ? false : d.allowEmail ?? existing.allowEmail,
        notes: d.notes !== undefined ? d.notes : existing.notes,
        leadScore: score,
      },
    });

    if (d.stage && d.stage !== existing.stage) {
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          leadId: existing.id,
          action: "LEAD_STAGE_CHANGED",
          entityType: "Lead",
          entityId: existing.id,
          summary: `Stage changed: ${existing.stage} → ${d.stage}${d.stageChangeReason ? ` (${d.stageChangeReason})` : ""}`,
        },
        tx,
      );
    }

    if (d.isDnc !== undefined && d.isDnc !== existing.isDnc) {
      await writeAuditLog(
        {
          actorId: auth.actor.id,
          leadId: existing.id,
          action: d.isDnc ? "LEAD_DNC_ENABLED" : "LEAD_DNC_CLEARED",
          entityType: "Lead",
          entityId: existing.id,
          summary: d.isDnc
            ? `Suppressed lead (Do Not Contact): ${d.dncReason ?? "Requested opt-out"}`
            : "Cleared Do Not Contact suppression",
        },
        tx,
      );
    }

    return saved;
  });

  return NextResponse.json({ lead: serializeLeadPhonesForActor(updated, auth.actor) });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAuth(request, { permission: "leads:delete" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const { id } = await context.params;
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: "INVALID_ID", message: "Invalid lead identifier" }, { status: 400 });
  }

  const existing = await prisma.lead.findUnique({
    where: { id },
    select: {
      id: true,
      leadCode: true,
      stage: true,
      _count: { select: { admissions: true, registrationPayments: true } },
    },
  });
  if (!existing) {
    return NextResponse.json({ error: "NOT_FOUND", message: "Lead not found" }, { status: 404 });
  }
  if (existing.stage === "ADMITTED" || existing._count.admissions > 0 || existing._count.registrationPayments > 0) {
    return NextResponse.json(
      { error: "PROTECTED_RECORD", message: "Cannot delete admitted students or leads with payment receipts." },
      { status: 409 },
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.auditLog.updateMany({ where: { leadId: id }, data: { leadId: null } });
    await tx.leadAssignment.deleteMany({ where: { leadId: id } });
    await tx.followUpTask.deleteMany({ where: { leadId: id } });
    await tx.counsellingBooking.deleteMany({ where: { leadId: id } });
    await tx.callRecord.deleteMany({ where: { leadId: id } });
    await tx.lead.delete({ where: { id } });
    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "LEAD_DELETED",
        entityType: "Lead",
        summary: `Deleted lead ${existing.leadCode}`,
        metadata: { leadCode: existing.leadCode },
      },
      tx,
    );
  });

  return NextResponse.json({ ok: true, deletedId: id, leadCode: existing.leadCode });
}
