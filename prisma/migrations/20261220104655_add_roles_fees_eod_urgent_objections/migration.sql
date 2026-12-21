-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING_TL', 'TL_VERIFIED', 'ADMIN_APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "EodStatus" AS ENUM ('SUBMITTED', 'REVIEWED');

-- AlterTable
ALTER TABLE "call_records" ADD COLUMN     "objection_tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "is_urgent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "last_called_by_id" UUID,
ADD COLUMN     "lock_expires_at" TIMESTAMPTZ(3),
ADD COLUMN     "school_college" VARCHAR(160);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "daily_call_target" INTEGER NOT NULL DEFAULT 65,
ADD COLUMN     "daily_fee_target_inr" INTEGER NOT NULL DEFAULT 5000,
ADD COLUMN     "daily_visit_target" INTEGER NOT NULL DEFAULT 3;

-- CreateTable
CREATE TABLE "registration_payments" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "amount_inr" INTEGER NOT NULL DEFAULT 2500,
    "payment_method" VARCHAR(40) NOT NULL DEFAULT 'UPI',
    "utr_reference" VARCHAR(120),
    "receipt_file_name" VARCHAR(255),
    "receipt_mime_type" VARCHAR(100),
    "receipt_storage_path" VARCHAR(500),
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING_TL',
    "tl_reviewed_by_id" UUID,
    "tl_note" VARCHAR(255),
    "tl_reviewed_at" TIMESTAMPTZ(3),
    "admin_reviewed_by_id" UUID,
    "admin_note" VARCHAR(255),
    "admin_reviewed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "registration_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eod_reports" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "team_id" UUID,
    "report_date" VARCHAR(10) NOT NULL,
    "role_scope" VARCHAR(24) NOT NULL DEFAULT 'TELECALLER',
    "calls_made" INTEGER NOT NULL DEFAULT 0,
    "connected_calls" INTEGER NOT NULL DEFAULT 0,
    "interested_count" INTEGER NOT NULL DEFAULT 0,
    "visits_booked" INTEGER NOT NULL DEFAULT 0,
    "visits_attended" INTEGER NOT NULL DEFAULT 0,
    "fees_uploaded_inr" INTEGER NOT NULL DEFAULT 0,
    "summary_notes" TEXT,
    "status" "EodStatus" NOT NULL DEFAULT 'SUBMITTED',
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "eod_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "registration_payments_lead_id_created_at_idx" ON "registration_payments"("lead_id", "created_at");

-- CreateIndex
CREATE INDEX "registration_payments_status_created_at_idx" ON "registration_payments"("status", "created_at");

-- CreateIndex
CREATE INDEX "registration_payments_uploaded_by_id_created_at_idx" ON "registration_payments"("uploaded_by_id", "created_at");

-- CreateIndex
CREATE INDEX "eod_reports_team_id_report_date_idx" ON "eod_reports"("team_id", "report_date");

-- CreateIndex
CREATE INDEX "eod_reports_status_report_date_idx" ON "eod_reports"("status", "report_date");

-- CreateIndex
CREATE UNIQUE INDEX "eod_reports_user_id_report_date_key" ON "eod_reports"("user_id", "report_date");

-- CreateIndex
CREATE INDEX "leads_is_urgent_is_dnc_next_follow_up_at_idx" ON "leads"("is_urgent", "is_dnc", "next_follow_up_at");

-- CreateIndex
CREATE INDEX "leads_last_called_by_id_idx" ON "leads"("last_called_by_id");

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_last_called_by_id_fkey" FOREIGN KEY ("last_called_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_payments" ADD CONSTRAINT "registration_payments_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_payments" ADD CONSTRAINT "registration_payments_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_payments" ADD CONSTRAINT "registration_payments_tl_reviewed_by_id_fkey" FOREIGN KEY ("tl_reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "registration_payments" ADD CONSTRAINT "registration_payments_admin_reviewed_by_id_fkey" FOREIGN KEY ("admin_reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eod_reports" ADD CONSTRAINT "eod_reports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eod_reports" ADD CONSTRAINT "eod_reports_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eod_reports" ADD CONSTRAINT "eod_reports_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
