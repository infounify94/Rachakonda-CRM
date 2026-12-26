import {canCreateEmployee} from "@/lib/activity";
import {canDeleteStaff} from "@/lib/staff-policy";
import { singleMode } from "@/server/auth/single";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { startOfIstDay } from "@/lib/date-ist";
import { normalizeIndianPhone } from "@/lib/phone";
import { generateTemporaryPassword, hashPassword } from "@/server/auth/password";
import { requireApiAuth } from "@/server/auth/rbac";
import { writeAuditLog } from "@/server/modules/audit";
import { loggedCall } from "@/server/modules/admissions/progress";

export const dynamic = "force-dynamic";

const createUserSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().trim().email().max(180),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,39}$/,
    "Username must be 3–40 letters, numbers, dots, underscores or hyphens. Start with a letter or number.").optional(),
  phone: z.string().optional().nullable(),
  role: z.enum([
    "ADMIN",
    "SUPERVISOR",
    "TELECALLER",
    "COUNSELLOR",
    "MARKETING",
    "AUDITOR",
  ]),
  teamId: z.string().uuid().optional().nullable(),
  reportingToId:z.string().uuid().nullable().optional(),
  maxActiveLeads: z.number().int().min(0).max(5000).default(100),
  preferredLanguages: z.array(z.string().min(2)).default(["Telugu", "English"]),
  temporaryPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Include at least one uppercase letter")
    .regex(/[a-z]/, "Include at least one lowercase letter")
    .regex(/[0-9!@#$%^&*]/, "Include at least one digit or symbol")
    .refine((v) => Buffer.byteLength(v) <= 72, "Password must be 72 bytes or fewer")
    .optional(),
});

const patchUserSchema = z.object({
  userId: z.string().uuid(),
  isActive: z.boolean().optional(),
  role: z
    .enum([
      "SUPER_ADMIN",
      "ADMIN",
      "SUPERVISOR",
      "TELECALLER",
      "COUNSELLOR",
      "MARKETING",
      "AUDITOR",
    ])
    .optional(),
  teamId: z.string().uuid().nullable().optional(),
  reportingToId:z.string().uuid().nullable().optional(),
  maxActiveLeads: z.number().int().min(0).max(5000).optional(),
});

export async function GET(request: Request) {
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  // Non-admins get only basic active agent directory (for assignment dropdowns & filters)
  const canManage = auth.actor.role === "SUPER_ADMIN" || auth.actor.role === "ADMIN";
  const canInspectDirectory = auth.actor.role==="COUNSELLOR" || canManage || auth.actor.role === "SUPERVISOR";
  const teamScope = auth.actor.role === "SUPERVISOR" ? {teamId: {in: [...auth.actor.teamIds, ...auth.actor.ledTeamIds]}} : undefined;
  const users = await prisma.user.findMany({
    where: {
      deletedAt:null,
      ...(auth.actor.role==="COUNSELLOR"?{role:{not:"SUPER_ADMIN"}}:{}),
      ...(teamScope ? {teamMemberships:{some:teamScope}} : canInspectDirectory ? {} :
        auth.actor.role==="TELECALLER" ? {id:auth.actor.id} : {isActive:true}),
    },
    select: {
      id: true,
      name: true,
      email: canInspectDirectory,
      identities: canManage ? { where: { provider: "PASSWORD" }, select: { providerUserId: true } } : false,
      phoneE164: canManage, reportingToId:canManage,
      role: true,
      isActive: true,
      mustChangePassword: canManage,
      maxActiveLeads: canInspectDirectory,
      preferredLanguages: true,
      lastLoginAt: canManage,
      teamMemberships: {
        where: teamScope,
        select: { team: { select: { id: true, name: true, isActive: true, leadUserId:canManage } } },
      },
      _count: canInspectDirectory
        ? {
            select: {
              assignedLeads: { where: { isDnc: false, stage: {notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"]} } },
              sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } } },
            },
          }
        : undefined,
    },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
  });

  let breakdownMap = new Map<
    string,
    { untouched: number; warm: number; overdue: number; notConnected: number; callsToday: number; idleWithWork: boolean }
  >();

  if (canInspectDirectory && users.length > 0) {
    const ids = users.map((u) => u.id);
    const now = new Date();
    const startToday = startOfIstDay(now);
    const [untouchedRows, warmRows, notConnRows, overdueRows, callsTodayRows] = await Promise.all([
      prisma.lead.groupBy({
        by: ["assignedAgentId"],
        where: {
          assignedAgentId: { in: ids },
          isDnc: false,
          allowCall: true,
          latestConnectivity: null,
          stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
        },
        _count: { _all: true },
      }),
      prisma.lead.groupBy({
        by: ["assignedAgentId"],
        where: {
          assignedAgentId: { in: ids },
          isDnc: false,
          latestInterest: {
            in: [
              "HIGHLY_INTERESTED",
              "INTERESTED",
              "WANTS_BROCHURE",
              "WANTS_DEMO",
              "WANTS_COUNSELLING",
              "NEEDS_PARENT_DISCUSSION",
              "CALLBACK_REQUESTED",
            ],
          },
          stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
        },
        _count: { _all: true },
      }),
      prisma.lead.groupBy({
        by: ["assignedAgentId"],
        where: {
          assignedAgentId: { in: ids },
          isDnc: false,
          latestConnectivity: {
            in: ["NO_ANSWER", "BUSY", "SWITCHED_OFF", "NOT_REACHABLE", "OUT_OF_COVERAGE", "CALL_DROPPED"],
          },
          stage: { notIn: ["ADMITTED", "CLOSED_NOT_CONVERTED"] },
        },
        _count: { _all: true },
      }),
      prisma.followUpTask.groupBy({
        by: ["assignedToId"],
        where: { assignedToId: { in: ids }, status: "PENDING", dueAt: { lt: now } },
        _count: { _all: true },
      }),
      prisma.callRecord.groupBy({
        by: ["agentId"],
        where: { agentId: { in: ids }, startedAt: { gte: startToday }, ...loggedCall },
        _count: { _all: true },
      }),
    ]);

    const toMap = (rows: { _count: { _all: number }; [k: string]: unknown }[], key: string) =>
      new Map(rows.map((r) => [String(r[key] ?? ""), r._count._all]));
    const uMap = toMap(untouchedRows, "assignedAgentId");
    const wMap = toMap(warmRows, "assignedAgentId");
    const nMap = toMap(notConnRows, "assignedAgentId");
    const oMap = toMap(overdueRows, "assignedToId");
    const cMap = toMap(callsTodayRows, "agentId");

    for (const u of users) {
      const untouched = uMap.get(u.id) ?? 0;
      const warm = wMap.get(u.id) ?? 0;
      const overdue = oMap.get(u.id) ?? 0;
      const notConnected = nMap.get(u.id) ?? 0;
      const callsToday = cMap.get(u.id) ?? 0;
      const idleWithWork =
        u.isActive &&
        ["TELECALLER", "COUNSELLOR"].includes(u.role) &&
        callsToday === 0 &&
        untouched + warm + overdue > 0;
      breakdownMap.set(u.id, { untouched, warm, overdue, notConnected, callsToday, idleWithWork });
    }
  }

  return NextResponse.json({
    users: users.map(({ identities, ...user }) => ({
      ...user,
      username: identities?.find((identity) => !identity.providerUserId.includes("@"))?.providerUserId,
      ...(canInspectDirectory ? { queueBreakdown: breakdownMap.get(user.id) ?? null } : {}),
    })),
  });
}

async function validManager(role:string,id?:string|null){
  if(!id)return true;
  const expected=role==="TELECALLER"?"SUPERVISOR":role==="SUPERVISOR"?"ADMIN":null;
  return !!expected && !!await prisma.user.findFirst({where:{id,role:expected,isActive:true}});
}
const invalidManager=()=>NextResponse.json({message:"Select an active manager of the appropriate role."},{status:400});

export async function POST(request: Request) {
  if (singleMode()) return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  const auth = await requireApiAuth(request);
  if ("errorResponse" in auth) return auth.errorResponse;

  const isSupervisor = auth.actor.role === "SUPERVISOR";
  const isAdmin = ["SUPER_ADMIN", "ADMIN"].includes(auth.actor.role);
  if (!isAdmin && !isSupervisor && auth.actor.role!=="COUNSELLOR") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "You do not have permission to create staff accounts" },
      { status: 403 },
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: parsed.error.issues[0]?.message ?? "Invalid user data" },
      { status: 400 },
    );
  }

  if(!canCreateEmployee(auth.actor.role,parsed.data.role))return NextResponse.json({message:"Only callers and team leads may be created."},{status:403});
  // Supervisors can ONLY create TELECALLER accounts inside their own led/member team.
  let effectiveTeamId = parsed.data.teamId ?? null;
  let effectiveReportingToId = parsed.data.reportingToId ?? null;
  if (isSupervisor) {
    if (parsed.data.role !== "TELECALLER") {
      return NextResponse.json(
        { error: "FORBIDDEN", message: "Team Leads can only create Telecaller accounts for their team." },
        { status: 403 },
      );
    }
    const ownTeams = Array.from(new Set([...auth.actor.ledTeamIds, ...auth.actor.teamIds]));
    if (ownTeams.length === 0) {
      return NextResponse.json(
        { error: "TEAM_REQUIRED", message: "Create your team first before adding Telecaller accounts." },
        { status: 400 },
      );
    }
    if (!effectiveTeamId) effectiveTeamId = ownTeams[0];
    if (!ownTeams.includes(effectiveTeamId)) {
      return NextResponse.json(
        { error: "FORBIDDEN", message: "You can only add Telecallers to your own team." },
        { status: 403 },
      );
    }
    effectiveReportingToId = auth.actor.id;
  }

  if (!await validManager(parsed.data.role, effectiveReportingToId)) return invalidManager();
  const email = parsed.data.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: "EMAIL_EXISTS", message: "A staff account with this email already exists" },
      { status: 409 },
    );
  }

  const phoneNorm = parsed.data.phone ? normalizeIndianPhone(parsed.data.phone) : null;
  if (phoneNorm && !phoneNorm.valid) {
    return NextResponse.json(
      { error: "INVALID_PHONE", message: phoneNorm.error ?? "Invalid phone" },
      { status: 400 },
    );
  }

  const tempPassword = parsed.data.temporaryPassword || generateTemporaryPassword();
  const passwordHash = await hashPassword(tempPassword);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name: parsed.data.name.trim(),
        email,
        phoneE164: phoneNorm?.e164 ?? null,
        passwordHash,
        reportingToId: effectiveReportingToId,
        role: parsed.data.role,
        isActive: true,
        mustChangePassword: true,
        maxActiveLeads: parsed.data.maxActiveLeads,
        preferredLanguages: parsed.data.preferredLanguages,
        createdById: auth.actor.id,
        identities: {
          create: {
            provider: "PASSWORD",
            providerUserId: parsed.data.username ?? email,
            emailVerified: false,
          },
        },
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        mustChangePassword: true,
      },
    });

    if (effectiveTeamId) {
      await tx.teamMember.create({
        data: { teamId: effectiveTeamId, userId: user.id },
      });
    }

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "USER_PROVISIONED",
        entityType: "User",
        entityId: user.id,
        summary: `Admin created staff account ${user.email} (${user.role})`,
      },
      tx,
    );

    return user;
  }).catch(error => {
    if (error?.code === "P2002") return null;
    throw error;
  });
  if (!created) return NextResponse.json({ error: "IDENTITY_EXISTS",
    message: "That email or username is already in use." }, { status: 409 });

  return NextResponse.json(
    {
      user: created,
      temporaryPassword: tempPassword,
      notice: "Share this temporary password securely. Staff must change it on first login.",
    },
    { status: 201 },
  );
}

export async function PATCH(request: Request) {
  if (singleMode()) return NextResponse.json({ error: "DISABLED" }, { status: 404 });
  const auth = await requireApiAuth(request, { permission: "users:manage" });
  if ("errorResponse" in auth) return auth.errorResponse;

  const body = await request.json().catch(() => null);
  const parsed = patchUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "VALIDATION_ERROR", message: "Invalid update payload" },
      { status: 400 },
    );
  }

  if (parsed.data.role === "SUPER_ADMIN" && auth.actor.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Only Super Admin can assign SUPER_ADMIN role" },
      { status: 403 },
    );
  }

  const targetUser = await prisma.user.findUnique({
    where: { id: parsed.data.userId, deletedAt:null },
    select: { id: true, role: true },
  });
  if (!targetUser) {
    return NextResponse.json({ error: "NOT_FOUND", message: "User not found" }, { status: 404 });
  }
  if (targetUser.id === auth.actor.id && (parsed.data.isActive === false ||
      (parsed.data.role && parsed.data.role !== targetUser.role))) {
    return NextResponse.json({ message: "You cannot disable yourself or change your own role." }, { status: 403 });
  }
  if (targetUser.role === "SUPER_ADMIN" && auth.actor.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Only Super Admin can modify a Super Admin account" },
      { status: 403 },
    );
  }

  if (parsed.data.teamId) {
    const teamExists = await prisma.team.findUnique({ where: { id: parsed.data.teamId }, select: { id: true } });
    if (!teamExists) {
      return NextResponse.json({ error: "INVALID_TEAM", message: "Selected team does not exist." }, { status: 400 });
    }
  }
  if(parsed.data.reportingToId===parsed.data.userId ||
    !await validManager(parsed.data.role??targetUser.role,parsed.data.reportingToId))return invalidManager();
  const updated = await prisma.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: parsed.data.userId, deletedAt:null },
      data: {
        reportingToId:parsed.data.reportingToId!==undefined ? parsed.data.reportingToId :
          parsed.data.role && parsed.data.role!==targetUser.role ? null : undefined,
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        ...(parsed.data.role !== undefined ? { role: parsed.data.role } : {}),
        ...(parsed.data.maxActiveLeads !== undefined
          ? { maxActiveLeads: parsed.data.maxActiveLeads }
          : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        maxActiveLeads: true,
      },
    });

    if (parsed.data.teamId !== undefined) {
      await tx.teamMember.deleteMany({ where: { userId: user.id } });
      if (parsed.data.teamId) {
        await tx.teamMember.create({
          data: { teamId: parsed.data.teamId, userId: user.id },
        });
      }
    }

    if (parsed.data.isActive === false) {
      await tx.userSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    await writeAuditLog(
      {
        actorId: auth.actor.id,
        action: "USER_UPDATED",
        entityType: "User",
        entityId: user.id,
        summary: `Updated staff account ${user.email} (active=${user.isActive}, role=${user.role})`,
      },
      tx,
    );

    return user;
  });

  return NextResponse.json({ user: updated });
}


const deletion = z.object({userId:z.string().uuid(),confirmEmail:z.string().trim().max(180)});

export async function DELETE(request:Request) {
  if (singleMode()) return NextResponse.json({error:"DISABLED"},{status:404});
  const auth=await requireApiAuth(request,{permission:"users:manage"});
  if ("errorResponse" in auth) return auth.errorResponse;
  const parsed=deletion.safeParse(await request.json().catch(()=>null));
  if (!parsed.success) return NextResponse.json({message:"Enter the employee email to confirm."},{status:400});
  const {userId,confirmEmail}=parsed.data;
  const fail=(message:string,status=409)=>NextResponse.json({message},{status});
  try {
    return await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const target=await tx.user.findUnique({where:{id:userId,deletedAt:null},
        select:{id:true,name:true,role:true,email:true,reportingToId:true,_count:{select:{
          assignedLeads:{where:{isDnc:false,stage:{notIn:["ADMITTED","CLOSED_NOT_CONVERTED"]}}},
          followUpsAssigned:{where:{status:"PENDING"}},counsellingAssigned:{where:{status:"BOOKED"}},
          directReports:{where:{deletedAt:null}},ledTeams:true,
        }}}});
      if(!target) return fail("Employee no longer exists.",404);
      if(!canDeleteStaff(auth.actor,target)) return fail("You cannot delete this account.",403);
      if(target.email.toLowerCase()!==confirmEmail.toLowerCase()) return fail("Confirmation email does not match.",400);
      const counts=target._count;
      const transfer=target.role==="TELECALLER" && (counts.assignedLeads+counts.followUpsAssigned+counts.counsellingAssigned)>0;
      if(counts.directReports || counts.ledTeams || (!transfer && Object.values(counts).some(n=>n>0))) {
        return fail(`Resolve or transfer work before deleting. Open students ${counts.assignedLeads}, callbacks ${counts.followUpsAssigned}, visits ${counts.counsellingAssigned}, direct reports ${counts.directReports}, teams led ${counts.ledTeams}. Disable now to block login.`);
      }
      if(transfer){
        const teams=await tx.team.findMany({where:{isActive:true,leadUser:{role:"SUPERVISOR",isActive:true,deletedAt:null},
          members:{some:{userId}}},select:{id:true,leadUserId:true}});
        const team=teams.length===1?teams[0]:teams.find(t=>t.leadUserId===target.reportingToId);
        if(!team?.leadUserId)return fail("Set an active Team Lead and team membership before deleting.");
        const to=team.leadUserId;
        const open=await tx.lead.findMany({where:{assignedAgentId:userId,OR:[
          {stage:{notIn:["ADMITTED","CLOSED_NOT_CONVERTED"]}},
          {followUpTasks:{some:{status:"PENDING"}}},{counsellingBookings:{some:{status:"BOOKED"}}}
        ]},select:{id:true,assignedTeamId:true}});
        if(open.some(l=>l.assignedTeamId && !teams.some(t=>t.id===l.assignedTeamId && t.leadUserId===to)))
          return fail("Multiple team owners detected. Transfer other teams’ students first.");
        const ids=open.map(l=>l.id);
        await tx.lead.updateMany({where:{id:{in:ids},assignedAgentId:userId},data:{assignedAgentId:to,assignedAt:new Date()}});
        await tx.lead.updateMany({where:{id:{in:ids},assignedTeamId:null},data:{assignedTeamId:team.id}});
        await tx.leadAssignment.createMany({data:ids.map(leadId=>({leadId,fromAgentId:userId,toAgentId:to,assignedById:auth.actor.id,mode:"MANUAL" as const,reason:"Staff deletion handoff"}))});
        await tx.followUpTask.updateMany({where:{assignedToId:userId,status:"PENDING"},data:{assignedToId:to}});
        await tx.counsellingBooking.updateMany({where:{counsellorId:userId,status:"BOOKED"},data:{counsellorId:to}});
        await writeAuditLog({actorId:auth.actor.id,entityType:"User",entityId:userId,action:"PIPELINE_TRANSFERRED",summary:`Transferred ${ids.length} students and open tasks to ${to}`},tx);
      }
      const now=new Date();
      await tx.userSession.updateMany({where:{userId,revokedAt:null},data:{revokedAt:now}});
      await tx.passwordResetToken.updateMany({where:{userId,usedAt:null},data:{usedAt:now}});
      await tx.userIdentity.deleteMany({where:{userId}});
      await tx.teamMember.deleteMany({where:{userId}});
      await tx.leadRequest.updateMany({where:{agentId:userId,status:"PENDING"},
        data:{status:"REJECTED",reviewedAt:now,reviewedById:auth.actor.id,reviewNote:"Staff account deleted"}});
      await tx.user.update({where:{id:userId},data:{
        deletedAt:now,isActive:false,availabilityStatus:"OFFLINE",passwordHash:null,
        email:`deleted-${userId}@deleted.invalid`,phoneE164:null,reportingToId:null,
      }});
      await writeAuditLog({actorId:auth.actor.id,entityType:"User",entityId:userId,action:"STAFF_ACCOUNT_DELETED",
        summary:`Deleted staff login for ${target.name} (${target.role}). Activity retained.`},tx);
      return NextResponse.json({deleted:true});
    },{isolationLevel:"Serializable"});
  } catch(error) {
    if(error instanceof Error && "code" in error && ["P2034","P2010","P2002"].includes(String(error.code)))
      return fail("Account changed. Refresh the staff directory and try again.");
    throw error;
  }
}
