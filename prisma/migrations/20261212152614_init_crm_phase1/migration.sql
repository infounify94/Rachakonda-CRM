-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('SUPER_ADMIN', 'ADMIN', 'SUPERVISOR', 'TELECALLER', 'COUNSELLOR', 'MARKETING', 'AUDITOR');

-- CreateEnum
CREATE TYPE "AuthProvider" AS ENUM ('PASSWORD', 'GOOGLE');

-- CreateEnum
CREATE TYPE "LeadStage" AS ENUM ('NEW', 'ASSIGNED', 'ATTEMPTING_CONTACT', 'QUALIFIED_INTERESTED', 'COUNSELLING_BOOKED', 'ADMITTED', 'CLOSED_NOT_CONVERTED');

-- CreateEnum
CREATE TYPE "ContactPersonType" AS ENUM ('STUDENT', 'PARENT_GUARDIAN', 'BOTH');

-- CreateEnum
CREATE TYPE "LearningMode" AS ENUM ('ONLINE', 'OFFLINE', 'HYBRID', 'UNDECIDED');

-- CreateEnum
CREATE TYPE "AssignmentMode" AS ENUM ('MANUAL', 'ROUND_ROBIN', 'COURSE_BASED', 'LANGUAGE_BASED', 'WORKLOAD_BASED', 'SUPERVISOR_REASSIGN');

-- CreateEnum
CREATE TYPE "CallDirection" AS ENUM ('OUTBOUND', 'INBOUND');

-- CreateEnum
CREATE TYPE "CallStatus" AS ENUM ('INITIATED', 'RINGING', 'ANSWERED', 'COMPLETED', 'FAILED', 'MISSED');

-- CreateEnum
CREATE TYPE "ConnectivityDisposition" AS ENUM ('CONNECTED', 'NO_ANSWER', 'BUSY', 'SWITCHED_OFF', 'NOT_REACHABLE', 'OUT_OF_COVERAGE', 'CALL_DECLINED', 'INVALID_NUMBER', 'CALL_DROPPED', 'PROVIDER_FAILURE', 'TECHNICAL_FAILURE');

-- CreateEnum
CREATE TYPE "InterestDisposition" AS ENUM ('HIGHLY_INTERESTED', 'INTERESTED', 'CONSIDERING', 'WANTS_BROCHURE', 'WANTS_DEMO', 'WANTS_COUNSELLING', 'NEEDS_PARENT_DISCUSSION', 'CALLBACK_REQUESTED', 'NOT_INTERESTED', 'ALREADY_ENROLLED_ELSEWHERE', 'NOT_ELIGIBLE', 'WRONG_AUDIENCE', 'DO_NOT_CONTACT');

-- CreateEnum
CREATE TYPE "WhoSpoke" AS ENUM ('STUDENT', 'PARENT_GUARDIAN', 'BOTH', 'OTHER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "DialedNumberType" AS ENUM ('PRIMARY', 'GUARDIAN', 'ALTERNATE');

-- CreateEnum
CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'COMPLETED', 'RESCHEDULED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FollowUpPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(180) NOT NULL,
    "phone_e164" VARCHAR(20),
    "password_hash" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'TELECALLER',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "must_change_password" BOOLEAN NOT NULL DEFAULT true,
    "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "last_login_at" TIMESTAMPTZ(3),
    "max_active_leads" INTEGER NOT NULL DEFAULT 100,
    "preferred_languages" TEXT[] DEFAULT ARRAY['English', 'Telugu']::TEXT[],
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_identities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" "AuthProvider" NOT NULL,
    "provider_user_id" VARCHAR(255) NOT NULL,
    "email_verified" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "refresh_token_hash" VARCHAR(128) NOT NULL,
    "client_type" VARCHAR(20) NOT NULL DEFAULT 'web',
    "device_id" VARCHAR(120),
    "device_name" VARCHAR(120),
    "app_version" VARCHAR(40),
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(255),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "issued_by_id" UUID,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(255),
    "lead_user_id" UUID,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "team_members" (
    "id" UUID NOT NULL,
    "team_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "team_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "courses" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "category" VARCHAR(80) NOT NULL DEFAULT 'Medical/Engineering',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_sources" (
    "id" UUID NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "channel" VARCHAR(40) NOT NULL DEFAULT 'website',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_import_batches" (
    "id" UUID NOT NULL,
    "file_name" VARCHAR(255) NOT NULL,
    "source_id" UUID,
    "campaign_name" VARCHAR(120),
    "consent_basis" VARCHAR(255) NOT NULL,
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "inserted_rows" INTEGER NOT NULL DEFAULT 0,
    "merged_rows" INTEGER NOT NULL DEFAULT 0,
    "skipped_rows" INTEGER NOT NULL DEFAULT 0,
    "invalid_rows" INTEGER NOT NULL DEFAULT 0,
    "imported_by_id" UUID NOT NULL,
    "summary_json" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" UUID NOT NULL,
    "lead_code" VARCHAR(32) NOT NULL,
    "student_name" VARCHAR(160) NOT NULL,
    "guardian_name" VARCHAR(160),
    "contact_person_type" "ContactPersonType" NOT NULL DEFAULT 'STUDENT',
    "primary_phone_e164" VARCHAR(20) NOT NULL,
    "guardian_phone_e164" VARCHAR(20),
    "alternate_phone_e164" VARCHAR(20),
    "email" VARCHAR(180),
    "course_id" UUID,
    "exam_year" INTEGER,
    "academic_cycle" VARCHAR(60),
    "education_level" VARCHAR(80),
    "learning_mode" "LearningMode" NOT NULL DEFAULT 'UNDECIDED',
    "city" VARCHAR(100),
    "preferred_language" VARCHAR(40) NOT NULL DEFAULT 'Telugu',
    "preferred_centre" VARCHAR(100),
    "stage" "LeadStage" NOT NULL DEFAULT 'NEW',
    "latest_connectivity" "ConnectivityDisposition",
    "latest_interest" "InterestDisposition",
    "assigned_agent_id" UUID,
    "assigned_team_id" UUID,
    "assigned_at" TIMESTAMPTZ(3),
    "first_contacted_at" TIMESTAMPTZ(3),
    "last_contacted_at" TIMESTAMPTZ(3),
    "next_follow_up_at" TIMESTAMPTZ(3),
    "total_call_attempts" INTEGER NOT NULL DEFAULT 0,
    "is_dnc" BOOLEAN NOT NULL DEFAULT false,
    "dnc_reason" VARCHAR(255),
    "dnc_updated_at" TIMESTAMPTZ(3),
    "allow_call" BOOLEAN NOT NULL DEFAULT true,
    "allow_whatsapp" BOOLEAN NOT NULL DEFAULT false,
    "allow_email" BOOLEAN NOT NULL DEFAULT false,
    "consent_notes" VARCHAR(255),
    "lead_score" INTEGER NOT NULL DEFAULT 0,
    "source_id" UUID,
    "campaign_name" VARCHAR(120),
    "utm_source" VARCHAR(120),
    "utm_medium" VARCHAR(120),
    "utm_campaign" VARCHAR(120),
    "import_batch_id" UUID,
    "notes" TEXT,
    "custom_fields" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_assignments" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "from_agent_id" UUID,
    "to_agent_id" UUID,
    "assigned_by_id" UUID,
    "mode" "AssignmentMode" NOT NULL,
    "reason" VARCHAR(255),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "call_records" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL DEFAULT 'sandbox',
    "provider_call_ref" VARCHAR(120),
    "idempotency_key" VARCHAR(120),
    "direction" "CallDirection" NOT NULL DEFAULT 'OUTBOUND',
    "dialed_number_type" "DialedNumberType" NOT NULL DEFAULT 'PRIMARY',
    "dialed_phone_e164" VARCHAR(20) NOT NULL,
    "who_spoke" "WhoSpoke" NOT NULL DEFAULT 'UNKNOWN',
    "call_status" "CallStatus" NOT NULL DEFAULT 'INITIATED',
    "connectivity_disposition" "ConnectivityDisposition",
    "interest_disposition" "InterestDisposition",
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ringing_at" TIMESTAMPTZ(3),
    "answered_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "connected_duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "agent_notes" TEXT,
    "is_sandbox" BOOLEAN NOT NULL DEFAULT true,
    "raw_provider_payload" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "call_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "follow_up_tasks" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "assigned_to_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "call_record_id" UUID,
    "idempotency_key" VARCHAR(120),
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "priority" "FollowUpPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "FollowUpStatus" NOT NULL DEFAULT 'PENDING',
    "reason" VARCHAR(255) NOT NULL,
    "notes" TEXT,
    "reschedule_count" INTEGER NOT NULL DEFAULT 0,
    "reschedule_reason" VARCHAR(255),
    "completed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "follow_up_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_id" UUID,
    "lead_id" UUID,
    "action" VARCHAR(80) NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" VARCHAR(80),
    "summary" VARCHAR(255) NOT NULL,
    "metadata" JSONB,
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_role_is_active_idx" ON "users"("role", "is_active");

-- CreateIndex
CREATE INDEX "user_identities_user_id_idx" ON "user_identities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_identities_provider_provider_user_id_key" ON "user_identities"("provider", "provider_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_refresh_token_hash_key" ON "user_sessions"("refresh_token_hash");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_revoked_at_idx" ON "user_sessions"("user_id", "revoked_at");

-- CreateIndex
CREATE INDEX "user_sessions_expires_at_idx" ON "user_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_key" ON "password_reset_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "password_reset_tokens_user_id_used_at_idx" ON "password_reset_tokens"("user_id", "used_at");

-- CreateIndex
CREATE UNIQUE INDEX "teams_name_key" ON "teams"("name");

-- CreateIndex
CREATE INDEX "teams_lead_user_id_idx" ON "teams"("lead_user_id");

-- CreateIndex
CREATE INDEX "team_members_user_id_idx" ON "team_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "team_members_team_id_user_id_key" ON "team_members"("team_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "courses_code_key" ON "courses"("code");

-- CreateIndex
CREATE UNIQUE INDEX "lead_sources_code_key" ON "lead_sources"("code");

-- CreateIndex
CREATE INDEX "lead_import_batches_imported_by_id_idx" ON "lead_import_batches"("imported_by_id");

-- CreateIndex
CREATE INDEX "lead_import_batches_source_id_idx" ON "lead_import_batches"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "leads_lead_code_key" ON "leads"("lead_code");

-- CreateIndex
CREATE UNIQUE INDEX "leads_primary_phone_e164_key" ON "leads"("primary_phone_e164");

-- CreateIndex
CREATE INDEX "leads_stage_is_dnc_idx" ON "leads"("stage", "is_dnc");

-- CreateIndex
CREATE INDEX "leads_assigned_agent_id_stage_idx" ON "leads"("assigned_agent_id", "stage");

-- CreateIndex
CREATE INDEX "leads_course_id_stage_idx" ON "leads"("course_id", "stage");

-- CreateIndex
CREATE INDEX "leads_source_id_created_at_idx" ON "leads"("source_id", "created_at");

-- CreateIndex
CREATE INDEX "leads_next_follow_up_at_idx" ON "leads"("next_follow_up_at");

-- CreateIndex
CREATE INDEX "leads_guardian_phone_e164_idx" ON "leads"("guardian_phone_e164");

-- CreateIndex
CREATE INDEX "leads_created_at_idx" ON "leads"("created_at");

-- CreateIndex
CREATE INDEX "lead_assignments_lead_id_created_at_idx" ON "lead_assignments"("lead_id", "created_at");

-- CreateIndex
CREATE INDEX "lead_assignments_to_agent_id_created_at_idx" ON "lead_assignments"("to_agent_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "call_records_provider_call_ref_key" ON "call_records"("provider_call_ref");

-- CreateIndex
CREATE UNIQUE INDEX "call_records_idempotency_key_key" ON "call_records"("idempotency_key");

-- CreateIndex
CREATE INDEX "call_records_lead_id_started_at_idx" ON "call_records"("lead_id", "started_at");

-- CreateIndex
CREATE INDEX "call_records_agent_id_started_at_idx" ON "call_records"("agent_id", "started_at");

-- CreateIndex
CREATE INDEX "call_records_connectivity_disposition_started_at_idx" ON "call_records"("connectivity_disposition", "started_at");

-- CreateIndex
CREATE UNIQUE INDEX "follow_up_tasks_idempotency_key_key" ON "follow_up_tasks"("idempotency_key");

-- CreateIndex
CREATE INDEX "follow_up_tasks_assigned_to_id_status_due_at_idx" ON "follow_up_tasks"("assigned_to_id", "status", "due_at");

-- CreateIndex
CREATE INDEX "follow_up_tasks_lead_id_status_idx" ON "follow_up_tasks"("lead_id", "status");

-- CreateIndex
CREATE INDEX "follow_up_tasks_due_at_status_idx" ON "follow_up_tasks"("due_at", "status");

-- CreateIndex
CREATE INDEX "audit_logs_lead_id_created_at_idx" ON "audit_logs"("lead_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_created_at_idx" ON "audit_logs"("actor_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_action_created_at_idx" ON "audit_logs"("action", "created_at");

-- AddForeignKey
ALTER TABLE "user_identities" ADD CONSTRAINT "user_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_issued_by_id_fkey" FOREIGN KEY ("issued_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "teams" ADD CONSTRAINT "teams_lead_user_id_fkey" FOREIGN KEY ("lead_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_import_batches" ADD CONSTRAINT "lead_import_batches_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "lead_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_import_batches" ADD CONSTRAINT "lead_import_batches_imported_by_id_fkey" FOREIGN KEY ("imported_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_assigned_agent_id_fkey" FOREIGN KEY ("assigned_agent_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_assigned_team_id_fkey" FOREIGN KEY ("assigned_team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "lead_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_import_batch_id_fkey" FOREIGN KEY ("import_batch_id") REFERENCES "lead_import_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_assignments" ADD CONSTRAINT "lead_assignments_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_assignments" ADD CONSTRAINT "lead_assignments_from_agent_id_fkey" FOREIGN KEY ("from_agent_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_assignments" ADD CONSTRAINT "lead_assignments_to_agent_id_fkey" FOREIGN KEY ("to_agent_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_assignments" ADD CONSTRAINT "lead_assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_records" ADD CONSTRAINT "call_records_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "call_records" ADD CONSTRAINT "call_records_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_tasks" ADD CONSTRAINT "follow_up_tasks_call_record_id_fkey" FOREIGN KEY ("call_record_id") REFERENCES "call_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;
