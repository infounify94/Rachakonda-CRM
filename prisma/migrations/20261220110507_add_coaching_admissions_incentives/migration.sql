-- CreateEnum
CREATE TYPE "CoachingType" AS ENUM ('FREE', 'PAID', 'UNDECIDED');

-- CreateEnum
CREATE TYPE "EligibilityStatus" AS ENUM ('PENDING', 'ELIGIBLE', 'NOT_ELIGIBLE');

-- AlterTable
ALTER TABLE "admission_records" ADD COLUMN     "coaching_type" "CoachingType" NOT NULL DEFAULT 'FREE',
ADD COLUMN     "student_id_code" VARCHAR(40);

-- AlterTable
ALTER TABLE "leads" ADD COLUMN     "application_no" VARCHAR(40),
ADD COLUMN     "coaching_type" "CoachingType" NOT NULL DEFAULT 'FREE',
ADD COLUMN     "district" VARCHAR(100),
ADD COLUMN     "eligibility_status" "EligibilityStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "entrance_exam_rank" INTEGER,
ADD COLUMN     "entrance_exam_score" VARCHAR(80),
ADD COLUMN     "mandal" VARCHAR(100),
ADD COLUMN     "preferred_college" VARCHAR(160),
ADD COLUMN     "village_town" VARCHAR(120);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "incentive_per_admission_inr" INTEGER NOT NULL DEFAULT 250,
ADD COLUMN     "incentive_per_visit_inr" INTEGER NOT NULL DEFAULT 50;

-- CreateIndex
CREATE UNIQUE INDEX "admission_records_student_id_code_key" ON "admission_records"("student_id_code");

-- CreateIndex
CREATE UNIQUE INDEX "leads_application_no_key" ON "leads"("application_no");

