-- =============================================================================
-- B1: Geschlecht am Mitglied, Sportart-Bezeichnung an der Abteilung, vereinseigene Mitgliederfelder (ADR-0028)
-- Ein Feld mit Werten lässt sich nicht hart löschen (Fremdschlüssel NO ACTION – geprüft am Ende der Anweisung, damit das Löschen eines ganzen Vereins weiter kaskadiert) – nur archivieren.
-- =============================================================================

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'DIVERSE', 'UNSPECIFIED');

-- CreateEnum
CREATE TYPE "CustomFieldType" AS ENUM ('TEXT', 'NUMBER', 'DATE', 'BOOLEAN', 'SELECT');

-- CreateEnum
CREATE TYPE "CustomFieldVisibility" AS ENUM ('ADMIN_ONLY', 'MEMBER_VISIBLE', 'MEMBER_EDITABLE');

-- AlterTable
ALTER TABLE "Department" ADD COLUMN     "reportName" TEXT;

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "gender" "Gender";

-- CreateTable
CREATE TABLE "MemberCustomField" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" "CustomFieldType" NOT NULL,
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "required" BOOLEAN NOT NULL DEFAULT false,
    "visibility" "CustomFieldVisibility" NOT NULL DEFAULT 'ADMIN_ONLY',
    "askOnApplication" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MemberCustomField_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberCustomFieldValue" (
    "clubId" TEXT NOT NULL,
    "fieldId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MemberCustomFieldValue_pkey" PRIMARY KEY ("clubId","fieldId","memberId")
);

-- CreateIndex
CREATE INDEX "MemberCustomField_clubId_archivedAt_sortOrder_idx" ON "MemberCustomField"("clubId", "archivedAt", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "MemberCustomField_clubId_id_key" ON "MemberCustomField"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MemberCustomField_clubId_label_key" ON "MemberCustomField"("clubId", "label");

-- CreateIndex
CREATE INDEX "MemberCustomFieldValue_clubId_memberId_idx" ON "MemberCustomFieldValue"("clubId", "memberId");

-- AddForeignKey
ALTER TABLE "MemberCustomField" ADD CONSTRAINT "MemberCustomField_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberCustomFieldValue" ADD CONSTRAINT "MemberCustomFieldValue_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberCustomFieldValue" ADD CONSTRAINT "MemberCustomFieldValue_clubId_fieldId_fkey" FOREIGN KEY ("clubId", "fieldId") REFERENCES "MemberCustomField"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberCustomFieldValue" ADD CONSTRAINT "MemberCustomFieldValue_clubId_memberId_fkey" FOREIGN KEY ("clubId", "memberId") REFERENCES "Member"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Plausibilitäten (zusätzlich zur Prüfung im Dienst)
ALTER TABLE "MemberCustomField"
  ADD CONSTRAINT "MemberCustomField_label_check" CHECK (char_length(btrim("label")) BETWEEN 1 AND 60),
  ADD CONSTRAINT "MemberCustomField_options_check" CHECK (
    ("type" = 'SELECT' AND cardinality("options") BETWEEN 1 AND 50)
    OR ("type" <> 'SELECT' AND cardinality("options") = 0)
  ),
  ADD CONSTRAINT "MemberCustomField_sortOrder_check" CHECK ("sortOrder" >= 0);

ALTER TABLE "MemberCustomFieldValue"
  ADD CONSTRAINT "MemberCustomFieldValue_value_check" CHECK (char_length("value") BETWEEN 1 AND 500);

ALTER TABLE "Department"
  ADD CONSTRAINT "Department_reportName_check" CHECK ("reportName" IS NULL OR char_length("reportName") BETWEEN 1 AND 100);
