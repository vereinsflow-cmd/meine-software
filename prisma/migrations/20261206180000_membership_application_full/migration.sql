-- AlterTable
ALTER TABLE "MembershipApplication" ADD COLUMN     "accountHolder" TEXT,
ADD COLUMN     "bylawsConfirmedAt" TIMESTAMPTZ(3),
ADD COLUMN     "city" TEXT,
ADD COLUMN     "country" TEXT,
ADD COLUMN     "customValues" JSONB,
ADD COLUMN     "feeTypeId" TEXT,
ADD COLUMN     "financeAppliedAt" TIMESTAMPTZ(3),
ADD COLUMN     "gender" "Gender",
ADD COLUMN     "guardianConsentAt" TIMESTAMPTZ(3),
ADD COLUMN     "guardianConsentVersion" TEXT,
ADD COLUMN     "guardians" JSONB,
ADD COLUMN     "ibanEncrypted" TEXT,
ADD COLUMN     "ibanMasked" TEXT,
ADD COLUMN     "mandateConsentAt" TIMESTAMPTZ(3),
ADD COLUMN     "mandateId" TEXT,
ADD COLUMN     "mandateText" TEXT,
ADD COLUMN     "mandateTextVersion" TEXT,
ADD COLUMN     "paymentMethod" "PaymentMethod",
ADD COLUMN     "postalCode" TEXT,
ADD COLUMN     "street" TEXT;

-- CreateTable
CREATE TABLE "MemberGuardian" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MemberGuardian_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberGuardian_clubId_memberId_idx" ON "MemberGuardian"("clubId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberGuardian_clubId_id_key" ON "MemberGuardian"("clubId", "id");

-- AddForeignKey
ALTER TABLE "MemberGuardian" ADD CONSTRAINT "MemberGuardian_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberGuardian" ADD CONSTRAINT "MemberGuardian_clubId_memberId_fkey" FOREIGN KEY ("clubId", "memberId") REFERENCES "Member"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Vollständiger Beitrittsantrag (ADR-0030): Längen wie im Formular; Lastschrift nur vollständig (Kontoinhaber, maskierte
-- IBAN, Mandatstext mit Fassung und Zeitpunkt); die verschlüsselte IBAN nie ohne die übrigen Angaben; Zahlweg nur
-- Überweisung oder Lastschrift; Erziehungsberechtigte nur mit Bestätigung.
ALTER TABLE "MembershipApplication" ADD CONSTRAINT "MembershipApplication_address_len" CHECK (
  char_length(coalesce("street", '')) <= 120 AND char_length(coalesce("postalCode", '')) <= 10
  AND char_length(coalesce("city", '')) <= 100 AND char_length(coalesce("country", '')) <= 2
);
ALTER TABLE "MembershipApplication" ADD CONSTRAINT "MembershipApplication_payment_method"
  CHECK ("paymentMethod" IS NULL OR "paymentMethod" IN ('TRANSFER', 'DIRECT_DEBIT'));
ALTER TABLE "MembershipApplication" ADD CONSTRAINT "MembershipApplication_debit" CHECK (
  ("accountHolder" IS NULL) = ("ibanMasked" IS NULL)
  AND ("ibanMasked" IS NULL OR ("mandateText" IS NOT NULL AND "mandateTextVersion" IS NOT NULL AND "mandateConsentAt" IS NOT NULL))
  AND ("ibanEncrypted" IS NULL OR "ibanMasked" IS NOT NULL)
  AND char_length(coalesce("accountHolder", '')) <= 70
);
ALTER TABLE "MembershipApplication" ADD CONSTRAINT "MembershipApplication_guardians"
  CHECK ("guardians" IS NULL OR ("guardianConsentAt" IS NOT NULL AND "guardianConsentVersion" IS NOT NULL));

-- Erziehungsberechtigte: Name Pflicht, Längen wie im Formular, E-Mail klein geschrieben.
ALTER TABLE "MemberGuardian" ADD CONSTRAINT "MemberGuardian_fields" CHECK (
  char_length("name") BETWEEN 1 AND 120
  AND char_length(coalesce("email", '')) <= 254 AND "email" = lower("email")
  AND char_length(coalesce("phone", '')) <= 40
);
