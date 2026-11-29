-- Etappe 22: Aufbewahrung – Finanzdaten nach Ablauf der Frist bereinigen (docs/adr/0022-aufbewahrung.md).
--
-- Die Aufbewahrungsroutine (src/server/jobs/finance-retention.ts) bereinigt jede Nacht, was seine Frist hinter sich hat:
-- Bücher, Abschlüsse, Beiträge und Spenden 10 Jahre ab Ende des Jahres ihrer letzten Änderung (§ 147 AO, § 50 EStDV).
-- Bereinigen heißt: Namen, Texte, Kontodaten und Belege verschwinden, Beträge, Daten und Verknüpfungen bleiben – so stimmen
-- Kontostände, Guthaben und die Abschlüsse der Folgejahre weiter. Spenden, Zuwendungsbestätigungen und Kontoauszüge werden
-- gelöscht (sie hängen an keinem Kontostand). Die Trigger lassen das nur im Bereinigungsmodus (vereinsflow.finance_purge) und
-- erst nach Ablauf der Frist zu – gemessen am Stichtag finance_purge_year(). Ein Verein kann das Bereinigen anhalten
-- (Betriebsprüfung, Rechtsstreit – § 147 Abs. 3 Satz 5 AO).

-- AlterTable
ALTER TABLE "FinanceSettings" ADD COLUMN     "retentionHoldById" TEXT,
ADD COLUMN     "retentionHoldReason" TEXT,
ADD COLUMN     "retentionHoldSince" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "FinancePurge" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "purgedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "counts" JSONB NOT NULL,

    CONSTRAINT "FinancePurge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinancePurge_clubId_year_idx" ON "FinancePurge"("clubId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "FinancePurge_clubId_id_key" ON "FinancePurge"("clubId", "id");

-- AddForeignKey
ALTER TABLE "FinancePurge" ADD CONSTRAINT "FinancePurge_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- -----------------------------------------------------------------------------
-- Anhalten und Protokoll
-- -----------------------------------------------------------------------------

ALTER TABLE "FinanceSettings" ADD CONSTRAINT "FinanceSettings_retention_hold_chk"
  CHECK (("retentionHoldSince" IS NULL) = ("retentionHoldReason" IS NULL)
     AND ("retentionHoldReason" IS NULL OR char_length(btrim("retentionHoldReason")) BETWEEN 3 AND 300));

ALTER TABLE "FinancePurge" ADD CONSTRAINT "FinancePurge_values_chk"
  CHECK ("year" BETWEEN 1900 AND 9999 AND jsonb_typeof("counts") = 'object');

-- Das Protokoll der Bereinigung bleibt, wie es ist (nur mit dem Verein gelöscht).
CREATE FUNCTION "finance_purge_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND pg_trigger_depth() >= 2 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'FINANCE_IMMUTABLE: Das Protokoll der Bereinigung lässt sich nicht ändern oder löschen.'
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "FinancePurge_guard" BEFORE UPDATE OR DELETE ON "FinancePurge"
  FOR EACH ROW EXECUTE FUNCTION "finance_purge_guard"();

-- -----------------------------------------------------------------------------
-- Stichtag
-- -----------------------------------------------------------------------------

-- Bereinigungsmodus: setzt nur die Aufbewahrungsroutine, in ihrer eigenen Transaktion (set_config(…, true)).
CREATE FUNCTION "finance_purge_mode"() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('vereinsflow.finance_purge', true), '') = 'on';
$$;

-- Berliner Jahr, an dem die Fristen gemessen werden: heute – im Bereinigungsmodus der Tag, den die Aufbewahrungsroutine als
-- ihren Stichtag mitgibt (vereinsflow.purge_today; so lässt sich ein späterer Tag prüfen, ohne die Uhr zu stellen).
CREATE FUNCTION "finance_purge_year"() RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT extract(year FROM coalesce(
    CASE WHEN "finance_purge_mode"() THEN nullif(current_setting('vereinsflow.purge_today', true), '')::date END,
    (now() AT TIME ZONE 'Europe/Berlin')::date))::int;
$$;

-- Berliner Kalenderjahr eines Zeitpunkts (leer bleibt leer – greatest() übergeht es).
CREATE FUNCTION "berlin_year"(ts timestamptz) RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT extract(year FROM (ts AT TIME ZONE 'Europe/Berlin'))::int;
$$;

-- -----------------------------------------------------------------------------
-- Bisherige Fristprüfungen messen am Stichtag (statt an „heute“)
-- -----------------------------------------------------------------------------

-- ledger_book_expired (aus 20261005100000_finance_ledger): Stichtag über finance_purge_year().
CREATE OR REPLACE FUNCTION "ledger_book_expired"(club text, book_year int) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT greatest(book_year, coalesce(max(extract(year FROM ("recordedAt" AT TIME ZONE 'Europe/Berlin'))::int), book_year)) + 10
         < "finance_purge_year"()
  FROM "LedgerEntry" WHERE "clubId" = club AND "year" = book_year;
$$;
-- finance_counter_guard (aus 20261005100000_finance_ledger): Stichtag über finance_purge_year().
CREATE OR REPLACE FUNCTION "finance_counter_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Nur die Aufbewahrungsroutine, nur Jahres-Nummernkreise und erst, wenn ihr Jahr lange vorbei ist.
    IF coalesce(current_setting('vereinsflow.finance_purge', true), '') = 'on'
       AND OLD."year" > 0 AND OLD."year" + 10 < "finance_purge_year"() THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'FINANCE_IMMUTABLE: Nummernkreise lassen sich nicht löschen.' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."clubId" <> OLD."clubId" OR NEW."kind" <> OLD."kind" OR NEW."year" <> OLD."year"
     OR NEW."lastValue" < OLD."lastValue" THEN
    RAISE EXCEPTION 'FINANCE_IMMUTABLE: Nummernkreise zählen nur aufwärts.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
-- finance_record_guard (aus 20261005120000_finance_closing): Stichtag über finance_purge_year().
CREATE OR REPLACE FUNCTION "finance_record_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  record_year int;
BEGIN
  IF TG_OP = 'DELETE' AND coalesce(current_setting('vereinsflow.finance_purge', true), '') = 'on' THEN
    record_year := greatest(
      extract(year FROM (to_jsonb(OLD) ->> TG_ARGV[0])::date)::int,
      extract(year FROM ((to_jsonb(OLD) ->> TG_ARGV[1])::timestamptz AT TIME ZONE 'Europe/Berlin'))::int);
    IF record_year + 10 < "finance_purge_year"() THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'FINANCE_IMMUTABLE: Abschlüsse und Kassenstürze lassen sich nicht ändern oder löschen (%).', TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$;
-- donation_guard (aus 20261007150000_finance_donations): Stichtag über finance_purge_year().
CREATE OR REPLACE FUNCTION "donation_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  changed text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() >= 2 THEN
      RETURN OLD;
    END IF;
    IF coalesce(current_setting('vereinsflow.finance_purge', true), '') = 'on'
       AND greatest(extract(year FROM OLD."receivedOn")::int,
                    extract(year FROM (OLD."createdAt" AT TIME ZONE 'Europe/Berlin'))::int) + 10
           < "finance_purge_year"() THEN
      RETURN OLD;
    END IF;
    IF OLD."kind" = 'MONEY' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'DONATION_LOCKED: Eine Sach- oder Aufwandsspende bleibt erhalten – sie lässt sich nur stornieren.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF OLD."voidedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'DONATION_LOCKED: Eine stornierte Spende bleibt, wie sie ist.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT key INTO changed
    FROM unnest(ARRAY['id', 'clubId', 'kind', 'ledgerLineId', 'createdAt', 'createdById', 'claimConfirmedAt',
                      'claimConfirmedById']) AS key
   WHERE (to_jsonb(NEW) -> key) IS DISTINCT FROM (to_jsonb(OLD) -> key)
   LIMIT 1;
  IF changed IS NOT NULL THEN
    RAISE EXCEPTION 'DONATION_LOCKED: Art, Buchung und Erfassung einer Spende stehen fest (%).', changed
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."kind" = 'MONEY' THEN
    SELECT key INTO changed
      FROM unnest(ARRAY['amountCents', 'receivedOn', 'departmentId', 'eventId']) AS key
     WHERE (to_jsonb(NEW) -> key) IS DISTINCT FROM (to_jsonb(OLD) -> key)
     LIMIT 1;
    IF changed IS NOT NULL THEN
      RAISE EXCEPTION 'DONATION_LOCKED: Betrag, Tag und Abteilung bzw. Veranstaltung einer Geldspende kommen aus der Buchung – ändere sie über „Korrigieren“ im Kassenbuch.'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Stornieren: dabei ändert sich sonst nichts.
  IF NEW."voidedAt" IS NOT NULL THEN
    IF (to_jsonb(NEW) - 'voidedAt' - 'voidedById' - 'voidReason' - 'updatedAt' - 'updatedById')
       <> (to_jsonb(OLD) - 'voidedAt' - 'voidedById' - 'voidReason' - 'updatedAt' - 'updatedById') THEN
      RAISE EXCEPTION 'DONATION_LOCKED: Beim Stornieren ändert sich sonst nichts an der Spende.'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."kind" <> 'MONEY' AND NEW."receivedOn" <> OLD."receivedOn" THEN
    PERFORM "donation_day_check"(NEW."clubId", NEW."receivedOn");
  END IF;
  IF NEW."donorId" IS NOT NULL AND NEW."donorId" IS DISTINCT FROM OLD."donorId" THEN
    PERFORM "donation_donor_check"(NEW."clubId", NEW."donorId");
  END IF;
  RETURN NEW;
END;
$$;
-- donation_receipt_guard (aus 20261129233000_donation_receipts): Stichtag über finance_purge_year().
CREATE OR REPLACE FUNCTION "donation_receipt_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() >= 2 THEN
      RETURN OLD;
    END IF;
    IF coalesce(current_setting('vereinsflow.finance_purge', true), '') = 'on'
       AND extract(year FROM OLD."issuedOn")::int + 10 < "finance_purge_year"() THEN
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
-- donation_receipt_item_guard (aus 20261129233000_donation_receipts): Stichtag über finance_purge_year().
CREATE OR REPLACE FUNCTION "donation_receipt_item_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() >= 2 THEN
      RETURN OLD;
    END IF;
    IF coalesce(current_setting('vereinsflow.finance_purge', true), '') = 'on'
       AND (SELECT extract(year FROM r."issuedOn")::int FROM "DonationReceipt" r
             WHERE r."clubId" = OLD."clubId" AND r."id" = OLD."receiptId") + 10
           < "finance_purge_year"() THEN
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
-- Kassenbuch: Beim Bereinigen fallen auch die Verknüpfung zum Mitglied (Gegenüber) und zur gebuchten Rechnung weg –
-- dann lassen sich Rechnung und Beleg löschen. Die Abschlüsse des Jahres löscht die Routine im selben Zug (ihre Prüfsummen
-- enthalten diese Angaben).
DROP TRIGGER "LedgerEntry_immutable" ON "LedgerEntry";
CREATE TRIGGER "LedgerEntry_immutable" BEFORE UPDATE OR DELETE ON "LedgerEntry"
  FOR EACH ROW EXECUTE FUNCTION "ledger_immutable_guard"('counterpartyName,description,counterpartyMemberId');
DROP TRIGGER "LedgerLine_immutable" ON "LedgerLine";
CREATE TRIGGER "LedgerLine_immutable" BEFORE UPDATE OR DELETE ON "LedgerLine"
  FOR EACH ROW EXECUTE FUNCTION "ledger_immutable_guard"('note,invoiceId');

-- -----------------------------------------------------------------------------
-- Jahr der letzten Änderung (ab dessen Ende die 10 Jahre laufen)
-- -----------------------------------------------------------------------------

-- Beitrag: Jahr, Fälligkeit, Zeitraum, Anlegen, Ändern, Streichen, Ausbuchen, Erinnern, Zahlungen und Lastschriften.
CREATE FUNCTION "charge_retention_year"(c "Charge") RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT greatest(c."year", extract(year FROM c."dueDate")::int, extract(year FROM c."periodEnd")::int,
                  "berlin_year"(c."createdAt"), "berlin_year"(c."updatedAt"), "berlin_year"(c."voidedAt"),
                  "berlin_year"(c."writtenOffAt"), "berlin_year"(c."lastReminderAt"),
                  (SELECT max(greatest("berlin_year"(a."createdAt"), "berlin_year"(a."releasedAt")))
                     FROM "ChargeAllocation" a WHERE a."clubId" = c."clubId" AND a."chargeId" = c."id"),
                  (SELECT max("berlin_year"(r."sentAt")) FROM "ChargeReminder" r
                    WHERE r."clubId" = c."clubId" AND r."chargeId" = c."id"),
                  (SELECT max(extract(year FROM b."collectionDate")::int) FROM "DirectDebitItem" i
                     JOIN "DirectDebitBatch" b ON b."clubId" = i."clubId" AND b."id" = i."batchId"
                    WHERE i."clubId" = c."clubId" AND i."chargeId" = c."id"));
$$;

-- Zahlung: Eingang, Erfassen, Storno und ihre Zuordnungen.
CREATE FUNCTION "fee_payment_retention_year"(p "FeePayment") RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT greatest(extract(year FROM p."receivedOn")::int, "berlin_year"(p."createdAt"), "berlin_year"(p."reversedAt"),
                  (SELECT max(greatest("berlin_year"(a."createdAt"), "berlin_year"(a."releasedAt")))
                     FROM "ChargeAllocation" a WHERE a."clubId" = p."clubId" AND a."paymentId" = p."id"));
$$;

-- Lastschrift: Einzugstag und Stand des Einzugs, Rücklastschrift.
CREATE FUNCTION "direct_debit_item_retention_year"(i "DirectDebitItem") RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT greatest(extract(year FROM b."collectionDate")::int, "berlin_year"(b."createdAt"), "berlin_year"(b."submittedAt"),
                  "berlin_year"(b."cancelledAt"), "berlin_year"(i."returnedAt"))
    FROM "DirectDebitBatch" b WHERE b."clubId" = i."clubId" AND b."id" = i."batchId";
$$;

-- Mandat: Unterschrift, Anlegen, letzter Einzug, Widerruf und jeder Einzug, der es nutzt.
CREATE FUNCTION "sepa_mandate_retention_year"(m "SepaMandate") RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT greatest(extract(year FROM m."signedOn")::int, "berlin_year"(m."createdAt"),
                  extract(year FROM m."lastCollectedOn")::int, "berlin_year"(m."revokedAt"),
                  (SELECT max(extract(year FROM b."collectionDate")::int) FROM "DirectDebitItem" i
                     JOIN "DirectDebitBatch" b ON b."clubId" = i."clubId" AND b."id" = i."batchId"
                    WHERE i."clubId" = m."clubId" AND i."mandateId" = m."id"));
$$;

-- Beitragslauf: Jahr, Zeitraum, Fälligkeit, Erstellen und Rückgängigmachen.
CREATE FUNCTION "fee_run_retention_year"(r "FeeRun") RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT greatest(r."year", extract(year FROM r."periodEnd")::int, extract(year FROM r."dueDate")::int,
                  "berlin_year"(r."createdAt"), "berlin_year"(r."revertedAt"));
$$;

-- Umsatz vom Kontoauszug: Buchungs- und Wertstellungstag, Einlesen und Entscheidung.
CREATE FUNCTION "bank_transaction_retention_year"(t "BankTransaction") RETURNS int
LANGUAGE sql STABLE AS $$
  SELECT greatest(extract(year FROM t."bookingDate")::int, extract(year FROM t."valueDate")::int,
                  "berlin_year"(t."createdAt"), "berlin_year"(t."decidedAt"));
$$;

-- -----------------------------------------------------------------------------
-- Bereinigen erlauben: nur im Bereinigungsmodus, nur nach Ablauf der Frist, nur die genannten Spalten
-- -----------------------------------------------------------------------------

-- charge_guard (aus 20261005170000_finance_fee_runs): Bereinigen nach Ablauf der Frist.
CREATE OR REPLACE FUNCTION "charge_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Bereinigen (Etappe 22): Namen und Texte eines erledigten Beitrags – Beträge, Status und Verknüpfungen bleiben.
  IF TG_OP = 'UPDATE' AND "finance_purge_mode"() AND OLD."status" <> 'OPEN'
     AND "charge_retention_year"(OLD) + 10 < "finance_purge_year"()
     AND (to_jsonb(NEW) - ARRAY['title', 'explanation', 'calculation', 'debtorName', 'payerName', 'voidReason',
                                'writtenOffReason'])
         = (to_jsonb(OLD) - ARRAY['title', 'explanation', 'calculation', 'debtorName', 'payerName', 'voidReason',
                                  'writtenOffReason']) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'CHARGE_LOCKED: Ein Beitrag bleibt erhalten – streiche ihn stattdessen.'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF (to_jsonb(NEW) - 'paidCents' - 'writtenOffCents' - 'status' - 'dueDate' - 'collectionHold' - 'reminderLevel'
        - 'lastReminderAt' - 'voidedAt' - 'voidReason' - 'voidedById' - 'writtenOffAt' - 'writtenOffReason'
        - 'writtenOffById' - 'updatedAt')
     <> (to_jsonb(OLD) - 'paidCents' - 'writtenOffCents' - 'status' - 'dueDate' - 'collectionHold' - 'reminderLevel'
        - 'lastReminderAt' - 'voidedAt' - 'voidReason' - 'voidedById' - 'writtenOffAt' - 'writtenOffReason'
        - 'writtenOffById' - 'updatedAt') THEN
    RAISE EXCEPTION 'CHARGE_LOCKED: Ein erstellter Beitrag lässt sich nicht ändern – streiche ihn und erstelle ihn neu.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" IN ('VOID', 'WRITTEN_OFF')
     AND (to_jsonb(NEW) - 'updatedAt') <> (to_jsonb(OLD) - 'updatedAt') THEN
    RAISE EXCEPTION 'CHARGE_LOCKED: Ein gestrichener oder ausgebuchter Beitrag bleibt, wie er ist.'
      USING ERRCODE = 'check_violation';
  END IF;
  -- Zahlungsstand nur über Zahlungen (deren Trigger); von Hand nur streichen oder ausbuchen.
  IF NEW."paidCents" <> OLD."paidCents" AND pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'CHARGE_LOCKED: Der Zahlungsstand ändert sich nur über erfasste Zahlungen.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."status" <> OLD."status" AND pg_trigger_depth() < 2
     AND NOT (OLD."status" = 'OPEN' AND NEW."status" IN ('VOID', 'WRITTEN_OFF')) THEN
    RAISE EXCEPTION 'CHARGE_LOCKED: Dieser Statuswechsel geht nur über erfasste Zahlungen.'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."dueDate" <> OLD."dueDate" AND OLD."status" <> 'OPEN' THEN
    RAISE EXCEPTION 'CHARGE_LOCKED: Die Fälligkeit lässt sich nur bei offenen Beiträgen ändern.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
-- charge_line_guard (aus 20261005170000_finance_fee_runs): Bereinigen nach Ablauf der Frist.
CREATE OR REPLACE FUNCTION "charge_line_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Bereinigen (Etappe 22): der Text der Zeile (er kann Namen der Familie enthalten).
  IF TG_OP = 'UPDATE' AND "finance_purge_mode"() AND (to_jsonb(NEW) - 'text') = (to_jsonb(OLD) - 'text')
     AND EXISTS (SELECT 1 FROM "Charge" c
                  WHERE c."clubId" = OLD."clubId" AND c."id" = OLD."chargeId" AND c."status" <> 'OPEN'
                    AND "charge_retention_year"(c) + 10 < "finance_purge_year"()) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND pg_trigger_depth() >= 2 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'CHARGE_LOCKED: Die Zeilen eines Beitrags lassen sich nicht ändern.' USING ERRCODE = 'check_violation';
END;
$$;
-- charge_allocation_guard (aus 20261129120000_fee_payments): Bereinigen nach Ablauf der Frist.
CREATE OR REPLACE FUNCTION "charge_allocation_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Bereinigen (Etappe 22): der Grund, aus dem eine Zuordnung gelöst wurde.
  IF TG_OP = 'UPDATE' AND "finance_purge_mode"() AND OLD."releasedAt" IS NOT NULL
     AND greatest("berlin_year"(OLD."createdAt"), "berlin_year"(OLD."releasedAt")) + 10 < "finance_purge_year"()
     AND (to_jsonb(NEW) - 'releaseReason') = (to_jsonb(OLD) - 'releaseReason') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'ALLOCATION_LOCKED: Eine Zuordnung bleibt erhalten – sie lässt sich nur lösen.'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."releasedAt" IS NOT NULL OR NEW."releasedAt" IS NULL
     OR (to_jsonb(NEW) - 'releasedAt' - 'releasedById' - 'releaseReason')
        <> (to_jsonb(OLD) - 'releasedAt' - 'releasedById' - 'releaseReason') THEN
    RAISE EXCEPTION 'ALLOCATION_LOCKED: Eine Zuordnung lässt sich nicht ändern – nur lösen.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
-- fee_payment_guard (aus 20261129120000_fee_payments): Bereinigen nach Ablauf der Frist.
CREATE OR REPLACE FUNCTION "fee_payment_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Bereinigen (Etappe 22): der Name des Zahlers.
  IF TG_OP = 'UPDATE' AND "finance_purge_mode"()
     AND "fee_payment_retention_year"(OLD) + 10 < "finance_purge_year"()
     AND (to_jsonb(NEW) - 'payerName') = (to_jsonb(OLD) - 'payerName') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'PAYMENT_LOCKED: Eine erfasste Zahlung bleibt erhalten – storniere die Buchung im Kassenbuch.'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF pg_trigger_depth() < 2 OR OLD."reversedAt" IS NOT NULL OR NEW."reversedAt" IS NULL
     OR (to_jsonb(NEW) - 'reversedAt') <> (to_jsonb(OLD) - 'reversedAt') THEN
    RAISE EXCEPTION 'PAYMENT_LOCKED: Eine erfasste Zahlung lässt sich nicht ändern – storniere die Buchung im Kassenbuch.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
-- direct_debit_item_guard (aus 20261129200000_direct_debits): Bereinigen nach Ablauf der Frist.
CREATE OR REPLACE FUNCTION "direct_debit_item_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Bereinigen (Etappe 22): Name und Verwendungszweck.
  IF TG_OP = 'UPDATE' AND "finance_purge_mode"()
     AND "direct_debit_item_retention_year"(OLD) + 10 < "finance_purge_year"()
     AND (to_jsonb(NEW) - ARRAY['debtorName', 'remittance']) = (to_jsonb(OLD) - ARRAY['debtorName', 'remittance']) THEN
    RETURN NEW;
  END IF;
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
-- sepa_mandate_guard (aus 20261129180000_sepa_mandates): Bereinigen nach Ablauf der Frist.
CREATE OR REPLACE FUNCTION "sepa_mandate_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Bereinigen (Etappe 22): Kontoinhaber und Kontodaten; ein noch geltendes Mandat ist dann längst verfallen und wird
  -- dabei widerrufen.
  IF TG_OP = 'UPDATE' AND "finance_purge_mode"() AND NEW."status" = 'REVOKED'
     AND "sepa_mandate_retention_year"(OLD) + 10 < "finance_purge_year"()
     AND (to_jsonb(NEW) - ARRAY['accountHolder', 'ibanEncrypted', 'ibanMasked', 'ibanHash', 'bic', 'bankName', 'status',
                                'revokedAt', 'revokedReason', 'revokedById'])
         = (to_jsonb(OLD) - ARRAY['accountHolder', 'ibanEncrypted', 'ibanMasked', 'ibanHash', 'bic', 'bankName', 'status',
                                  'revokedAt', 'revokedReason', 'revokedById']) THEN
    RETURN NEW;
  END IF;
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
-- fee_run_guard (aus 20261005170000_finance_fee_runs): Bereinigen nach Ablauf der Frist.
CREATE OR REPLACE FUNCTION "fee_run_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Bereinigen (Etappe 22): Hinweise (sie nennen Mitglieder) und der Grund des Rückgängigmachens.
  IF TG_OP = 'UPDATE' AND "finance_purge_mode"()
     AND "fee_run_retention_year"(OLD) + 10 < "finance_purge_year"()
     AND (to_jsonb(NEW) - ARRAY['warnings', 'revertReason']) = (to_jsonb(OLD) - ARRAY['warnings', 'revertReason']) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'FEE_RUN_LOCKED: Ein Beitragslauf bleibt erhalten – er lässt sich nur rückgängig machen.'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" = 'REVERTED'
     OR (to_jsonb(NEW) - 'status' - 'revertedAt' - 'revertedById' - 'revertReason')
        <> (to_jsonb(OLD) - 'status' - 'revertedAt' - 'revertedById' - 'revertReason') THEN
    RAISE EXCEPTION 'FEE_RUN_LOCKED: Ein Beitragslauf lässt sich nicht ändern – nur rückgängig machen.'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
-- bank_transaction_guard (aus 20261129160000_bank_statements): Löschen nach Ablauf der Frist.
CREATE OR REPLACE FUNCTION "bank_transaction_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Bereinigen (Etappe 22): Nach Ablauf der Frist löscht die Aufbewahrungsroutine auch gebuchte Umsätze (die Buchung bleibt).
    IF OLD."status" = 'BOOKED'
       AND NOT ("finance_purge_mode"() AND "bank_transaction_retention_year"(OLD) + 10 < "finance_purge_year"()) THEN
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
