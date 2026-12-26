ALTER TABLE "StudentInvite" ADD CONSTRAINT "StudentInvite_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE NOT VALID;
CREATE INDEX "StudentInvite_used_expires_idx" ON "StudentInvite" ("used","expires");
