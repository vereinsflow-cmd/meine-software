-- Finanzen Etappe 16: Zuwendungsbestätigungen (docs/adr/0018-zuwendungsbestaetigungen.md).

-- CreateEnum
CREATE TYPE "DonationReceiptKind" AS ENUM ('MONEY', 'IN_KIND', 'COLLECTIVE');

-- CreateTable
CREATE TABLE "DonationReceipt" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "number" INTEGER NOT NULL,
    "kind" "DonationReceiptKind" NOT NULL,
    "donorId" TEXT NOT NULL,
    "issuedOn" DATE NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "donorName" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "issuedById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMPTZ(3),
    "voidedById" TEXT,
    "voidReason" TEXT,

    CONSTRAINT "DonationReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DonationReceiptItem" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "donationId" TEXT NOT NULL,
    "receivedOn" DATE NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "waiver" BOOLEAN NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "DonationReceiptItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DonationReceipt_clubId_donorId_idx" ON "DonationReceipt"("clubId", "donorId");

-- CreateIndex
CREATE INDEX "DonationReceipt_clubId_periodFrom_idx" ON "DonationReceipt"("clubId", "periodFrom");

-- CreateIndex
CREATE UNIQUE INDEX "DonationReceipt_clubId_id_key" ON "DonationReceipt"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DonationReceipt_clubId_year_number_key" ON "DonationReceipt"("clubId", "year", "number");

-- CreateIndex
CREATE INDEX "DonationReceiptItem_clubId_receiptId_idx" ON "DonationReceiptItem"("clubId", "receiptId");

-- CreateIndex
CREATE INDEX "DonationReceiptItem_clubId_donationId_idx" ON "DonationReceiptItem"("clubId", "donationId");

-- CreateIndex
CREATE UNIQUE INDEX "DonationReceiptItem_clubId_id_key" ON "DonationReceiptItem"("clubId", "id");

-- AddForeignKey
ALTER TABLE "DonationReceipt" ADD CONSTRAINT "DonationReceipt_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationReceipt" ADD CONSTRAINT "DonationReceipt_clubId_donorId_fkey" FOREIGN KEY ("clubId", "donorId") REFERENCES "Donor"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationReceiptItem" ADD CONSTRAINT "DonationReceiptItem_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationReceiptItem" ADD CONSTRAINT "DonationReceiptItem_clubId_receiptId_fkey" FOREIGN KEY ("clubId", "receiptId") REFERENCES "DonationReceipt"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DonationReceiptItem" ADD CONSTRAINT "DonationReceiptItem_clubId_donationId_fkey" FOREIGN KEY ("clubId", "donationId") REFERENCES "Donation"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- Regeln
-- -----------------------------------------------------------------------------

-- Je Spende höchstens eine geltende Bestätigung.
CREATE UNIQUE INDEX "DonationReceiptItem_active_donation_key" ON "DonationReceiptItem"("clubId", "donationId")
  WHERE "active";

ALTER TABLE "DonationReceipt" ADD CONSTRAINT "DonationReceipt_values_chk"
  CHECK ("number" > 0 AND "year" BETWEEN 2000 AND 2100 AND extract(year FROM "issuedOn") = "year"
         AND "totalCents" > 0 AND "periodFrom" <= "periodTo" AND "periodTo" <= "issuedOn"
         AND "sha256" ~ '^[0-9a-f]{64}$' AND length("donorName") BETWEEN 1 AND 300 AND length("html") > 0
         AND ("voidedAt" IS NULL) = ("voidReason" IS NULL));

ALTER TABLE "DonationReceiptItem" ADD CONSTRAINT "DonationReceiptItem_values_chk" CHECK ("amountCents" > 0);

-- Nummer wie gedruckt: „ZB-2026-0007“.
CREATE FUNCTION "donation_receipt_label"(year int, number int) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT 'ZB-' || year || '-' || lpad(number::text, 4, '0');
$$;

-- Eine Position: Spende des Spenders der Bestätigung, nicht storniert (auch nicht über das Storno ihrer Buchung), Spender
-- nicht gesperrt, Sachspende nur auf einer Bestätigung über Sachzuwendungen (und umgekehrt), Betrag, Tag und Verzicht
-- genau wie in der Spende, der Tag im Zeitraum der Bestätigung.
CREATE FUNCTION "donation_receipt_item_before_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r record;
  d record;
BEGIN
  SELECT "kind", "donorId", "periodFrom", "periodTo", "voidedAt" INTO r
    FROM "DonationReceipt" WHERE "clubId" = NEW."clubId" AND "id" = NEW."receiptId";
  SELECT dn."kind", dn."donorId", dn."voidedAt", dn."amountCents", dn."receivedOn", dr."restrictedAt",
         EXISTS (SELECT 1 FROM "LedgerLine" l
                   JOIN "LedgerEntry" e ON e."clubId" = l."clubId" AND e."id" = l."entryId"
                  WHERE l."clubId" = dn."clubId" AND l."id" = dn."ledgerLineId"
                    AND (e."kind" <> 'STANDARD'
                         OR EXISTS (SELECT 1 FROM "LedgerEntry" x
                                     WHERE x."clubId" = e."clubId" AND x."reversalOfId" = e."id"))) AS reversed
    INTO d
    FROM "Donation" dn
    LEFT JOIN "Donor" dr ON dr."clubId" = dn."clubId" AND dr."id" = dn."donorId"
   WHERE dn."clubId" = NEW."clubId" AND dn."id" = NEW."donationId";
  IF NOT NEW."active" OR r."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RECEIPT_INVALID: Eine Position gehört zu einer geltenden Bestätigung.' USING ERRCODE = 'check_violation';
  END IF;
  IF d."donorId" IS DISTINCT FROM r."donorId" THEN
    RAISE EXCEPTION 'RECEIPT_INVALID: Eine Bestätigung enthält nur Spenden ihres Spenders.' USING ERRCODE = 'check_violation';
  END IF;
  IF d."voidedAt" IS NOT NULL OR d.reversed THEN
    RAISE EXCEPTION 'RECEIPT_INVALID: Eine stornierte Spende lässt sich nicht bestätigen.' USING ERRCODE = 'check_violation';
  END IF;
  IF d."restrictedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'RECEIPT_INVALID: Für einen gesperrten Spender gibt es keine Bestätigungen.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (r."kind" = 'IN_KIND') <> (d."kind" = 'IN_KIND') THEN
    RAISE EXCEPTION 'RECEIPT_INVALID: Sachspenden stehen auf einer Bestätigung über Sachzuwendungen, Geld- und Aufwandsspenden auf einer über Geldzuwendungen.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."amountCents" <> d."amountCents" OR NEW."receivedOn" <> d."receivedOn"
     OR NEW."waiver" <> (d."kind" = 'EXPENSE_WAIVER') THEN
    RAISE EXCEPTION 'RECEIPT_INVALID: Betrag, Tag und Verzicht kommen aus der Spende.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."receivedOn" < r."periodFrom" OR NEW."receivedOn" > r."periodTo" THEN
    RAISE EXCEPTION 'RECEIPT_INVALID: Die Spende liegt außerhalb des Zeitraums der Bestätigung.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "DonationReceiptItem_before_insert" BEFORE INSERT ON "DonationReceiptItem"
  FOR EACH ROW EXECUTE FUNCTION "donation_receipt_item_before_insert"();

-- Am Ende der Transaktion: Summe der Positionen = Betrag der Bestätigung, einzeln genau eine Position. Läuft auch für jede
-- später eingefügte Position – eine fertige Bestätigung lässt sich so nicht erweitern.
CREATE FUNCTION "donation_receipt_check"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  receipt_id text;
  receipt record;
  n int;
  total bigint;
BEGIN
  IF TG_TABLE_NAME = 'DonationReceipt' THEN
    receipt_id := NEW."id";
  ELSE
    receipt_id := NEW."receiptId";
  END IF;
  SELECT "id", "clubId", "kind", "totalCents" INTO receipt FROM "DonationReceipt"
   WHERE "clubId" = NEW."clubId" AND "id" = receipt_id;
  IF receipt."id" IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT count(*), coalesce(sum("amountCents"), 0) INTO n, total FROM "DonationReceiptItem"
   WHERE "clubId" = receipt."clubId" AND "receiptId" = receipt."id";
  IF n = 0 OR total <> receipt."totalCents" OR (receipt."kind" <> 'COLLECTIVE' AND n <> 1) THEN
    RAISE EXCEPTION 'RECEIPT_INVALID: Betrag und Spenden der Bestätigung passen nicht zusammen.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "DonationReceipt_check" AFTER INSERT ON "DonationReceipt"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "donation_receipt_check"();
CREATE CONSTRAINT TRIGGER "DonationReceiptItem_check" AFTER INSERT ON "DonationReceiptItem"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "donation_receipt_check"();

-- Unveränderlich: nur stornieren (mit Grund, sonst ändert sich nichts). Löschen nur mit dem Verein oder durch die
-- Aufbewahrungsroutine (vereinsflow.finance_purge = 'on') nach Ende des Ausstellungsjahres + 10.
CREATE FUNCTION "donation_receipt_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() >= 2 THEN
      RETURN OLD;
    END IF;
    IF coalesce(current_setting('vereinsflow.finance_purge', true), '') = 'on'
       AND extract(year FROM OLD."issuedOn")::int + 10 < extract(year FROM (now() AT TIME ZONE 'Europe/Berlin'))::int THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'RECEIPT_LOCKED: Eine Zuwendungsbestätigung bleibt als Doppel erhalten – sie lässt sich nur stornieren.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."voidedAt" IS NULL AND NEW."voidedAt" IS NOT NULL
     AND (to_jsonb(NEW) - 'voidedAt' - 'voidedById' - 'voidReason')
         = (to_jsonb(OLD) - 'voidedAt' - 'voidedById' - 'voidReason') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'RECEIPT_LOCKED: Eine Zuwendungsbestätigung bleibt, wie sie ist – sie lässt sich nur stornieren.'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "DonationReceipt_guard" BEFORE UPDATE OR DELETE ON "DonationReceipt"
  FOR EACH ROW EXECUTE FUNCTION "donation_receipt_guard"();

-- Storno: Die Positionen gelten nicht mehr – die Spenden sind wieder frei für eine neue Bestätigung.
CREATE FUNCTION "donation_receipt_voided"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "DonationReceiptItem" SET "active" = false
   WHERE "clubId" = NEW."clubId" AND "receiptId" = NEW."id" AND "active";
  RETURN NULL;
END;
$$;

CREATE TRIGGER "DonationReceipt_voided" AFTER UPDATE OF "voidedAt" ON "DonationReceipt"
  FOR EACH ROW WHEN (OLD."voidedAt" IS NULL AND NEW."voidedAt" IS NOT NULL)
  EXECUTE FUNCTION "donation_receipt_voided"();

-- Positionen: nur „gilt nicht mehr“ durch das Storno ihrer Bestätigung; löschen wie die Bestätigung.
CREATE FUNCTION "donation_receipt_item_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() >= 2 THEN
      RETURN OLD;
    END IF;
    IF coalesce(current_setting('vereinsflow.finance_purge', true), '') = 'on'
       AND (SELECT extract(year FROM r."issuedOn")::int FROM "DonationReceipt" r
             WHERE r."clubId" = OLD."clubId" AND r."id" = OLD."receiptId") + 10
           < extract(year FROM (now() AT TIME ZONE 'Europe/Berlin'))::int THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'RECEIPT_LOCKED: Eine Zuwendungsbestätigung bleibt als Doppel erhalten – sie lässt sich nur stornieren.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF pg_trigger_depth() >= 2 AND OLD."active" AND NOT NEW."active"
     AND (to_jsonb(NEW) - 'active') = (to_jsonb(OLD) - 'active') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'RECEIPT_LOCKED: Eine Zuwendungsbestätigung bleibt, wie sie ist – sie lässt sich nur stornieren.'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "DonationReceiptItem_guard" BEFORE UPDATE OR DELETE ON "DonationReceiptItem"
  FOR EACH ROW EXECUTE FUNCTION "donation_receipt_item_guard"();

-- Eine bestätigte Spende ist gesperrt: nur die Notiz bleibt änderbar; nicht stornieren, nicht zurücknehmen. Erst die
-- Bestätigung stornieren. (Die Kaskade beim Löschen des Vereins läuft durch.)
CREATE FUNCTION "donation_receipt_lock"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  receipt text;
BEGIN
  IF pg_trigger_depth() < 2 THEN
    SELECT "donation_receipt_label"(r."year", r."number") INTO receipt
      FROM "DonationReceiptItem" i
      JOIN "DonationReceipt" r ON r."clubId" = i."clubId" AND r."id" = i."receiptId"
     WHERE i."clubId" = OLD."clubId" AND i."donationId" = OLD."id" AND i."active"
     LIMIT 1;
  END IF;
  IF receipt IS NULL THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND (to_jsonb(NEW) - 'note' - 'updatedAt' - 'updatedById')
         = (to_jsonb(OLD) - 'note' - 'updatedAt' - 'updatedById') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'DONATION_LOCKED: Für diese Spende gibt es die Zuwendungsbestätigung % – storniere zuerst die Bestätigung.', receipt
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "Donation_receipt_lock" BEFORE UPDATE OR DELETE ON "Donation"
  FOR EACH ROW EXECUTE FUNCTION "donation_receipt_lock"();

-- Storno (auch „Korrigieren“) einer Buchung, deren Spende bestätigt ist: erst die Bestätigung stornieren.
CREATE FUNCTION "ledger_reversal_receipt_check"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  receipt text;
BEGIN
  SELECT "donation_receipt_label"(r."year", r."number") INTO receipt
    FROM "LedgerLine" l
    JOIN "Donation" d ON d."clubId" = l."clubId" AND d."ledgerLineId" = l."id"
    JOIN "DonationReceiptItem" i ON i."clubId" = d."clubId" AND i."donationId" = d."id" AND i."active"
    JOIN "DonationReceipt" r ON r."clubId" = i."clubId" AND r."id" = i."receiptId"
   WHERE l."clubId" = NEW."clubId" AND l."entryId" = NEW."reversalOfId"
   LIMIT 1;
  IF receipt IS NOT NULL THEN
    RAISE EXCEPTION 'DONATION_LOCKED: Für die Spende dieser Buchung gibt es die Zuwendungsbestätigung % – storniere zuerst die Bestätigung.', receipt
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "LedgerEntry_receipt_check" BEFORE INSERT ON "LedgerEntry"
  FOR EACH ROW WHEN (NEW."reversalOfId" IS NOT NULL) EXECUTE FUNCTION "ledger_reversal_receipt_check"();

-- Aufbewahrung (K10): Die Nachweise einer Spende bleiben auch bis Ende des Jahres ihrer Bestätigung + 10 – die Unterlagen
-- zur Wertermittlung gehören „zusammen mit der Zuwendungsbestätigung“ in die Buchführung (BMF 07.11.2013).
CREATE OR REPLACE FUNCTION "donation_retain_until"(club text, donation text) RETURNS date
LANGUAGE sql STABLE AS $$
  SELECT make_date(greatest(extract(year FROM d."receivedOn")::int,
                            extract(year FROM (d."createdAt" AT TIME ZONE 'Europe/Berlin'))::int,
                            coalesce((SELECT max(extract(year FROM r."issuedOn"))::int
                                        FROM "DonationReceiptItem" i
                                        JOIN "DonationReceipt" r ON r."clubId" = i."clubId" AND r."id" = i."receiptId"
                                       WHERE i."clubId" = d."clubId" AND i."donationId" = d."id"), 0)) + 10, 12, 31)
  FROM "Donation" d WHERE d."clubId" = club AND d."id" = donation;
$$;

CREATE FUNCTION "donation_receipt_retention_refresh"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  doc record;
BEGIN
  FOR doc IN
    SELECT DISTINCT a."documentId" AS id FROM "DonationAttachment" a
     WHERE a."clubId" = NEW."clubId" AND a."donationId" = NEW."donationId" AND a."documentId" IS NOT NULL
  LOOP
    PERFORM 1 FROM "Document" WHERE "clubId" = NEW."clubId" AND "id" = doc.id FOR UPDATE;
    UPDATE "Document" d SET "retainUntil" = "document_finance_retain_until"(NEW."clubId", doc.id)
     WHERE d."clubId" = NEW."clubId" AND d."id" = doc.id;
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "DonationReceiptItem_retention_refresh" AFTER INSERT ON "DonationReceiptItem"
  FOR EACH ROW EXECUTE FUNCTION "donation_receipt_retention_refresh"();
