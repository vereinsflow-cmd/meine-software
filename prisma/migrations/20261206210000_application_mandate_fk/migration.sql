-- Beitrittsantrag → aus dem Antrag angelegtes Mandat: zusammengesetzter Fremdschlüssel (clubId, mandateId), damit der
-- Verweis nur auf ein Mandat desselben Vereins zeigen kann. Mandate werden nicht gelöscht (nur widerrufen); NO ACTION wie
-- bei den Lastschrift-Positionen. Verwaiste Verweise (sollte es nicht geben) vorher leeren.
UPDATE "MembershipApplication" a
SET "mandateId" = NULL
WHERE a."mandateId" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM "SepaMandate" m WHERE m."clubId" = a."clubId" AND m."id" = a."mandateId"
  );

-- AddForeignKey
ALTER TABLE "MembershipApplication" ADD CONSTRAINT "MembershipApplication_clubId_mandateId_fkey" FOREIGN KEY ("clubId", "mandateId") REFERENCES "SepaMandate"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;
