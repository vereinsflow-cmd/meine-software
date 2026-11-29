-- Etappe 14: Erinnerungen und Mahnungen (docs/adr/0017-erinnerungen.md). Unveränderliche Geschichte je Beitrag; Fristen und
-- Mahngebühr in den Finanzeinstellungen.

-- CreateEnum
CREATE TYPE "ReminderChannel" AS ENUM ('EMAIL', 'LETTER');

-- AlterTable
ALTER TABLE "FinanceSettings" ADD COLUMN     "dunningFeeCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reminderAfterDays" INTEGER NOT NULL DEFAULT 14,
ADD COLUMN     "reminderIntervalDays" INTEGER NOT NULL DEFAULT 14;

-- CreateTable
CREATE TABLE "ChargeReminder" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "payerMemberId" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "channel" "ReminderChannel" NOT NULL,
    "deadline" DATE NOT NULL,
    "feeChargeId" TEXT,
    "sentAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentById" TEXT,

    CONSTRAINT "ChargeReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChargeReminder_clubId_chargeId_idx" ON "ChargeReminder"("clubId", "chargeId");

-- CreateIndex
CREATE INDEX "ChargeReminder_clubId_payerMemberId_sentAt_idx" ON "ChargeReminder"("clubId", "payerMemberId", "sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "ChargeReminder_clubId_id_key" ON "ChargeReminder"("clubId", "id");

-- AddForeignKey
ALTER TABLE "ChargeReminder" ADD CONSTRAINT "ChargeReminder_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChargeReminder" ADD CONSTRAINT "ChargeReminder_clubId_chargeId_fkey" FOREIGN KEY ("clubId", "chargeId") REFERENCES "Charge"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;


ALTER TABLE "FinanceSettings" ADD CONSTRAINT "FinanceSettings_reminder_chk"
  CHECK ("reminderAfterDays" BETWEEN 1 AND 365 AND "reminderIntervalDays" BETWEEN 1 AND 365
     AND "dunningFeeCents" BETWEEN 0 AND 100000);

ALTER TABLE "ChargeReminder" ADD CONSTRAINT "ChargeReminder_values_chk"
  CHECK ("level" BETWEEN 1 AND 3);

-- Erinnerungen bleiben, wie sie sind (auch nicht löschen – außer mit dem ganzen Verein).
CREATE FUNCTION "charge_reminder_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() >= 2 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'REMINDER_LOCKED: Eine verschickte Erinnerung bleibt, wie sie ist.' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "ChargeReminder_guard" BEFORE UPDATE OR DELETE ON "ChargeReminder"
  FOR EACH ROW EXECUTE FUNCTION "charge_reminder_guard"();
