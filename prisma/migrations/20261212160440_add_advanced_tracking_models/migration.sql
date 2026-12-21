-- CreateEnum
CREATE TYPE "CounsellingStatus" AS ENUM ('BOOKED', 'ATTENDED', 'NO_SHOW', 'CANCELLED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "break_allowance_minutes" INTEGER NOT NULL DEFAULT 45;

-- CreateTable
CREATE TABLE "agent_presence_logs" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "AgentAvailability" NOT NULL,
    "reason" VARCHAR(120),
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "agent_presence_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "counselling_bookings" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "counsellor_id" UUID,
    "booked_by_id" UUID NOT NULL,
    "scheduled_at" TIMESTAMPTZ(3) NOT NULL,
    "mode" "LearningMode" NOT NULL DEFAULT 'OFFLINE',
    "centre_name" VARCHAR(100),
    "status" "CounsellingStatus" NOT NULL DEFAULT 'BOOKED',
    "attended_at" TIMESTAMPTZ(3),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "counselling_bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admission_records" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "course_id" UUID,
    "admitted_by_id" UUID NOT NULL,
    "batch_name" VARCHAR(100),
    "academic_cycle" VARCHAR(60),
    "fee_amount_inr" INTEGER,
    "enrolled_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "telecalling_influenced" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admission_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_presence_logs_user_id_started_at_idx" ON "agent_presence_logs"("user_id", "started_at");

-- CreateIndex
CREATE INDEX "agent_presence_logs_status_ended_at_idx" ON "agent_presence_logs"("status", "ended_at");

-- CreateIndex
CREATE INDEX "counselling_bookings_lead_id_scheduled_at_idx" ON "counselling_bookings"("lead_id", "scheduled_at");

-- CreateIndex
CREATE INDEX "counselling_bookings_status_scheduled_at_idx" ON "counselling_bookings"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "admission_records_lead_id_idx" ON "admission_records"("lead_id");

-- CreateIndex
CREATE INDEX "admission_records_course_id_enrolled_at_idx" ON "admission_records"("course_id", "enrolled_at");

-- CreateIndex
CREATE INDEX "admission_records_telecalling_influenced_enrolled_at_idx" ON "admission_records"("telecalling_influenced", "enrolled_at");

-- AddForeignKey
ALTER TABLE "agent_presence_logs" ADD CONSTRAINT "agent_presence_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counselling_bookings" ADD CONSTRAINT "counselling_bookings_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counselling_bookings" ADD CONSTRAINT "counselling_bookings_counsellor_id_fkey" FOREIGN KEY ("counsellor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "counselling_bookings" ADD CONSTRAINT "counselling_bookings_booked_by_id_fkey" FOREIGN KEY ("booked_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission_records" ADD CONSTRAINT "admission_records_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission_records" ADD CONSTRAINT "admission_records_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission_records" ADD CONSTRAINT "admission_records_admitted_by_id_fkey" FOREIGN KEY ("admitted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
