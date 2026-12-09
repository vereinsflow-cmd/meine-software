-- =============================================================================
-- Umfragen und Terminfindung (ADR-0032)
--
-- Neue Tabellen Poll, PollOption, PollVote, Benachrichtigungsart POLL_CREATED und das neue Recht „Umfragen erstellen“
-- (polls:create). Bestehende Vereine bekommen das Recht für die Systemrollen Vereinsadministrator und Vorstand (Verein)
-- sowie Abteilungsleiter (Abteilung) – deckungsgleich mit src/server/permissions/defaults.ts. Eigene Rollen bleiben
-- unangetastet. Mehrfach ausführbar (ON CONFLICT DO NOTHING).
-- =============================================================================

-- CreateEnum
CREATE TYPE "PollKind" AS ENUM ('CHOICE', 'SCHEDULING');

-- CreateEnum
CREATE TYPE "PollResultVisibility" AS ENUM ('ALWAYS', 'AFTER_VOTE', 'AFTER_CLOSE', 'CREATOR_ONLY');

-- CreateEnum
CREATE TYPE "PollAnswer" AS ENUM ('YES', 'MAYBE', 'NO');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'POLL_CREATED';

-- CreateTable
CREATE TABLE "Poll" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "authorUserId" TEXT,
    "kind" "PollKind" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "audience" "MessageAudience" NOT NULL,
    "departmentId" TEXT,
    "eventId" TEXT,
    "multipleChoice" BOOLEAN NOT NULL DEFAULT false,
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "resultVisibility" "PollResultVisibility" NOT NULL DEFAULT 'ALWAYS',
    "closesAt" TIMESTAMPTZ(3) NOT NULL,
    "closedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Poll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PollOption" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT,
    "startsAt" TIMESTAMPTZ(3),

    CONSTRAINT "PollOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PollVote" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "answer" "PollAnswer" NOT NULL DEFAULT 'YES',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PollVote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Poll_clubId_closesAt_idx" ON "Poll"("clubId", "closesAt");

-- CreateIndex
CREATE UNIQUE INDEX "Poll_clubId_id_key" ON "Poll"("clubId", "id");

-- CreateIndex
CREATE INDEX "PollOption_clubId_pollId_idx" ON "PollOption"("clubId", "pollId");

-- CreateIndex
CREATE UNIQUE INDEX "PollOption_clubId_id_key" ON "PollOption"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PollOption_pollId_position_key" ON "PollOption"("pollId", "position");

-- CreateIndex
CREATE INDEX "PollVote_clubId_pollId_idx" ON "PollVote"("clubId", "pollId");

-- CreateIndex
CREATE INDEX "PollVote_clubId_userId_idx" ON "PollVote"("clubId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "PollVote_clubId_id_key" ON "PollVote"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PollVote_optionId_userId_key" ON "PollVote"("optionId", "userId");

-- AddForeignKey
ALTER TABLE "Poll" ADD CONSTRAINT "Poll_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Poll" ADD CONSTRAINT "Poll_clubId_departmentId_fkey" FOREIGN KEY ("clubId", "departmentId") REFERENCES "Department"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Poll" ADD CONSTRAINT "Poll_clubId_eventId_fkey" FOREIGN KEY ("clubId", "eventId") REFERENCES "Event"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollOption" ADD CONSTRAINT "PollOption_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollOption" ADD CONSTRAINT "PollOption_clubId_pollId_fkey" FOREIGN KEY ("clubId", "pollId") REFERENCES "Poll"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollVote" ADD CONSTRAINT "PollVote_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollVote" ADD CONSTRAINT "PollVote_clubId_pollId_fkey" FOREIGN KEY ("clubId", "pollId") REFERENCES "Poll"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollVote" ADD CONSTRAINT "PollVote_clubId_optionId_fkey" FOREIGN KEY ("clubId", "optionId") REFERENCES "PollOption"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollVote" ADD CONSTRAINT "PollVote_clubId_userId_fkey" FOREIGN KEY ("clubId", "userId") REFERENCES "ClubMembership"("clubId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prüfregeln
ALTER TABLE "Poll" ADD CONSTRAINT "Poll_title_chk" CHECK (char_length(btrim("title")) BETWEEN 1 AND 200);
ALTER TABLE "Poll" ADD CONSTRAINT "Poll_description_chk" CHECK ("description" IS NULL OR char_length("description") <= 2000);
-- Zielgruppe: ganzer Verein, Abteilung oder Teilnehmer einer Veranstaltung – jeweils mit genau dem passenden Verweis.
ALTER TABLE "Poll" ADD CONSTRAINT "Poll_audience_chk" CHECK (
  ("audience" = 'ALL_MEMBERS' AND "departmentId" IS NULL AND "eventId" IS NULL)
  OR ("audience" = 'DEPARTMENT' AND "departmentId" IS NOT NULL AND "eventId" IS NULL)
  OR ("audience" = 'EVENT_PARTICIPANTS' AND "eventId" IS NOT NULL AND "departmentId" IS NULL)
);
-- Terminfindung: je Option ja / vielleicht / nein – „mehrere Antworten“ gibt es nur bei der Umfrage.
ALTER TABLE "Poll" ADD CONSTRAINT "Poll_multiple_chk" CHECK ("kind" = 'CHOICE' OR NOT "multipleChoice");
ALTER TABLE "PollOption" ADD CONSTRAINT "PollOption_value_chk" CHECK (
  ("label" IS NOT NULL AND char_length(btrim("label")) BETWEEN 1 AND 200) OR "startsAt" IS NOT NULL
);
ALTER TABLE "PollOption" ADD CONSTRAINT "PollOption_position_chk" CHECK ("position" >= 0);

-- Recht „Umfragen erstellen“: Katalog (Modul und Beschreibung wörtlich aus src/server/permissions/catalog.ts) …
INSERT INTO "Permission" ("key", "module", "description") VALUES
  ('polls:create', 'Kommunikation', 'Umfragen erstellen')
ON CONFLICT ("key") DO NOTHING;

-- … und die Systemrollen bestehender Vereine.
INSERT INTO "RolePermission" ("clubId", "roleId", "permissionKey", "scope")
SELECT r."clubId", r."id", 'polls:create',
       (CASE WHEN r."key" = 'DEPARTMENT_LEAD' THEN 'DEPARTMENT' ELSE 'CLUB' END)::"PermissionScope"
FROM "Role" r
WHERE r."isSystem" AND r."key" IN ('CLUB_ADMIN', 'BOARD', 'DEPARTMENT_LEAD')
ON CONFLICT ("roleId", "permissionKey") DO NOTHING;
