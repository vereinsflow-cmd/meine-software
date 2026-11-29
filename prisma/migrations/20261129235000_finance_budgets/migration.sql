-- Finanzen Etappe 19: Töpfe (docs/adr/0020-toepfe.md).

-- CreateTable
CREATE TABLE "FinanceBudget" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "year" INTEGER,
    "departmentId" TEXT,
    "eventId" TEXT,
    "amountCents" INTEGER NOT NULL,
    "includeIncome" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "FinanceBudget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FinanceBudget_clubId_id_key" ON "FinanceBudget"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceBudget_clubId_departmentId_year_key" ON "FinanceBudget"("clubId", "departmentId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceBudget_clubId_eventId_key" ON "FinanceBudget"("clubId", "eventId");

-- AddForeignKey
ALTER TABLE "FinanceBudget" ADD CONSTRAINT "FinanceBudget_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceBudget" ADD CONSTRAINT "FinanceBudget_clubId_departmentId_fkey" FOREIGN KEY ("clubId", "departmentId") REFERENCES "Department"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceBudget" ADD CONSTRAINT "FinanceBudget_clubId_eventId_fkey" FOREIGN KEY ("clubId", "eventId") REFERENCES "Event"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Genau ein Ziel: Abteilung mit Jahr oder Veranstaltung ohne Jahr. Betrag 0 bis 1.000.000 €, Notiz höchstens 300 Zeichen.
ALTER TABLE "FinanceBudget" ADD CONSTRAINT "FinanceBudget_target_chk"
  CHECK (("departmentId" IS NOT NULL AND "eventId" IS NULL AND "year" BETWEEN 2000 AND 2100)
         OR ("departmentId" IS NULL AND "eventId" IS NOT NULL AND "year" IS NULL));
ALTER TABLE "FinanceBudget" ADD CONSTRAINT "FinanceBudget_values_chk"
  CHECK ("amountCents" BETWEEN 0 AND 100000000 AND ("note" IS NULL OR length("note") <= 300));
