ALTER TABLE "users" ADD COLUMN "reporting_to_id" UUID REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "leads"
  ADD COLUMN "admission_form_submitted_at" TIMESTAMPTZ(3),
  ADD COLUMN "admission_form_submitted_by_id" UUID REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "committed_fee_inr" INTEGER,
  ADD COLUMN "batch_preference" VARCHAR(100);
ALTER TABLE "admission_records"
  ADD COLUMN "converted_by_agent_id" UUID REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "converted_team_id" UUID REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD COLUMN "credit_overridden" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "users_reporting_to_id_idx" ON "users"("reporting_to_id");
CREATE INDEX "admission_records_converted_by_agent_id_idx" ON "admission_records"("converted_by_agent_id");
CREATE INDEX "admission_records_converted_team_id_idx" ON "admission_records"("converted_team_id");
