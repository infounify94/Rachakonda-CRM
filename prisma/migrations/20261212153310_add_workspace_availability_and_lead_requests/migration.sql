-- CreateEnum
CREATE TYPE "AgentAvailability" AS ENUM ('ONLINE', 'ON_BREAK', 'OFFLINE');

-- CreateEnum
CREATE TYPE "LeadRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "availability_status" "AgentAvailability" NOT NULL DEFAULT 'OFFLINE',
ADD COLUMN     "availability_updated_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "lead_requests" (
    "id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "requested_count" INTEGER NOT NULL DEFAULT 15,
    "pending_at_request" INTEGER NOT NULL DEFAULT 0,
    "status" "LeadRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reason" VARCHAR(255),
    "reviewed_by_id" UUID,
    "review_note" VARCHAR(255),
    "assigned_count" INTEGER NOT NULL DEFAULT 0,
    "reviewed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lead_requests_status_created_at_idx" ON "lead_requests"("status", "created_at");

-- CreateIndex
CREATE INDEX "lead_requests_agent_id_status_idx" ON "lead_requests"("agent_id", "status");

-- AddForeignKey
ALTER TABLE "lead_requests" ADD CONSTRAINT "lead_requests_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_requests" ADD CONSTRAINT "lead_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
