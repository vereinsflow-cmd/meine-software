-- Etappe 9–10: Kontoauszug einlesen und abgleichen (docs/adr/0015-kontoauszug.md).
--
-- Ein eingelesener Kontoauszug (BankImport) bringt Umsätze (BankTransaction) mit, die einzeln geprüft und ins Kassenbuch
-- gebucht, mit einer vorhandenen Buchung verknüpft oder ignoriert werden. Die Datenbank sichert:
--   - was die Bank meldet (Tag, Betrag, Gegenüber, Zweck …), bleibt unverändert; nur der Stand ändert sich;
--   - gebucht ⇔ mit genau einer Buchung desselben Kontos und desselben Betrags, die gilt (nicht storniert);
--   - ein gebuchter Umsatz wird nie gelöscht (ein Auszug lässt sich nur rückgängig machen, solange nichts gebucht ist);
--   - das Storno der Buchung macht den Umsatz wieder „zu prüfen“;
--   - kein Umsatz zweimal je Konto (Schlüssel aus den Angaben).

-- CreateEnum
CREATE TYPE "BankImportFormat" AS ENUM ('CAMT053', 'CSV');

-- CreateEnum
CREATE TYPE "BankTransactionStatus" AS ENUM ('OPEN', 'BOOKED', 'IGNORED');

-- CreateTable
CREATE TABLE "BankImport" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "format" "BankImportFormat" NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileHash" TEXT NOT NULL,
    "ibanMasked" TEXT,
    "ibanHash" TEXT,
    "fromDate" DATE,
    "toDate" DATE,
    "balanceCents" INTEGER,
    "balanceDate" DATE,
    "rowCount" INTEGER NOT NULL,
    "newCount" INTEGER NOT NULL,
    "duplicateCount" INTEGER NOT NULL,
    "skippedCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "BankImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BankTransaction" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "bookingDate" DATE NOT NULL,
    "valueDate" DATE,
    "amountCents" INTEGER NOT NULL,
    "counterpartyName" TEXT,
    "counterpartyIbanMasked" TEXT,
    "counterpartyIbanHash" TEXT,
    "purpose" TEXT,
    "bankText" TEXT,
    "endToEndId" TEXT,
    "mandateReference" TEXT,
    "creditorId" TEXT,
    "returnReason" TEXT,
    "status" "BankTransactionStatus" NOT NULL DEFAULT 'OPEN',
    "entryId" TEXT,
    "ignoredReason" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "decidedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BankTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BankImport_clubId_accountId_createdAt_idx" ON "BankImport"("clubId", "accountId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "BankImport_clubId_id_key" ON "BankImport"("clubId", "id");

-- CreateIndex
CREATE INDEX "BankTransaction_clubId_status_bookingDate_idx" ON "BankTransaction"("clubId", "status", "bookingDate");

-- CreateIndex
CREATE INDEX "BankTransaction_clubId_accountId_bookingDate_idx" ON "BankTransaction"("clubId", "accountId", "bookingDate");

-- CreateIndex
CREATE INDEX "BankTransaction_clubId_counterpartyIbanHash_idx" ON "BankTransaction"("clubId", "counterpartyIbanHash");

-- CreateIndex
CREATE INDEX "BankTransaction_clubId_importId_idx" ON "BankTransaction"("clubId", "importId");

-- CreateIndex
CREATE UNIQUE INDEX "BankTransaction_clubId_id_key" ON "BankTransaction"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BankTransaction_clubId_accountId_dedupeKey_key" ON "BankTransaction"("clubId", "accountId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "BankTransaction_clubId_entryId_key" ON "BankTransaction"("clubId", "entryId");

-- AddForeignKey
ALTER TABLE "BankImport" ADD CONSTRAINT "BankImport_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankImport" ADD CONSTRAINT "BankImport_clubId_accountId_fkey" FOREIGN KEY ("clubId", "accountId") REFERENCES "FinanceAccount"("clubId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_clubId_accountId_fkey" FOREIGN KEY ("clubId", "accountId") REFERENCES "FinanceAccount"("clubId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_clubId_importId_fkey" FOREIGN KEY ("clubId", "importId") REFERENCES "BankImport"("clubId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_clubId_entryId_fkey" FOREIGN KEY ("clubId", "entryId") REFERENCES "LedgerEntry"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- Prüfungen
-- -----------------------------------------------------------------------------

ALTER TABLE "BankImport" ADD CONSTRAINT "BankImport_values_chk"
  CHECK (char_length(btrim("fileName")) BETWEEN 1 AND 200 AND "fileHash" ~ '^[0-9a-f]{64}$'
         AND "rowCount" >= 0 AND "newCount" >= 0 AND "duplicateCount" >= 0 AND "skippedCount" >= 0
         AND ("balanceCents" IS NULL) = ("balanceDate" IS NULL)
         AND ("fromDate" IS NULL) = ("toDate" IS NULL)
         AND ("toDate" IS NULL OR "toDate" >= "fromDate")
         AND ("ibanMasked" IS NULL OR char_length("ibanMasked") <= 50)
         AND ("ibanHash" IS NULL OR "ibanHash" ~ '^[0-9a-f]{64}$'));

ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_values_chk"
  CHECK ("amountCents" <> 0 AND abs("amountCents") <= 1000000000
         AND char_length("dedupeKey") BETWEEN 1 AND 100
         AND ("valueDate" IS NULL OR "valueDate" BETWEEN "bookingDate" - 31 AND "bookingDate" + 31)
         AND ("counterpartyName" IS NULL OR char_length("counterpartyName") <= 140)
         AND ("counterpartyIbanMasked" IS NULL OR char_length("counterpartyIbanMasked") <= 50)
         AND ("counterpartyIbanHash" IS NULL OR "counterpartyIbanHash" ~ '^[0-9a-f]{64}$')
         AND ("purpose" IS NULL OR char_length("purpose") <= 500)
         AND ("bankText" IS NULL OR char_length("bankText") <= 100)
         AND ("endToEndId" IS NULL OR char_length("endToEndId") <= 70)
         AND ("mandateReference" IS NULL OR char_length("mandateReference") <= 70)
         AND ("creditorId" IS NULL OR char_length("creditorId") <= 70)
         AND ("returnReason" IS NULL OR char_length("returnReason") <= 70));

-- Gebucht ⇔ Buchung; ignoriert ⇔ Grund.
ALTER TABLE "BankTransaction" ADD CONSTRAINT "BankTransaction_status_chk"
  CHECK ((("status" = 'BOOKED') = ("entryId" IS NOT NULL))
     AND (("status" = 'IGNORED') = ("ignoredReason" IS NOT NULL))
     AND ("ignoredReason" IS NULL OR char_length(btrim("ignoredReason")) BETWEEN 2 AND 300));

-- -----------------------------------------------------------------------------
-- Kontoauszug: unveränderlich (rückgängig = löschen; gebuchte Umsätze verhindern das, siehe unten).
-- -----------------------------------------------------------------------------

CREATE FUNCTION "bank_import_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'BANK_LOCKED: Ein eingelesener Kontoauszug lässt sich nicht ändern.' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "BankImport_guard" BEFORE UPDATE ON "BankImport"
  FOR EACH ROW EXECUTE FUNCTION "bank_import_guard"();

-- -----------------------------------------------------------------------------
-- Umsatz anlegen: nur zu einem Bank- oder sonstigen Konto (nicht zur Barkasse), zum Konto des Auszugs, zunächst „zu prüfen“.
-- -----------------------------------------------------------------------------

CREATE FUNCTION "bank_transaction_before_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  account_kind "FinanceAccountKind";
  import_account text;
BEGIN
  SELECT "kind" INTO account_kind FROM "FinanceAccount" WHERE "clubId" = NEW."clubId" AND "id" = NEW."accountId";
  IF account_kind = 'CASH' THEN
    RAISE EXCEPTION 'BANK_INVALID: Kontoauszüge gehören zu einem Bankkonto, nicht zur Barkasse.'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT "accountId" INTO import_account FROM "BankImport" WHERE "clubId" = NEW."clubId" AND "id" = NEW."importId";
  IF import_account IS DISTINCT FROM NEW."accountId" THEN
    RAISE EXCEPTION 'BANK_INVALID: Der Umsatz gehört zum Konto seines Kontoauszugs.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> 'OPEN' OR NEW."entryId" IS NOT NULL THEN
    RAISE EXCEPTION 'BANK_INVALID: Ein neuer Umsatz ist zunächst zu prüfen.' USING ERRCODE = 'check_violation';
  END IF;
  NEW."createdAt" := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER "BankTransaction_before_insert" BEFORE INSERT ON "BankTransaction"
  FOR EACH ROW EXECUTE FUNCTION "bank_transaction_before_insert"();

-- Was die Bank meldet, bleibt; nur Stand, Buchung, Grund und wer/wann entschieden hat, ändern sich. Ein gebuchter Umsatz
-- wird nie gelöscht – auch nicht mit seinem Kontoauszug.
CREATE FUNCTION "bank_transaction_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'BOOKED' THEN
      RAISE EXCEPTION 'BANK_LOCKED: Ein gebuchter Umsatz bleibt erhalten – storniere erst die Buchung bzw. löse die Verknüpfung.'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'entryId' - 'ignoredReason' - 'decidedAt' - 'decidedById')
     <> (to_jsonb(OLD) - 'status' - 'entryId' - 'ignoredReason' - 'decidedAt' - 'decidedById') THEN
    RAISE EXCEPTION 'BANK_LOCKED: Was die Bank gemeldet hat, lässt sich nicht ändern.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "BankTransaction_guard" BEFORE UPDATE OR DELETE ON "BankTransaction"
  FOR EACH ROW EXECUTE FUNCTION "bank_transaction_guard"();

-- Verknüpfung mit einer Buchung: dasselbe Konto, derselbe Betrag, eine geltende Einnahme, Ausgabe oder Umbuchung. Sperre je
-- Buchung wie beim Storno (das wartet bzw. wird abgewartet und sieht die Verknüpfung).
CREATE FUNCTION "bank_transaction_link_check"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  entry record;
BEGIN
  IF NEW."entryId" IS NULL OR (TG_OP = 'UPDATE' AND NEW."entryId" IS NOT DISTINCT FROM OLD."entryId") THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(NEW."clubId" || ':ledger-entry:' || NEW."entryId"));
  SELECT "accountId", "amountCents", "kind" INTO entry
    FROM "LedgerEntry" WHERE "clubId" = NEW."clubId" AND "id" = NEW."entryId";
  IF NOT FOUND OR entry."kind" NOT IN ('STANDARD', 'TRANSFER') THEN
    RAISE EXCEPTION 'BANK_LINK_INVALID: Ein Umsatz gehört zu einer Einnahme, Ausgabe oder Umbuchung im Kassenbuch.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF entry."accountId" <> NEW."accountId" OR entry."amountCents" <> NEW."amountCents" THEN
    RAISE EXCEPTION 'BANK_LINK_INVALID: Die Buchung passt nicht zum Umsatz (anderes Konto oder anderer Betrag).'
      USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM "LedgerEntry" r WHERE r."clubId" = NEW."clubId" AND r."reversalOfId" = NEW."entryId") THEN
    RAISE EXCEPTION 'BANK_LINK_INVALID: Diese Buchung ist storniert.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "BankTransaction_link_check" BEFORE INSERT OR UPDATE OF "entryId" ON "BankTransaction"
  FOR EACH ROW EXECUTE FUNCTION "bank_transaction_link_check"();

-- Storno einer Buchung: Ihr Umsatz ist wieder zu prüfen (gleiche Sperre wie beim Verknüpfen).
CREATE FUNCTION "bank_transaction_reopen"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW."clubId" || ':ledger-entry:' || NEW."reversalOfId"));
  UPDATE "BankTransaction"
     SET "status" = 'OPEN', "entryId" = NULL, "decidedAt" = now(), "decidedById" = NEW."createdById"
   WHERE "clubId" = NEW."clubId" AND "entryId" = NEW."reversalOfId";
  RETURN NULL;
END;
$$;

CREATE TRIGGER "LedgerEntry_bank_reopen" AFTER INSERT ON "LedgerEntry"
  FOR EACH ROW WHEN (NEW."kind" = 'REVERSAL') EXECUTE FUNCTION "bank_transaction_reopen"();
