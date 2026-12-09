-- CreateEnum
CREATE TYPE "MemberResignationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "MemberResignation" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "status" "MemberResignationStatus" NOT NULL DEFAULT 'PENDING',
    "declaredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveOn" DATE NOT NULL,
    "rule" TEXT NOT NULL,
    "reason" TEXT,
    "declaredById" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "decidedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MemberResignation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberResignation_clubId_status_idx" ON "MemberResignation"("clubId", "status");

-- CreateIndex
CREATE INDEX "MemberResignation_clubId_memberId_idx" ON "MemberResignation"("clubId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberResignation_clubId_id_key" ON "MemberResignation"("clubId", "id");

-- AddForeignKey
ALTER TABLE "MemberResignation" ADD CONSTRAINT "MemberResignation_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberResignation" ADD CONSTRAINT "MemberResignation_clubId_memberId_fkey" FOREIGN KEY ("clubId", "memberId") REFERENCES "Member"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Austritt selbst erklären (ADR-0026): höchstens eine offene Erklärung je Mitglied; Grund kurz; entschieden heißt mit Zeitpunkt.
CREATE UNIQUE INDEX "MemberResignation_one_pending" ON "MemberResignation"("clubId", "memberId")
  WHERE "status" = 'PENDING';
ALTER TABLE "MemberResignation" ADD CONSTRAINT "MemberResignation_reason_length"
  CHECK ("reason" IS NULL OR char_length("reason") <= 500);
ALTER TABLE "MemberResignation" ADD CONSTRAINT "MemberResignation_rule_length"
  CHECK (char_length("rule") BETWEEN 1 AND 200);
ALTER TABLE "MemberResignation" ADD CONSTRAINT "MemberResignation_decided"
  CHECK (("status" = 'PENDING') = ("decidedAt" IS NULL));
