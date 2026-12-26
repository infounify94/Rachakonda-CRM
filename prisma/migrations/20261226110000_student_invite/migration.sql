CREATE TABLE "StudentInvite" (
 "leadId" uuid PRIMARY KEY,
 "digest" text UNIQUE NOT NULL,
 "ownerId" uuid NOT NULL,
 "expires" timestamp(3) NOT NULL,
 "used" boolean NOT NULL DEFAULT false,
 "address" text,
 "idLastFour" text
);
