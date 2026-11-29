import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { berlinParts } from "@/lib/dates";
import { DONATION_EVIDENCE_CATEGORY } from "@/modules/donations/evidence";
import { RECEIPT_CATEGORY } from "@/modules/finance/receipts";
import {
  EMPTY_PURGE_COUNTS,
  FINANCE_RETENTION_YEARS,
  PURGED_TEXT,
  hasPurged,
  purgeSummary,
  type PurgeCount,
  type PurgeCounts,
} from "@/modules/finance/retention-rules";
import { prisma } from "@/server/db/client";
import { deleteFile } from "@/server/storage/files";

/**
 * Aufbewahrung der Finanzen (Etappe 22, docs/adr/0022-aufbewahrung.md): Bei jedem Lauf bereinigt die Aufbewahrungsroutine je
 * Verein, was seine Frist hinter sich hat – 10 Jahre ab Ende des Jahres der letzten Änderung (Regeln in
 * `@/modules/finance/retention-rules`). Eine Transaktion je Verein im Bereinigungsmodus der Datenbank
 * (`vereinsflow.finance_purge`, Stichtag `vereinsflow.purge_today`); die Trigger prüfen jede Änderung noch einmal gegen die
 * Frist und lassen nur die Spalten zu, die dabei leer werden.
 *
 *  - Kassenbuch, Jahr für Jahr von alt nach neu: Buchungstext und Gegenüber, Notizen der Zeilen, Verknüpfung zur gebuchten
 *    Rechnung, Belege (Dateien und Eigenbelege), Monatsabschlüsse und Kassenstürze. Ein Jahr kommt erst dran, wenn auch
 *    seine Abschlüsse gehen dürfen (der Dezember-Abschluss vom Januar zählt zum neuen Jahr); bis dahin warten die
 *    Folgejahre – die Kette der Prüfsummen bleibt so von vorn gekürzt. Beträge, Daten und Kategorien bleiben.
 *  - Beiträge (erledigte), Zeilen, Zahlungen, Zuordnungen, Lastschriften, Mandate, Beitragsläufe: Namen, Texte,
 *    Kontodaten und Gründe werden „Bereinigt“; Beträge, Status und Verknüpfungen bleiben (Guthaben und offene Posten
 *    stimmen weiter). Ein Mandat ist dann längst verfallen und wird widerrufen.
 *  - Spenden, Zuwendungsbestätigungen (Doppel), Spender ohne Spenden, Umsätze vom Kontoauszug: gelöscht.
 *  - Dateien, die dabei frei werden (Belege, Spendennachweise, gebuchte Rechnungen), löscht sie danach endgültig.
 *
 * Hält ein Verein das Bereinigen an (`FinanceSettings.retentionHoldSince`), bleibt alles. Jedes Jahr, in dem etwas bereinigt
 * wurde, hinterlässt einen Eintrag in `FinancePurge` (nur Anzahlen) und im Änderungsprotokoll.
 */

export interface FinanceRetentionResult {
  /** Jahre, in denen etwas bereinigt wurde. */
  years: number;
  /** Endgültig gelöschte Dateien. */
  documents: number;
}

type Tx = Prisma.TransactionClient;
type YearRow = { year: number };

const P = PURGED_TEXT;

/** Bereinigt die Finanzen eines Vereins bis zum Stichtag `now` (Tests geben einen späteren Tag vor). */
export async function purgeFinance(
  clubId: string,
  now: Date = new Date(),
): Promise<FinanceRetentionResult> {
  const { year, month, day } = berlinParts(now);
  const today = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  // Jahre bis einschließlich `lastYear` sind durch: 2026 + 10 < 2037.
  const lastYear = year - FINANCE_RETENTION_YEARS - 1;

  const outcome = await prisma.$transaction(
    async (tx) => {
      // Zwei Läufe zugleich (zwei Server) bereinigen nicht dasselbe doppelt.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`vereinsflow:finance-retention:${clubId}`}))`;
      // Angehalten? Die Sperre wartet ein gleichzeitiges Anhalten ab (und umgekehrt).
      const hold = await tx.$queryRaw<{ held: boolean }[]>`
        SELECT "retentionHoldSince" IS NOT NULL AS "held" FROM "FinanceSettings"
         WHERE "clubId" = ${clubId} FOR SHARE`;
      if (hold[0]?.held) return null;
      await tx.$executeRaw`SELECT set_config('vereinsflow.finance_purge', 'on', true),
                                  set_config('vereinsflow.purge_today', ${today}, true)`;

      const counts = new Map<number, PurgeCounts>();
      const add = (rows: readonly YearRow[], key: PurgeCount) => {
        for (const row of rows) {
          const entry = counts.get(row.year) ?? { ...EMPTY_PURGE_COUNTS };
          entry[key] += 1;
          counts.set(row.year, entry);
        }
      };
      // Dateien, die frei werden könnten – mit dem Jahr, dem sie zugerechnet werden.
      const documents = new Map<string, number>();

      await purgeLedger(tx, clubId, lastYear, counts, documents);
      await purgeSideBooks(tx, clubId, lastYear, add, documents);
      const freed = await releaseDocuments(tx, clubId, documents);
      add(
        freed.map((doc) => ({ year: doc.year })),
        "documents",
      );

      for (const [purgedYear, entry] of [...counts.entries()].sort((a, b) => a[0] - b[0])) {
        if (!hasPurged(entry)) continue;
        const purge = await tx.financePurge.create({
          data: { clubId, year: purgedYear, counts: { ...entry } },
          select: { id: true },
        });
        await tx.auditLog.create({
          data: {
            clubId,
            actorType: "SYSTEM",
            action: "finance.retention_purged",
            entityType: "FinancePurge",
            entityId: purge.id,
            summary: `Aufbewahrungsfrist abgelaufen – ${purgedYear} bereinigt${
              entry.ledger ? " (Kassenbuch)" : ""
            }: ${purgeSummary(entry) || "nur Notizen"}`,
          },
        });
      }
      return {
        years: [...counts.values()].filter(hasPurged).length,
        files: freed,
      };
    },
    { maxWait: 10_000, timeout: 120_000 },
  );
  if (!outcome) return { years: 0, documents: 0 };

  // Dateien erst nach dem Speichern löschen (Datei zuerst, dann Datensatz). Scheitert eine, bleibt sie im Papierkorb –
  // die Aufbewahrungsroutine entfernt sie dort mit den übrigen gelöschten Dokumenten.
  let removed = 0;
  for (const file of outcome.files) {
    try {
      await deleteFile(clubId, file.storageKey);
      await prisma.document.delete({ where: { id: file.id } });
      removed += 1;
    } catch (error) {
      console.error(
        `[retention] Beleg konnte nicht entfernt werden: ${error instanceof Error ? error.name : "Fehler"}`,
      );
    }
  }
  return { years: outcome.years, documents: removed };
}

/**
 * Kassenbuch, Jahr für Jahr: zuerst prüfen, ob das Buch des Jahres, alle Abschlüsse und Kassenstürze bis zu seinem Ende
 * gehen dürfen – sonst warten dieses und alle späteren Jahre (Kette der Prüfsummen).
 */
async function purgeLedger(
  tx: Tx,
  clubId: string,
  lastYear: number,
  counts: Map<number, PurgeCounts>,
  documents: Map<string, number>,
): Promise<void> {
  const pending = await tx.$queryRaw<YearRow[]>`
    SELECT DISTINCT "year" FROM (
      SELECT "year" FROM "LedgerEntry"
       WHERE "clubId" = ${clubId} AND "year" <= ${lastYear}::int
         AND ("description" <> ${P} OR "counterpartyName" IS NOT NULL OR "counterpartyMemberId" IS NOT NULL)
      UNION ALL
      SELECT extract(year FROM "bookingDate")::int FROM "LedgerLine"
       WHERE "clubId" = ${clubId} AND "bookingDate" <= make_date(${lastYear}::int, 12, 31)
         AND ("note" IS NOT NULL OR "invoiceId" IS NOT NULL)
      UNION ALL
      SELECT e."year" FROM "LedgerAttachment" a
        JOIN "LedgerEntry" e ON e."clubId" = a."clubId" AND e."id" = a."entryId"
       WHERE a."clubId" = ${clubId} AND e."year" <= ${lastYear}::int
      UNION ALL
      SELECT extract(year FROM "closedThrough")::int FROM "FinancePeriodClose"
       WHERE "clubId" = ${clubId} AND "closedThrough" <= make_date(${lastYear}::int, 12, 31)
      UNION ALL
      SELECT extract(year FROM "countedOn")::int FROM "CashCount"
       WHERE "clubId" = ${clubId} AND "countedOn" <= make_date(${lastYear}::int, 12, 31)
    ) pending ORDER BY "year"`;

  for (const { year } of pending) {
    const yearEnd = Prisma.sql`make_date(${year}::int, 12, 31)`;
    const [check] = await tx.$queryRaw<{ ok: boolean }[]>`
      SELECT "ledger_book_expired"(${clubId}, ${year}::int)
         AND NOT EXISTS (
           SELECT 1 FROM "FinancePeriodClose" c WHERE c."clubId" = ${clubId} AND c."closedThrough" <= ${yearEnd}
              AND greatest(extract(year FROM c."closedThrough")::int, "berlin_year"(c."closedAt"))
                  + ${FINANCE_RETENTION_YEARS}::int >= "finance_purge_year"())
         AND NOT EXISTS (
           SELECT 1 FROM "CashCount" k WHERE k."clubId" = ${clubId} AND k."countedOn" <= ${yearEnd}
              AND greatest(extract(year FROM k."countedOn")::int, "berlin_year"(k."countedAt"))
                  + ${FINANCE_RETENTION_YEARS}::int >= "finance_purge_year"()) AS "ok"`;
    if (!check?.ok) return;

    const entry = counts.get(year) ?? { ...EMPTY_PURGE_COUNTS };
    const attachments = await tx.$queryRaw<{ documentId: string | null }[]>`
      DELETE FROM "LedgerAttachment" a USING "LedgerEntry" e
       WHERE a."clubId" = ${clubId} AND e."clubId" = a."clubId" AND e."id" = a."entryId" AND e."year" = ${year}::int
      RETURNING a."documentId"`;
    // Gebuchte Rechnungen: erst das Dokument merken, dann die Verknüpfung der Zeilen lösen.
    const invoices = await tx.$queryRaw<{ documentId: string }[]>`
      SELECT DISTINCT i."documentId" FROM "LedgerLine" l
        JOIN "Invoice" i ON i."clubId" = l."clubId" AND i."id" = l."invoiceId"
       WHERE l."clubId" = ${clubId}
         AND l."bookingDate" BETWEEN make_date(${year}::int, 1, 1) AND ${yearEnd}`;
    const lines = await tx.$executeRaw`
      UPDATE "LedgerLine" SET "note" = NULL, "invoiceId" = NULL
       WHERE "clubId" = ${clubId} AND "bookingDate" BETWEEN make_date(${year}::int, 1, 1) AND ${yearEnd}
         AND ("note" IS NOT NULL OR "invoiceId" IS NOT NULL)`;
    entry.entries += await tx.$executeRaw`
      UPDATE "LedgerEntry" SET "description" = ${P}, "counterpartyName" = NULL, "counterpartyMemberId" = NULL
       WHERE "clubId" = ${clubId} AND "year" = ${year}::int
         AND ("description" <> ${P} OR "counterpartyName" IS NOT NULL OR "counterpartyMemberId" IS NOT NULL)`;
    entry.cashCounts += await tx.$executeRaw`
      DELETE FROM "CashCount" WHERE "clubId" = ${clubId} AND "countedOn" <= ${yearEnd}`;
    entry.closes += await tx.$executeRaw`
      DELETE FROM "FinancePeriodClose" WHERE "clubId" = ${clubId} AND "closedThrough" <= ${yearEnd}`;
    entry.attachments += attachments.length;
    for (const row of [...attachments, ...invoices])
      if (row.documentId && !documents.has(row.documentId)) documents.set(row.documentId, year);
    if (entry.entries + entry.attachments + entry.closes + entry.cashCounts + lines > 0)
      entry.ledger = true;
    counts.set(year, entry);
  }
}

/** Nebenbücher: alles, dessen letzte Änderung spätestens in `lastYear` war – gezählt im Jahr dieser Änderung. */
async function purgeSideBooks(
  tx: Tx,
  clubId: string,
  lastYear: number,
  add: (rows: readonly YearRow[], key: PurgeCount) => void,
  documents: Map<string, number>,
): Promise<void> {
  const last = Prisma.sql`${lastYear}::int`;
  const lastDay = Prisma.sql`make_date(${lastYear}::int, 12, 31)`;
  const before = Prisma.sql`make_date(${lastYear}::int + 1, 1, 1)::timestamp AT TIME ZONE 'Europe/Berlin'`;

  // Zuwendungsbestätigungen (Doppel) mit ihren Zeilen, dann Spenden ohne Bestätigung, dann Spender ohne beides.
  const receiptYear = Prisma.sql`greatest(extract(year FROM r."issuedOn")::int, "berlin_year"(r."createdAt"),
                                          "berlin_year"(r."voidedAt"))`;
  await tx.$executeRaw`
    DELETE FROM "DonationReceiptItem" i USING "DonationReceipt" r
     WHERE i."clubId" = ${clubId} AND r."clubId" = i."clubId" AND r."id" = i."receiptId"
       AND r."issuedOn" <= ${lastDay} AND ${receiptYear} <= ${last}`;
  add(
    await tx.$queryRaw<YearRow[]>`
      DELETE FROM "DonationReceipt" r
       WHERE r."clubId" = ${clubId} AND r."issuedOn" <= ${lastDay} AND ${receiptYear} <= ${last}
      RETURNING ${receiptYear} AS "year"`,
    "donationReceipts",
  );

  const donationYear = Prisma.sql`greatest(extract(year FROM d."receivedOn")::int, "berlin_year"(d."createdAt"),
    "berlin_year"(d."updatedAt"), "berlin_year"(d."voidedAt"), "berlin_year"(d."claimConfirmedAt"),
    extract(year FROM d."activityTo")::int, extract(year FROM d."claimDueOn")::int)`;
  const donationDue = Prisma.sql`d."clubId" = ${clubId} AND d."receivedOn" <= ${lastDay} AND ${donationYear} <= ${last}
    AND NOT EXISTS (SELECT 1 FROM "DonationReceiptItem" i WHERE i."clubId" = d."clubId" AND i."donationId" = d."id")`;
  const evidence = await tx.$queryRaw<{ documentId: string | null; year: number }[]>`
    DELETE FROM "DonationAttachment" a USING "Donation" d
     WHERE a."clubId" = ${clubId} AND d."clubId" = a."clubId" AND d."id" = a."donationId" AND ${donationDue}
    RETURNING a."documentId", ${donationYear} AS "year"`;
  for (const row of evidence)
    if (row.documentId && !documents.has(row.documentId)) documents.set(row.documentId, row.year);
  add(
    await tx.$queryRaw<YearRow[]>`
      DELETE FROM "Donation" d WHERE ${donationDue} RETURNING ${donationYear} AS "year"`,
    "donations",
  );

  const donorYear = Prisma.sql`greatest("berlin_year"(o."createdAt"), "berlin_year"(o."updatedAt"),
                                        "berlin_year"(o."restrictedAt"))`;
  add(
    await tx.$queryRaw<YearRow[]>`
      DELETE FROM "Donor" o
       WHERE o."clubId" = ${clubId} AND o."createdAt" < ${before} AND ${donorYear} <= ${last}
         AND NOT EXISTS (SELECT 1 FROM "Donation" d WHERE d."clubId" = o."clubId" AND d."donorId" = o."id")
         AND NOT EXISTS (SELECT 1 FROM "DonationReceipt" r WHERE r."clubId" = o."clubId" AND r."donorId" = o."id")
      RETURNING ${donorYear} AS "year"`,
    "donors",
  );

  // Beiträge: nur erledigte (bezahlt, gestrichen, ausgebucht) – ein offener Beitrag bleibt, bis er erledigt ist.
  const chargeDue = Prisma.sql`c."clubId" = ${clubId} AND c."year" <= ${last} AND c."status" <> 'OPEN'
    AND "charge_retention_year"(c) <= ${last}`;
  add(
    await tx.$queryRaw<YearRow[]>`
      UPDATE "Charge" c
         SET "title" = ${P}, "explanation" = ${P}, "calculation" = '{}'::jsonb, "debtorName" = ${P}, "payerName" = ${P},
             "voidReason" = CASE WHEN c."voidReason" IS NULL THEN NULL ELSE ${P} END,
             "writtenOffReason" = CASE WHEN c."writtenOffReason" IS NULL THEN NULL ELSE ${P} END
       WHERE ${chargeDue}
         AND (c."title" <> ${P} OR c."debtorName" <> ${P} OR c."payerName" <> ${P} OR c."calculation" <> '{}'::jsonb)
      RETURNING "charge_retention_year"(c) AS "year"`,
    "charges",
  );
  await tx.$executeRaw`
    UPDATE "ChargeLine" l SET "text" = ${P} FROM "Charge" c
     WHERE l."clubId" = ${clubId} AND c."clubId" = l."clubId" AND c."id" = l."chargeId" AND l."text" <> ${P}
       AND ${chargeDue}`;
  await tx.$executeRaw`
    UPDATE "ChargeAllocation" a SET "releaseReason" = ${P}
     WHERE a."clubId" = ${clubId} AND a."releasedAt" < ${before} AND a."releaseReason" <> ${P}
       AND greatest("berlin_year"(a."createdAt"), "berlin_year"(a."releasedAt")) <= ${last}`;
  add(
    await tx.$queryRaw<YearRow[]>`
      UPDATE "FeePayment" p SET "payerName" = ${P}
       WHERE p."clubId" = ${clubId} AND p."receivedOn" <= ${lastDay} AND p."payerName" <> ${P}
         AND "fee_payment_retention_year"(p) <= ${last}
      RETURNING "fee_payment_retention_year"(p) AS "year"`,
    "payments",
  );
  add(
    await tx.$queryRaw<YearRow[]>`
      UPDATE "DirectDebitItem" i SET "debtorName" = ${P}, "remittance" = ${P}
        FROM "DirectDebitBatch" b
       WHERE i."clubId" = ${clubId} AND b."clubId" = i."clubId" AND b."id" = i."batchId"
         AND b."collectionDate" <= ${lastDay} AND (i."debtorName" <> ${P} OR i."remittance" <> ${P})
         AND "direct_debit_item_retention_year"(i) <= ${last}
      RETURNING "direct_debit_item_retention_year"(i) AS "year"`,
    "debits",
  );
  // Ein Mandat, das seit über 10 Jahren nicht genutzt wurde, ist längst verfallen (36 Monate) – es wird dabei widerrufen.
  add(
    await tx.$queryRaw<YearRow[]>`
      UPDATE "SepaMandate" m
         SET "accountHolder" = ${P}, "ibanEncrypted" = '', "ibanMasked" = '', "ibanHash" = repeat('0', 64),
             "bic" = NULL, "bankName" = NULL, "status" = 'REVOKED', "revokedAt" = coalesce(m."revokedAt", now()),
             "revokedReason" = ${P}, "revokedById" = NULL
       WHERE m."clubId" = ${clubId} AND m."signedOn" <= ${lastDay} AND m."accountHolder" <> ${P}
         AND "sepa_mandate_retention_year"(m) <= ${last}
      RETURNING "sepa_mandate_retention_year"(m) AS "year"`,
    "mandates",
  );
  add(
    await tx.$queryRaw<YearRow[]>`
      UPDATE "FeeRun" r
         SET "warnings" = '[]'::jsonb,
             "revertReason" = CASE WHEN r."revertReason" IS NULL THEN NULL ELSE ${P} END
       WHERE r."clubId" = ${clubId} AND r."year" <= ${last}
         AND (r."warnings" <> '[]'::jsonb OR r."revertReason" <> ${P})
         AND "fee_run_retention_year"(r) <= ${last}
      RETURNING "fee_run_retention_year"(r) AS "year"`,
    "feeRuns",
  );

  // Kontoauszug: Umsätze löschen (die Buchung bleibt im Kassenbuch), danach leere Einlesungen.
  add(
    await tx.$queryRaw<YearRow[]>`
      DELETE FROM "BankTransaction" t
       WHERE t."clubId" = ${clubId} AND t."bookingDate" <= ${lastDay}
         AND "bank_transaction_retention_year"(t) <= ${last}
      RETURNING "bank_transaction_retention_year"(t) AS "year"`,
    "bankTransactions",
  );
  await tx.$executeRaw`
    DELETE FROM "BankImport" b
     WHERE b."clubId" = ${clubId} AND b."createdAt" < ${before}
       AND greatest("berlin_year"(b."createdAt"), extract(year FROM b."toDate")::int) <= ${last}
       AND NOT EXISTS (SELECT 1 FROM "BankTransaction" t WHERE t."clubId" = b."clubId" AND t."importId" = b."id")`;
}

/**
 * Dateien, an denen nichts mehr hängt: Belege, Spendennachweise und gebuchte Rechnungen kommen in den Papierkorb (die Frist
 * ist vorbei, die Datenbank lässt es zu) und werden gleich danach endgültig gelöscht. Andere Dokumente aus „Dokumente“
 * verlieren nur die Verknüpfung – sie gehören dem Verein.
 */
async function releaseDocuments(
  tx: Tx,
  clubId: string,
  documents: ReadonlyMap<string, number>,
): Promise<{ id: string; storageKey: string; year: number }[]> {
  if (documents.size === 0) return [];
  const rows = await tx.$queryRaw<{ id: string; storageKey: string }[]>`
    UPDATE "Document" d SET "deletedAt" = coalesce(d."deletedAt", now())
     WHERE d."clubId" = ${clubId} AND d."id" IN (${Prisma.join([...documents.keys()])})
       AND (d."category" IN (${RECEIPT_CATEGORY}, ${DONATION_EVIDENCE_CATEGORY})
            OR EXISTS (SELECT 1 FROM "Invoice" i WHERE i."clubId" = d."clubId" AND i."documentId" = d."id"))
       AND NOT EXISTS (SELECT 1 FROM "LedgerAttachment" a WHERE a."clubId" = d."clubId" AND a."documentId" = d."id")
       AND NOT EXISTS (SELECT 1 FROM "DonationAttachment" a WHERE a."clubId" = d."clubId" AND a."documentId" = d."id")
       AND NOT EXISTS (
         SELECT 1 FROM "Invoice" i JOIN "LedgerLine" l ON l."clubId" = i."clubId" AND l."invoiceId" = i."id"
          WHERE i."clubId" = d."clubId" AND i."documentId" = d."id")
    RETURNING d."id", d."storageKey"`;
  return rows.map((row) => ({ ...row, year: documents.get(row.id)! }));
}
