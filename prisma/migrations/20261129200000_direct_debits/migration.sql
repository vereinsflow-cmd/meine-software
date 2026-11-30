-- Etappe 12–13: Lastschrift-Einzug und Rücklastschriften (docs/adr/0016-lastschrift.md).
--
-- Ein Einzug (DirectDebitBatch) fasst Lastschriften (DirectDebitItem) offener Beiträge an einem Tag zusammen und wird als
-- SEPA-Datei zur Bank gegeben. Die Gutschrift der Bank ist eine Einnahme mit einer Zahlung je Lastschrift – deshalb darf
-- eine Einnahme ab jetzt mehrere Zahlungen auf Beiträge tragen (zusammen höchstens ihren Betrag).

-- CreateEnum
CREATE TYPE "DirectDebitBatchStatus" AS ENUM ('CREATED', 'SUBMITTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DirectDebitItemStatus" AS ENUM ('PENDING', 'COLLECTED', 'RETURNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SepaSequence" AS ENUM ('FRST', 'RCUR');

-- DropIndex
DROP INDEX "FeePayment_clubId_entryId_key";

-- CreateTable
CREATE TABLE "DirectDebitBatch" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "accountId" TEXT NOT NULL,
    "collectionDate" DATE NOT NULL,
    "status" "DirectDebitBatchStatus" NOT NULL DEFAULT 'CREATED',
    "messageId" TEXT NOT NULL,
    "creditorId" TEXT NOT NULL,
    "creditorName" TEXT NOT NULL,
    "creditorIbanMasked" TEXT NOT NULL,
    "creditorBic" TEXT,
    "itemCount" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "fileHash" TEXT,
    "prenotifiedAt" TIMESTAMPTZ(3),
    "prenotifiedCount" INTEGER NOT NULL DEFAULT 0,
    "submittedAt" TIMESTAMPTZ(3),
    "submittedById" TEXT,
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelReason" TEXT,
    "cancelledById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "DirectDebitBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DirectDebitItem" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "mandateId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "sequence" "SepaSequence" NOT NULL,
    "endToEndId" TEXT NOT NULL,
    "debtorName" TEXT NOT NULL,
    "remittance" TEXT NOT NULL,
    "status" "DirectDebitItemStatus" NOT NULL DEFAULT 'PENDING',
    "paymentId" TEXT,
    "returnedAt" TIMESTAMPTZ(3),
    "returnReason" TEXT,
    "returnEntryId" TEXT,

    CONSTRAINT "DirectDebitItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DirectDebitBatch_clubId_status_collectionDate_idx" ON "DirectDebitBatch"("clubId", "status", "collectionDate");

-- CreateIndex
CREATE UNIQUE INDEX "DirectDebitBatch_clubId_id_key" ON "DirectDebitBatch"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DirectDebitBatch_clubId_year_number_key" ON "DirectDebitBatch"("clubId", "year", "number");

-- CreateIndex
CREATE UNIQUE INDEX "DirectDebitBatch_clubId_messageId_key" ON "DirectDebitBatch"("clubId", "messageId");

-- CreateIndex
CREATE INDEX "DirectDebitItem_clubId_chargeId_idx" ON "DirectDebitItem"("clubId", "chargeId");

-- CreateIndex
CREATE INDEX "DirectDebitItem_clubId_endToEndId_idx" ON "DirectDebitItem"("clubId", "endToEndId");

-- CreateIndex
CREATE INDEX "DirectDebitItem_clubId_mandateId_idx" ON "DirectDebitItem"("clubId", "mandateId");

-- CreateIndex
CREATE UNIQUE INDEX "DirectDebitItem_clubId_id_key" ON "DirectDebitItem"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DirectDebitItem_clubId_batchId_chargeId_key" ON "DirectDebitItem"("clubId", "batchId", "chargeId");

-- CreateIndex
CREATE INDEX "FeePayment_clubId_entryId_idx" ON "FeePayment"("clubId", "entryId");

-- AddForeignKey
ALTER TABLE "DirectDebitBatch" ADD CONSTRAINT "DirectDebitBatch_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectDebitBatch" ADD CONSTRAINT "DirectDebitBatch_clubId_accountId_fkey" FOREIGN KEY ("clubId", "accountId") REFERENCES "FinanceAccount"("clubId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectDebitItem" ADD CONSTRAINT "DirectDebitItem_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectDebitItem" ADD CONSTRAINT "DirectDebitItem_clubId_batchId_fkey" FOREIGN KEY ("clubId", "batchId") REFERENCES "DirectDebitBatch"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectDebitItem" ADD CONSTRAINT "DirectDebitItem_clubId_chargeId_fkey" FOREIGN KEY ("clubId", "chargeId") REFERENCES "Charge"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectDebitItem" ADD CONSTRAINT "DirectDebitItem_clubId_mandateId_fkey" FOREIGN KEY ("clubId", "mandateId") REFERENCES "SepaMandate"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectDebitItem" ADD CONSTRAINT "DirectDebitItem_clubId_memberId_fkey" FOREIGN KEY ("clubId", "memberId") REFERENCES "Member"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectDebitItem" ADD CONSTRAINT "DirectDebitItem_clubId_paymentId_fkey" FOREIGN KEY ("clubId", "paymentId") REFERENCES "FeePayment"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectDebitItem" ADD CONSTRAINT "DirectDebitItem_clubId_returnEntryId_fkey" FOREIGN KEY ("clubId", "returnEntryId") REFERENCES "LedgerEntry"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- Zahlungen: mehrere je Einnahme (zusammen höchstens ihr Betrag); das Storno hebt alle auf.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION "fee_payment_before_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  entry record;
  used bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW."clubId" || ':ledger-entry:' || NEW."entryId"));
  SELECT "kind", "amountCents", "bookingDate" INTO entry
    FROM "LedgerEntry" WHERE "clubId" = NEW."clubId" AND "id" = NEW."entryId";
  IF NOT FOUND OR entry."kind" <> 'STANDARD' OR entry."amountCents" <= 0 THEN
    RAISE EXCEPTION 'PAYMENT_INVALID: Eine Zahlung auf Beiträge ist eine Einnahme im Kassenbuch.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "LedgerEntry" r WHERE r."clubId" = NEW."clubId" AND r."reversalOfId" = NEW."entryId") THEN
    RAISE EXCEPTION 'PAYMENT_INVALID: Diese Buchung ist storniert.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum("amountCents"), 0) INTO used FROM "FeePayment"
    WHERE "clubId" = NEW."clubId" AND "entryId" = NEW."entryId" AND "reversedAt" IS NULL;
  IF used + NEW."amountCents" > entry."amountCents" THEN
    RAISE EXCEPTION 'PAYMENT_INVALID: Die Zahlungen sind zusammen höher als die Buchung (%).',
      "finance_euro_text"(entry."amountCents") USING ERRCODE = 'check_violation';
  END IF;
  NEW."receivedOn" := entry."bookingDate";
  NEW."reversedAt" := NULL;
  NEW."createdAt" := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION "fee_payment_reverse"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  original record;
  label text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW."clubId" || ':ledger-entry:' || NEW."reversalOfId"));
  PERFORM 1 FROM "FeePayment"
    WHERE "clubId" = NEW."clubId" AND "entryId" = NEW."reversalOfId" AND "reversedAt" IS NULL
    ORDER BY "id" FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT "year", "number" INTO original FROM "LedgerEntry" WHERE "clubId" = NEW."clubId" AND "id" = NEW."reversalOfId";
  label := 'Buchung ' || original."year" || '-' || lpad(original."number"::text, 4, '0') || ' storniert';
  PERFORM 1 FROM "Charge" c
    WHERE c."clubId" = NEW."clubId"
      AND c."id" IN (SELECT a."chargeId" FROM "ChargeAllocation" a JOIN "FeePayment" p
                       ON p."clubId" = a."clubId" AND p."id" = a."paymentId"
                      WHERE a."clubId" = NEW."clubId" AND p."entryId" = NEW."reversalOfId" AND a."releasedAt" IS NULL)
    ORDER BY c."id" FOR UPDATE;
  UPDATE "FeePayment" SET "reversedAt" = now()
   WHERE "clubId" = NEW."clubId" AND "entryId" = NEW."reversalOfId" AND "reversedAt" IS NULL;
  UPDATE "ChargeAllocation" a
     SET "releasedAt" = now(), "releasedById" = NEW."createdById", "releaseReason" = label
    FROM "FeePayment" p
   WHERE a."clubId" = NEW."clubId" AND a."releasedAt" IS NULL
     AND p."clubId" = a."clubId" AND p."id" = a."paymentId" AND p."entryId" = NEW."reversalOfId";
  RETURN NULL;
END;
$$;

-- -----------------------------------------------------------------------------
-- Einzug und Lastschriften: Prüfungen
-- -----------------------------------------------------------------------------

ALTER TABLE "DirectDebitBatch" ADD CONSTRAINT "DirectDebitBatch_values_chk"
  CHECK ("itemCount" >= 1 AND "totalCents" >= 1 AND char_length("messageId") BETWEEN 1 AND 35
     AND char_length("creditorName") BETWEEN 1 AND 70
     AND (("status" = 'SUBMITTED') = ("submittedAt" IS NOT NULL))
     AND (("status" = 'CANCELLED') = ("cancelledAt" IS NOT NULL))
     AND ("cancelReason" IS NULL OR char_length(btrim("cancelReason")) BETWEEN 2 AND 300)
     AND "prenotifiedCount" >= 0);

ALTER TABLE "DirectDebitItem" ADD CONSTRAINT "DirectDebitItem_values_chk"
  CHECK ("amountCents" >= 1 AND "endToEndId" ~ '^[A-Za-z0-9+?/:().,''-]{1,35}$'
     AND char_length("debtorName") BETWEEN 1 AND 70 AND char_length("remittance") BETWEEN 1 AND 140
     AND (("status" IN ('COLLECTED', 'RETURNED')) = ("paymentId" IS NOT NULL))
     AND (("status" = 'RETURNED') = ("returnedAt" IS NOT NULL))
     AND ("returnReason" IS NULL OR char_length("returnReason") <= 70));

-- Ein Beitrag ist höchstens in einer offenen Lastschrift.
CREATE UNIQUE INDEX "DirectDebitItem_one_pending" ON "DirectDebitItem"("clubId", "chargeId") WHERE "status" = 'PENDING';

-- Lastschrift anlegen: nur in einem neuen Einzug, für einen offenen Beitrag seines Zahlers, mit dessen geltendem Mandat.
CREATE FUNCTION "direct_debit_item_before_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  batch_status "DirectDebitBatchStatus";
  charge record;
  mandate record;
BEGIN
  SELECT "status" INTO batch_status FROM "DirectDebitBatch" WHERE "clubId" = NEW."clubId" AND "id" = NEW."batchId";
  IF batch_status IS DISTINCT FROM 'CREATED' THEN
    RAISE EXCEPTION 'DEBIT_INVALID: Lastschriften kommen nur in einen neuen Einzug.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT "status", "payerMemberId" INTO charge FROM "Charge" WHERE "clubId" = NEW."clubId" AND "id" = NEW."chargeId";
  IF charge."status" <> 'OPEN' OR charge."payerMemberId" <> NEW."memberId" THEN
    RAISE EXCEPTION 'DEBIT_INVALID: Eingezogen wird nur ein offener Beitrag – vom Konto seines Zahlers.'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT "status", "memberId" INTO mandate FROM "SepaMandate" WHERE "clubId" = NEW."clubId" AND "id" = NEW."mandateId";
  IF mandate."status" <> 'ACTIVE' OR mandate."memberId" <> NEW."memberId" THEN
    RAISE EXCEPTION 'DEBIT_INVALID: Dafür gibt es kein geltendes Mandat des Zahlers.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> 'PENDING' OR NEW."paymentId" IS NOT NULL THEN
    RAISE EXCEPTION 'DEBIT_INVALID: Eine neue Lastschrift ist offen.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "DirectDebitItem_before_insert" BEFORE INSERT ON "DirectDebitItem"
  FOR EACH ROW EXECUTE FUNCTION "direct_debit_item_before_insert"();

-- Einzug: nur erstellt → eingereicht oder verworfen; Datei-Prüfsumme einmal; Vorabankündigung vermerken. Löschen nie.
CREATE FUNCTION "direct_debit_batch_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'DEBIT_LOCKED: Ein Einzug bleibt erhalten – verwirf ihn stattdessen.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'fileHash' - 'prenotifiedAt' - 'prenotifiedCount' - 'submittedAt' - 'submittedById'
        - 'cancelledAt' - 'cancelReason' - 'cancelledById')
     <> (to_jsonb(OLD) - 'status' - 'fileHash' - 'prenotifiedAt' - 'prenotifiedCount' - 'submittedAt' - 'submittedById'
        - 'cancelledAt' - 'cancelReason' - 'cancelledById')
     OR (OLD."fileHash" IS NOT NULL AND NEW."fileHash" IS DISTINCT FROM OLD."fileHash")
     OR (NEW."status" <> OLD."status" AND NOT (OLD."status" = 'CREATED' AND NEW."status" IN ('SUBMITTED', 'CANCELLED'))) THEN
    RAISE EXCEPTION 'DEBIT_LOCKED: Ein Einzug lässt sich so nicht ändern (eingereicht und verworfen sind endgültig).'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "DirectDebitBatch_guard" BEFORE UPDATE OR DELETE ON "DirectDebitBatch"
  FOR EACH ROW EXECUTE FUNCTION "direct_debit_batch_guard"();

-- Lastschrift: offen → eingegangen (mit Zahlung) oder verworfen; eingegangen → zurückgegeben (mit Buchung und Grund).
CREATE FUNCTION "direct_debit_item_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'DEBIT_LOCKED: Eine Lastschrift bleibt erhalten.' USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'paymentId' - 'returnedAt' - 'returnReason' - 'returnEntryId')
     <> (to_jsonb(OLD) - 'status' - 'paymentId' - 'returnedAt' - 'returnReason' - 'returnEntryId')
     OR NOT ((OLD."status" = NEW."status" AND OLD."paymentId" IS NOT DISTINCT FROM NEW."paymentId"
              AND OLD."returnedAt" IS NOT DISTINCT FROM NEW."returnedAt")
          OR (OLD."status" = 'PENDING' AND NEW."status" IN ('COLLECTED', 'CANCELLED'))
          OR (OLD."status" = 'COLLECTED' AND NEW."status" = 'RETURNED' AND NEW."paymentId" = OLD."paymentId")) THEN
    RAISE EXCEPTION 'DEBIT_LOCKED: Diese Änderung an einer Lastschrift geht nicht.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "DirectDebitItem_guard" BEFORE UPDATE OR DELETE ON "DirectDebitItem"
  FOR EACH ROW EXECUTE FUNCTION "direct_debit_item_guard"();

-- -----------------------------------------------------------------------------
-- Etappe 13: Rücklastschrift. Zurückgegeben = Buchung der Rückgabe (Ausgabe auf dem Einzugskonto, mindestens der Betrag
-- der Lastschrift) und Grund; die Zahlung gilt dann nicht mehr (Beitrag wieder offen). Das Storno dieser Buchung macht
-- das Geld wieder zum Guthaben des Zahlers.
-- -----------------------------------------------------------------------------

CREATE FUNCTION "direct_debit_item_returned"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ret record;
  batch_account text;
  number_label text;
BEGIN
  SELECT "kind", "amountCents", "accountId" INTO ret FROM "LedgerEntry"
    WHERE "clubId" = NEW."clubId" AND "id" = NEW."returnEntryId";
  SELECT "accountId" INTO batch_account FROM "DirectDebitBatch" WHERE "clubId" = NEW."clubId" AND "id" = NEW."batchId";
  IF NOT FOUND OR ret."kind" IS DISTINCT FROM 'STANDARD' OR ret."accountId" <> batch_account
     OR -ret."amountCents" < NEW."amountCents" THEN
    RAISE EXCEPTION 'DEBIT_INVALID: Eine Rücklastschrift ist eine Ausgabe auf dem Einzugskonto über mindestens den Betrag der Lastschrift.'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT 'B-' || c."year" || '-' || lpad(c."number"::text, 4, '0') INTO number_label
    FROM "Charge" c WHERE c."clubId" = NEW."clubId" AND c."id" = NEW."chargeId";
  PERFORM 1 FROM "FeePayment" WHERE "clubId" = NEW."clubId" AND "id" = NEW."paymentId" FOR UPDATE;
  PERFORM 1 FROM "Charge" WHERE "clubId" = NEW."clubId" AND "id" = NEW."chargeId" FOR UPDATE;
  UPDATE "FeePayment" SET "reversedAt" = now()
   WHERE "clubId" = NEW."clubId" AND "id" = NEW."paymentId" AND "reversedAt" IS NULL;
  UPDATE "ChargeAllocation"
     SET "releasedAt" = now(), "releaseReason" = left('Rücklastschrift ' || number_label || coalesce(' (' || NEW."returnReason" || ')', ''), 300)
   WHERE "clubId" = NEW."clubId" AND "paymentId" = NEW."paymentId" AND "releasedAt" IS NULL;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "DirectDebitItem_returned" AFTER UPDATE OF "status" ON "DirectDebitItem"
  FOR EACH ROW WHEN (NEW."status" = 'RETURNED' AND OLD."status" <> 'RETURNED')
  EXECUTE FUNCTION "direct_debit_item_returned"();

-- Storno der Buchung einer Rücklastschrift: Das Geld ist doch da – es wird Guthaben des Zahlers (neue Zahlung in der
-- ursprünglichen Gutschrift, ohne Zuordnung; „Guthaben verrechnen“ ordnet sie wieder zu).
CREATE FUNCTION "direct_debit_return_reversed"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "FeePayment" ("id", "clubId", "entryId", "payerMemberId", "payerName", "amountCents", "receivedOn", "createdById")
  SELECT gen_random_uuid()::text, p."clubId", p."entryId", p."payerMemberId", p."payerName", i."amountCents", p."receivedOn",
         NEW."createdById"
    FROM "DirectDebitItem" i
    JOIN "FeePayment" p ON p."clubId" = i."clubId" AND p."id" = i."paymentId"
   WHERE i."clubId" = NEW."clubId" AND i."returnEntryId" = NEW."reversalOfId";
  RETURN NULL;
END;
$$;

CREATE TRIGGER "LedgerEntry_debit_return_reversed" AFTER INSERT ON "LedgerEntry"
  FOR EACH ROW WHEN (NEW."kind" = 'REVERSAL') EXECUTE FUNCTION "direct_debit_return_reversed"();
