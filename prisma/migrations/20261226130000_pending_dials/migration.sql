CREATE TABLE "PendingDial" (
 "id" UUID PRIMARY KEY,
 "agentId" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "leadId" UUID NOT NULL REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE,
 "target" VARCHAR(12) NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE ("leadId","agentId")
);
CREATE INDEX "PendingDial_agentId_createdAt_idx" ON "PendingDial"("agentId","createdAt");
