-- Etappe 8: Zahlungen auf Beiträge (docs/adr/0014-zahlungen.md).
--
-- Eine Zahlung (FeePayment) ist Geld eines Zahlers, das als Einnahme im Kassenbuch steht. Zuordnungen (ChargeAllocation)
-- verteilen sie auf offene Beiträge desselben Zahlers; was übrig bleibt, ist Guthaben. Die Datenbank sichert:
--   - Zahlungsstand und Status eines Beitrags folgen allein den geltenden Zuordnungen (nie von Hand, nie überzahlt);
--   - eine Zahlung wird nie über ihren Betrag hinaus zugeordnet;
--   - Zahlungen und Zuordnungen werden nicht geändert oder gelöscht – Zuordnungen nur gelöst (mit Grund);
--   - das Storno der Buchung hebt die Zahlung auf und löst ihre Zuordnungen (die Beiträge sind wieder offen).

-- CreateTable
CREATE TABLE "FeePayment" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "payerMemberId" TEXT NOT NULL,
    "payerName" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "receivedOn" DATE NOT NULL,
    "reversedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "FeePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChargeAllocation" (
    "id" TEXT NOT NULL,
    "clubId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "fromCredit" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "releasedAt" TIMESTAMPTZ(3),
    "releasedById" TEXT,
    "releaseReason" TEXT,

    CONSTRAINT "ChargeAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FeePayment_clubId_payerMemberId_receivedOn_idx" ON "FeePayment"("clubId", "payerMemberId", "receivedOn");

-- CreateIndex
CREATE UNIQUE INDEX "FeePayment_clubId_id_key" ON "FeePayment"("clubId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FeePayment_clubId_entryId_key" ON "FeePayment"("clubId", "entryId");

-- CreateIndex
CREATE INDEX "ChargeAllocation_clubId_chargeId_idx" ON "ChargeAllocation"("clubId", "chargeId");

-- CreateIndex
CREATE INDEX "ChargeAllocation_clubId_paymentId_idx" ON "ChargeAllocation"("clubId", "paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "ChargeAllocation_clubId_id_key" ON "ChargeAllocation"("clubId", "id");

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_clubId_entryId_fkey" FOREIGN KEY ("clubId", "entryId") REFERENCES "LedgerEntry"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_clubId_payerMemberId_fkey" FOREIGN KEY ("clubId", "payerMemberId") REFERENCES "Member"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChargeAllocation" ADD CONSTRAINT "ChargeAllocation_clubId_fkey" FOREIGN KEY ("clubId") REFERENCES "Club"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChargeAllocation" ADD CONSTRAINT "ChargeAllocation_clubId_paymentId_fkey" FOREIGN KEY ("clubId", "paymentId") REFERENCES "FeePayment"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChargeAllocation" ADD CONSTRAINT "ChargeAllocation_clubId_chargeId_fkey" FOREIGN KEY ("clubId", "chargeId") REFERENCES "Charge"("clubId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- -----------------------------------------------------------------------------
-- Prüfungen
-- -----------------------------------------------------------------------------

ALTER TABLE "FeePayment" ADD CONSTRAINT "FeePayment_values_chk"
  CHECK ("amountCents" BETWEEN 1 AND 1000000000 AND char_length(btrim("payerName")) BETWEEN 1 AND 200);

ALTER TABLE "ChargeAllocation" ADD CONSTRAINT "ChargeAllocation_values_chk"
  CHECK ("amountCents" BETWEEN 1 AND 1000000000
         AND ("releasedAt" IS NULL) = ("releaseReason" IS NULL)
         AND ("releaseReason" IS NULL OR char_length(btrim("releaseReason")) BETWEEN 2 AND 300));

-- „B-2026-0412“ (wie im Programm).
CREATE FUNCTION "charge_label"(charge_year int, charge_number int) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT 'B-' || charge_year || '-' || lpad(charge_number::text, 4, '0');
$$;

-- „1234,56 €“ für Meldungen (unabhängig von den Spracheinstellungen der Datenbank, wie bei der Barkasse).
CREATE FUNCTION "finance_euro_text"(cents bigint) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT replace(to_char(cents / 100.0, 'FM999999990.00'), '.', ',') || ' €';
$$;

-- -----------------------------------------------------------------------------
-- Zahlung anlegen: nur zu einer geltenden Einnahme, höchstens ihr Betrag; Tag aus der Buchung.
-- Sperre je Buchung: Ein gleichzeitiges Storno derselben Buchung wartet (bzw. wird abgewartet) und sieht die Zahlung.
-- -----------------------------------------------------------------------------

CREATE FUNCTION "fee_payment_before_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  entry record;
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
  IF NEW."amountCents" > entry."amountCents" THEN
    RAISE EXCEPTION 'PAYMENT_INVALID: Die Zahlung ist höher als die Buchung (%).', "finance_euro_text"(entry."amountCents")
      USING ERRCODE = 'check_violation';
  END IF;
  NEW."receivedOn" := entry."bookingDate";
  NEW."reversedAt" := NULL;
  NEW."createdAt" := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER "FeePayment_before_insert" BEFORE INSERT ON "FeePayment"
  FOR EACH ROW EXECUTE FUNCTION "fee_payment_before_insert"();

-- Unveränderlich; nur das Storno der Buchung (Trigger, Tiefe ≥ 2) setzt „aufgehoben“. Löschen nie.
CREATE FUNCTION "fee_payment_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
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

CREATE TRIGGER "FeePayment_guard" BEFORE UPDATE OR DELETE ON "FeePayment"
  FOR EACH ROW EXECUTE FUNCTION "fee_payment_guard"();

-- -----------------------------------------------------------------------------
-- Zuordnung anlegen: Zahlung gilt noch, Beitrag offen und vom selben Zahler, weder Zahlung noch Beitrag überzogen.
-- Sperren immer in derselben Reihenfolge (erst Zahlung, dann Beitrag) – wie das Storno.
-- -----------------------------------------------------------------------------

CREATE FUNCTION "charge_allocation_before_insert"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  payment record;
  charge record;
  used bigint;
  charge_paid bigint;
BEGIN
  IF NEW."releasedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'ALLOCATION_INVALID: Eine neue Zuordnung gilt.' USING ERRCODE = 'check_violation';
  END IF;
  SELECT "payerMemberId", "amountCents", "reversedAt" INTO payment
    FROM "FeePayment" WHERE "clubId" = NEW."clubId" AND "id" = NEW."paymentId" FOR UPDATE;
  IF payment."reversedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'PAYMENT_REVERSED: Diese Zahlung ist storniert und lässt sich nicht mehr zuordnen.'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT "payerMemberId", "status", "amountCents", "year", "number" INTO charge
    FROM "Charge" WHERE "clubId" = NEW."clubId" AND "id" = NEW."chargeId" FOR UPDATE;
  IF charge."status" <> 'OPEN' THEN
    RAISE EXCEPTION 'CHARGE_NOT_OPEN: Der Beitrag % ist nicht mehr offen.', "charge_label"(charge."year", charge."number")
      USING ERRCODE = 'check_violation';
  END IF;
  IF charge."payerMemberId" <> payment."payerMemberId" THEN
    RAISE EXCEPTION 'ALLOCATION_INVALID: Eine Zahlung gilt nur für Beiträge ihres Zahlers.'
      USING ERRCODE = 'check_violation';
  END IF;
  -- Aus den Zuordnungen gerechnet, nicht aus "paidCents": Werden mehrere Zuordnungen in einer Anweisung angelegt, sieht
  -- diese Prüfung die schon angelegten (der Zahlungsstand folgt erst am Ende der Anweisung).
  SELECT coalesce(sum("amountCents"), 0) INTO charge_paid FROM "ChargeAllocation"
    WHERE "clubId" = NEW."clubId" AND "chargeId" = NEW."chargeId" AND "releasedAt" IS NULL;
  IF charge_paid + NEW."amountCents" > charge."amountCents" THEN
    RAISE EXCEPTION 'CHARGE_OVERPAID: Beim Beitrag % sind nur noch % offen.',
      "charge_label"(charge."year", charge."number"), "finance_euro_text"(charge."amountCents" - charge_paid)
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum("amountCents"), 0) INTO used FROM "ChargeAllocation"
    WHERE "clubId" = NEW."clubId" AND "paymentId" = NEW."paymentId" AND "releasedAt" IS NULL;
  IF used + NEW."amountCents" > payment."amountCents" THEN
    RAISE EXCEPTION 'PAYMENT_EXCEEDED: Die Zahlung reicht dafür nicht – frei sind noch %.',
      "finance_euro_text"(payment."amountCents" - used)
      USING ERRCODE = 'check_violation';
  END IF;
  NEW."createdAt" := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ChargeAllocation_before_insert" BEFORE INSERT ON "ChargeAllocation"
  FOR EACH ROW EXECUTE FUNCTION "charge_allocation_before_insert"();

-- Zuordnungen: nur lösen (gilt → gelöst, mit Grund), sonst unveränderlich; löschen nie.
CREATE FUNCTION "charge_allocation_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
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

CREATE TRIGGER "ChargeAllocation_guard" BEFORE UPDATE OR DELETE ON "ChargeAllocation"
  FOR EACH ROW EXECUTE FUNCTION "charge_allocation_guard"();

-- Zahlungsstand und Status des Beitrags aus den geltenden Zuordnungen (der Wächter des Beitrags lässt das nur Triggern zu).
CREATE FUNCTION "charge_allocation_refresh"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  charge record;
  paid bigint;
BEGIN
  SELECT "status", "amountCents", "paidCents", "year", "number" INTO charge
    FROM "Charge" WHERE "clubId" = NEW."clubId" AND "id" = NEW."chargeId" FOR UPDATE;
  IF charge."status" IN ('VOID', 'WRITTEN_OFF') THEN
    RAISE EXCEPTION 'CHARGE_LOCKED: Der Beitrag % ist % – seine Zahlungen bleiben, wie sie sind.',
      "charge_label"(charge."year", charge."number"),
      CASE charge."status" WHEN 'VOID' THEN 'gestrichen' ELSE 'ausgebucht' END
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT coalesce(sum("amountCents"), 0) INTO paid FROM "ChargeAllocation"
    WHERE "clubId" = NEW."clubId" AND "chargeId" = NEW."chargeId" AND "releasedAt" IS NULL;
  IF paid <> charge."paidCents" THEN
    UPDATE "Charge"
       SET "paidCents" = paid,
           "status" = CASE WHEN paid = charge."amountCents" THEN 'PAID'::"ChargeStatus" ELSE 'OPEN'::"ChargeStatus" END
     WHERE "clubId" = NEW."clubId" AND "id" = NEW."chargeId";
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "ChargeAllocation_after_insert" AFTER INSERT ON "ChargeAllocation"
  FOR EACH ROW EXECUTE FUNCTION "charge_allocation_refresh"();
CREATE TRIGGER "ChargeAllocation_after_release" AFTER UPDATE OF "releasedAt" ON "ChargeAllocation"
  FOR EACH ROW EXECUTE FUNCTION "charge_allocation_refresh"();

-- -----------------------------------------------------------------------------
-- Storno der Buchung: Zahlung aufgehoben, Zuordnungen gelöst – die Beiträge sind wieder offen. Gleiche Sperren wie beim
-- Anlegen einer Zahlung (Buchung) und einer Zuordnung (erst Zahlung, dann die Beiträge in fester Reihenfolge).
-- -----------------------------------------------------------------------------

CREATE FUNCTION "fee_payment_reverse"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  payment_id text;
  original record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW."clubId" || ':ledger-entry:' || NEW."reversalOfId"));
  SELECT "id" INTO payment_id FROM "FeePayment"
    WHERE "clubId" = NEW."clubId" AND "entryId" = NEW."reversalOfId" AND "reversedAt" IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT "year", "number" INTO original FROM "LedgerEntry" WHERE "clubId" = NEW."clubId" AND "id" = NEW."reversalOfId";
  UPDATE "FeePayment" SET "reversedAt" = now() WHERE "clubId" = NEW."clubId" AND "id" = payment_id;
  PERFORM 1 FROM "Charge" c
    WHERE c."clubId" = NEW."clubId"
      AND c."id" IN (SELECT a."chargeId" FROM "ChargeAllocation" a
                      WHERE a."clubId" = NEW."clubId" AND a."paymentId" = payment_id AND a."releasedAt" IS NULL)
    ORDER BY c."id" FOR UPDATE;
  UPDATE "ChargeAllocation"
     SET "releasedAt" = now(), "releasedById" = NEW."createdById",
         "releaseReason" = 'Buchung ' || original."year" || '-' || lpad(original."number"::text, 4, '0') || ' storniert'
   WHERE "clubId" = NEW."clubId" AND "paymentId" = payment_id AND "releasedAt" IS NULL;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "LedgerEntry_fee_payment_reverse" AFTER INSERT ON "LedgerEntry"
  FOR EACH ROW WHEN (NEW."kind" = 'REVERSAL') EXECUTE FUNCTION "fee_payment_reverse"();
