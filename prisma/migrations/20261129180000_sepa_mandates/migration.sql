-- Etappe 11: Lastschrift – Einstellungen (Gläubiger-ID, Einzugskonto) und Mandate (docs/adr/0016-lastschrift.md).
--
-- Die Datenbank sichert: Referenz, Mitglied, Konto und Unterschrift eines Mandats bleiben, wie sie sind (ein neues Konto ist
-- ein neues Mandat); widerrufen ist endgültig; je Mitglied höchstens ein geltendes Mandat; die IBAN nur verschlüsselt.

-- CreateEnum
CREATE TYPE "SepaMandateStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- AlterTable
ALTER TABLE "FinanceSettings" ADD COLUMN     "sepaAccountId" TEXT,
ADD COLUMN     "sepaBic" TEXT,
ADD COLUMN     "sepaCreditorId" TEXT,
ADD COLUMN     "sepaCreditorName" TEXT,
ADD COLUMN     "sepaIbanEncrypted" TEXT,
ADD COLUMN     "sepaIbanMasked" TEXT,
ADD COLUMN     "sepaPrenotificationDays" INTEGER NOT NULL DEFAULT 14;

-- CreateTable
CREATE TABLE "SepaMandate" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "signedOn" DATE NOT NULL,
    "accountHolder" TEXT NOT NULL,
    "ibanEncrypted" TEXT NOT NULL,
    "ibanMasked" TEXT NOT NULL,
    "ibanHash" TEXT NOT NULL,
    "bic" TEXT,
    "bankName" TEXT,
    "status" "SepaMandateStatus" NOT NULL DEFAULT 'ACTIVE',
    "firstCollectedOn" DATE,
    "lastCollectedOn" DATE,
    "revokedAt" TIMESTAMPTZ(3),
    "revokedReason" TEXT,
    "revokedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "SepaMandate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SepaMandate_clubId_memberId_idx" ON "SepaMandate"("clubId", "memberId");

-- CreateIndex
CREATE INDEX "SepaMandate_clubId_ibanHash_idx" ON "SepaMandate"("clubId", "ibanHash");

-- CreateIndex
CREATE UNIQUE INDEX "SepaMandate_clubId_id_key" ON "SepaMandate"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SepaMandate_clubId_reference_key" ON "SepaMandate"("clubId", "reference");

-- AddForeignKey
ALTER TABLE "SepaMandate" ADD CONSTRAINT "SepaMandate_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SepaMandate" ADD CONSTRAINT "SepaMandate_clubId_memberId_fkey" FOREIGN KEY ("clubId", "memberId") REFERENCES "Member"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- Prüfungen
-- -----------------------------------------------------------------------------

-- Gläubiger-ID: Land, Prüfziffern, Geschäftsbereich, Kennung (in Deutschland 18 Zeichen „DE98ZZZ09999999999“).
ALTER TABLE "FinanceSettings" ADD CONSTRAINT "FinanceSettings_sepa_chk"
  CHECK (("sepaCreditorId" IS NULL OR "sepaCreditorId" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$')
     AND ("sepaCreditorName" IS NULL OR char_length(btrim("sepaCreditorName")) BETWEEN 2 AND 70)
     AND ("sepaIbanEncrypted" IS NULL) = ("sepaIbanMasked" IS NULL)
     AND ("sepaBic" IS NULL OR "sepaBic" ~ '^[A-Z0-9]{8}([A-Z0-9]{3})?$')
     AND "sepaPrenotificationDays" BETWEEN 1 AND 30);

ALTER TABLE "SepaMandate" ADD CONSTRAINT "SepaMandate_values_chk"
  CHECK ("reference" ~ '^[A-Za-z0-9+?/:().,''-]{1,35}$'
     AND char_length(btrim("accountHolder")) BETWEEN 2 AND 70
     AND char_length("ibanMasked") <= 50 AND "ibanHash" ~ '^[0-9a-f]{64}$'
     AND ("bic" IS NULL OR "bic" ~ '^[A-Z0-9]{8}([A-Z0-9]{3})?$')
     AND ("bankName" IS NULL OR char_length("bankName") <= 100)
     AND (("status" = 'REVOKED') = ("revokedAt" IS NOT NULL))
     AND ("revokedReason" IS NULL OR char_length(btrim("revokedReason")) BETWEEN 2 AND 300)
     AND ("firstCollectedOn" IS NULL OR "firstCollectedOn" >= "signedOn")
     AND ("lastCollectedOn" IS NULL OR "lastCollectedOn" >= "firstCollectedOn"));

-- Höchstens ein geltendes Mandat je Mitglied.
CREATE UNIQUE INDEX "SepaMandate_one_active" ON "SepaMandate"("clubId", "memberId") WHERE "status" = 'ACTIVE';

-- Unveränderlich bis auf „widerrufen“ und die Tage des ersten/letzten Einzugs; widerrufen ist endgültig. Löschen nie
-- (Nachweis: Mandate sind nach dem letzten Einzug noch mindestens 14 Monate aufzubewahren).
CREATE FUNCTION "sepa_mandate_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'MANDATE_LOCKED: Ein Mandat bleibt erhalten – widerrufe es stattdessen.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'revokedAt' - 'revokedReason' - 'revokedById' - 'firstCollectedOn' - 'lastCollectedOn')
     <> (to_jsonb(OLD) - 'status' - 'revokedAt' - 'revokedReason' - 'revokedById' - 'firstCollectedOn' - 'lastCollectedOn') THEN
    RAISE EXCEPTION 'MANDATE_LOCKED: Ein Mandat lässt sich nicht ändern – für ein neues Konto ein neues Mandat anlegen.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" = 'REVOKED' AND NEW."status" <> 'REVOKED' THEN
    RAISE EXCEPTION 'MANDATE_LOCKED: Ein widerrufenes Mandat gilt nicht wieder – bitte ein neues anlegen.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "SepaMandate_guard" BEFORE UPDATE OR DELETE ON "SepaMandate"
  FOR EACH ROW EXECUTE FUNCTION "sepa_mandate_guard"();
