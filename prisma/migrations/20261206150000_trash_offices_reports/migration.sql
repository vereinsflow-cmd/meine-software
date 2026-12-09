-- CreateEnum
CREATE TYPE "TaskRecurrence" AS ENUM ('MONTHLY', 'QUARTERLY', 'HALF_YEARLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "MessageReportReason" AS ENUM ('OFFENSIVE', 'HARASSMENT', 'INAPPROPRIATE', 'SPAM', 'OTHER');

-- CreateEnum
CREATE TYPE "MessageReportStatus" AS ENUM ('OPEN', 'CLOSED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'TASK_DUE';
ALTER TYPE "NotificationType" ADD VALUE 'OFFICE_TERM_ENDING';
ALTER TYPE "NotificationType" ADD VALUE 'MESSAGE_REPORTED';

-- AlterTable
ALTER TABLE "ClubMembership" ADD COLUMN     "chatRulesAcceptedAt" TIMESTAMPTZ(3),
ADD COLUMN     "chatRulesVersion" TEXT;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "dueReminderSentAt" TIMESTAMPTZ(3),
ADD COLUMN     "previousTaskId" TEXT,
ADD COLUMN     "recurrence" "TaskRecurrence";

-- CreateTable
CREATE TABLE "MessageReport" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "reporterUserId" TEXT,
    "reason" "MessageReportReason" NOT NULL,
    "note" TEXT,
    "status" "MessageReportStatus" NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMPTZ(3),
    "closedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MessageReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClubOffice" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "electedOn" DATE,
    "termEndsOn" DATE,
    "reminderSentAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ClubOffice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MessageReport_clubId_status_createdAt_idx" ON "MessageReport"("clubId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "MessageReport_clubId_messageId_idx" ON "MessageReport"("clubId", "messageId");

-- CreateIndex
CREATE UNIQUE INDEX "MessageReport_clubId_id_key" ON "MessageReport"("clubId", "id");

-- CreateIndex
CREATE INDEX "ClubOffice_clubId_termEndsOn_idx" ON "ClubOffice"("clubId", "termEndsOn");

-- CreateIndex
CREATE INDEX "ClubOffice_clubId_memberId_idx" ON "ClubOffice"("clubId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "ClubOffice_clubId_id_key" ON "ClubOffice"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Task_previousTaskId_key" ON "Task"("previousTaskId");

-- AddForeignKey
ALTER TABLE "MessageReport" ADD CONSTRAINT "MessageReport_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MessageReport" ADD CONSTRAINT "MessageReport_clubId_messageId_fkey" FOREIGN KEY ("clubId", "messageId") REFERENCES "Message"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubOffice" ADD CONSTRAINT "ClubOffice_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClubOffice" ADD CONSTRAINT "ClubOffice_clubId_memberId_fkey" FOREIGN KEY ("clubId", "memberId") REFERENCES "Member"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ADR-0027: Ämter, Meldungen, Nutzungsregeln – Prüfregeln.
ALTER TABLE "ClubOffice" ADD CONSTRAINT "ClubOffice_title_length"
  CHECK (char_length(btrim("title")) BETWEEN 1 AND 100);
ALTER TABLE "ClubOffice" ADD CONSTRAINT "ClubOffice_term_order"
  CHECK ("electedOn" IS NULL OR "termEndsOn" IS NULL OR "termEndsOn" >= "electedOn");
ALTER TABLE "MessageReport" ADD CONSTRAINT "MessageReport_note_length"
  CHECK ("note" IS NULL OR char_length("note") <= 500);
ALTER TABLE "MessageReport" ADD CONSTRAINT "MessageReport_closed"
  CHECK (("status" = 'OPEN') = ("closedAt" IS NULL));
-- Je Person höchstens eine offene Meldung zu derselben Nachricht.
CREATE UNIQUE INDEX "MessageReport_one_open" ON "MessageReport"("clubId", "messageId", "reporterUserId")
  WHERE "status" = 'OPEN';
ALTER TABLE "ClubMembership" ADD CONSTRAINT "ClubMembership_chat_rules"
  CHECK (("chatRulesAcceptedAt" IS NULL) = ("chatRulesVersion" IS NULL));
-- Eine wiederkehrende Aufgabe braucht eine Frist (die nächste verschiebt sie).
ALTER TABLE "Task" ADD CONSTRAINT "Task_recurrence_due"
  CHECK ("recurrence" IS NULL OR "dueDate" IS NOT NULL);
