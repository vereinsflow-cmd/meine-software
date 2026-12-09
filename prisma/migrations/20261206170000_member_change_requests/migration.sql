-- CreateEnum
CREATE TYPE "MemberChangeRequestKind" AS ENUM ('CONTACT', 'BANK');

-- CreateEnum
CREATE TYPE "MemberChangeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "MemberChangeRequest" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "kind" "MemberChangeRequestKind" NOT NULL,
    "status" "MemberChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "changes" JSONB,
    "accountHolder" TEXT,
    "ibanEncrypted" TEXT,
    "ibanMasked" TEXT,
    "consentText" TEXT,
    "consentVersion" TEXT,
    "consentedAt" TIMESTAMPTZ(3),
    "requestedById" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "decidedById" TEXT,
    "rejectionReason" TEXT,
    "mandateId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MemberChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberChangeRequest_clubId_status_idx" ON "MemberChangeRequest"("clubId", "status");

-- CreateIndex
CREATE INDEX "MemberChangeRequest_clubId_memberId_idx" ON "MemberChangeRequest"("clubId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberChangeRequest_clubId_id_key" ON "MemberChangeRequest"("clubId", "id");

-- AddForeignKey
ALTER TABLE "MemberChangeRequest" ADD CONSTRAINT "MemberChangeRequest_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberChangeRequest" ADD CONSTRAINT "MemberChangeRequest_clubId_memberId_fkey" FOREIGN KEY ("clubId", "memberId") REFERENCES "Member"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Selbstpflege mit Freigabe (ADR-0029): höchstens ein offener Antrag je Mitglied und Art; entschieden heißt mit Zeitpunkt;
-- Kontowechsel braucht Kontoinhaber, maskierte IBAN und Zustimmung, die verschlüsselte IBAN nur solange er offen ist.
CREATE UNIQUE INDEX "MemberChangeRequest_one_pending" ON "MemberChangeRequest"("clubId", "memberId", "kind")
  WHERE "status" = 'PENDING';
ALTER TABLE "MemberChangeRequest" ADD CONSTRAINT "MemberChangeRequest_decided"
  CHECK (("status" = 'PENDING') = ("decidedAt" IS NULL));
ALTER TABLE "MemberChangeRequest" ADD CONSTRAINT "MemberChangeRequest_contact"
  CHECK ("kind" <> 'CONTACT' OR ("changes" IS NOT NULL AND "ibanEncrypted" IS NULL AND "ibanMasked" IS NULL));
ALTER TABLE "MemberChangeRequest" ADD CONSTRAINT "MemberChangeRequest_bank"
  CHECK ("kind" <> 'BANK' OR (
    "accountHolder" IS NOT NULL AND "ibanMasked" IS NOT NULL AND "consentText" IS NOT NULL
    AND "consentVersion" IS NOT NULL AND "consentedAt" IS NOT NULL
    AND (("status" = 'PENDING') = ("ibanEncrypted" IS NOT NULL))
  ));
ALTER TABLE "MemberChangeRequest" ADD CONSTRAINT "MemberChangeRequest_reason_length"
  CHECK ("rejectionReason" IS NULL OR char_length("rejectionReason") <= 500);
ALTER TABLE "MemberChangeRequest" ADD CONSTRAINT "MemberChangeRequest_holder_length"
  CHECK ("accountHolder" IS NULL OR char_length("accountHolder") BETWEEN 1 AND 70);
