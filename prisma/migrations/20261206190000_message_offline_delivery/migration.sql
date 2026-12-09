-- Rundschreiben auch an Mitglieder ohne Konto (ADR-0031): Zustellweg je Empfänger, Schalter je Nachricht, Abmeldung am Mitglied.
-- CreateEnum
CREATE TYPE "MessageChannel" AS ENUM ('APP', 'EMAIL', 'LETTER', 'SKIPPED', 'UNREACHABLE');

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "circularEmailOptOutAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "offlineEmail" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "offlineLetters" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MessageRecipient" ADD COLUMN     "channel" "MessageChannel" NOT NULL DEFAULT 'APP',
ADD COLUMN     "unsubscribeTokenHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "MessageRecipient_unsubscribeTokenHash_key" ON "MessageRecipient"("unsubscribeTokenHash");

-- CreateIndex
CREATE INDEX "MessageRecipient_channel_emailStatus_idx" ON "MessageRecipient"("channel", "emailStatus");


-- Nur Empfänger in der App haben ein Konto; E-Mail-Stand und Abmeldelink gibt es nur beim Weg E-Mail.
ALTER TABLE "MessageRecipient" ADD CONSTRAINT "MessageRecipient_channel_user_check"
  CHECK ("channel" = 'APP' OR "userId" IS NULL);
ALTER TABLE "MessageRecipient" ADD CONSTRAINT "MessageRecipient_channel_email_check"
  CHECK ("channel" = 'EMAIL' OR ("emailStatus" = 'NONE' AND "unsubscribeTokenHash" IS NULL));
