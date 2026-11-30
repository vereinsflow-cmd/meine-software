import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  addBerlinDays,
  formatCalendarDate,
  toDateInputValue,
  todayCalendarDate,
} from "@/lib/dates";
import { prisma } from "@/server/db/client";
import { toActionError } from "@/server/action";
import {
  getReceipt,
  getReceiptsPage,
  issueReceipt,
  recordReceiptCopy,
  voidReceipt,
} from "@/modules/donations/receipts";
import {
  listDonations,
  recordDonation,
  unassignDonation,
  updateTaxSettings,
  voidDonation,
} from "@/modules/donations/service";
import { listAccounts, reverseEntry, setupLedger } from "@/modules/finance/ledger";
import { addUserToClub, contextFor, createClub, createMember } from "../helpers/factories";

/** Zuwendungsbestätigungen (Etappe 16) gegen die echte Datenbank. */

const day = (offset = 0) => toDateInputValue(addBerlinDays(new Date(), offset));
const thisYear = () => todayCalendarDate().getUTCFullYear();
const label = (n: number) => `ZB-${thisYear()}-${String(n).padStart(4, "0")}`;

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const mapped = toActionError(error);
    return [mapped.message, ...Object.values(mapped.fieldErrors ?? {}).flat()].join(" | ");
  }
  throw new Error("Es wurde ein Fehler erwartet.");
}

async function setup(name = "Bestätigungsverein") {
  const club = await createClub(name);
  await prisma.club.update({
    where: { id: club.id },
    data: { street: "Sportplatzweg 1", postalCode: "12345", city: "Musterstadt" },
  });
  const board = await addUserToClub(club, "BOARD");
  const member = await addUserToClub(club, "MEMBER");
  const ctx = {
    board: await contextFor(board.user.id, club.id),
    member: await contextFor(member.user.id, club.id),
  };
  await setupLedger(ctx.board, {
    ledgerStartDate: `${thisYear()}-01-01`,
    bankName: "Girokonto",
    bankOpening: "1.000,00",
    withCash: true,
    cashName: "Barkasse",
    cashOpening: "100,00",
  });
  const accounts = await listAccounts(ctx.board);
  const bank = accounts.find((a) => a.kind === "BANK")!;
  const cash = accounts.find((a) => a.kind === "CASH")!;
  const marta = await createMember(club.id, { firstName: "Marta", lastName: "Wolff" });
  await prisma.member.update({
    where: { id: marta.id },
    data: { street: "Lindenweg 7", postalCode: "12345", city: "Musterstadt" },
  });
  const tax = (over: Record<string, unknown> = {}) =>
    updateTaxSettings(ctx.board, {
      taxOffice: "Musterstadt",
      taxNumber: "12/345/67890",
      exemptionKind: "EXEMPTION_NOTICE",
      exemptionDate: `${thisYear() - 1}-03-14`,
      exemptionLastYear: String(thisYear() - 3),
      taxPurposes: "des Sports",
      taxPurposesStatute: "",
      membershipFeesDeductible: false,
      ...over,
    });
  const company = {
    donorMode: "NEW",
    donorKind: "COMPANY",
    donorName: "Autohaus <Brinkmann> GmbH",
    street: "Industriestraße 4",
    postalCode: "12345",
    city: "Musterstadt",
  };
  // Marta: Überweisung über 300 € und eine Aufwandsspende – beide brauchen eine Bestätigung.
  const transfer = await recordDonation(ctx.board, {
    kind: "MONEY",
    donorMode: "MEMBER",
    memberId: marta.id,
    amount: "350,00",
    receivedOn: day(-3),
    accountId: bank.id,
    target: "frei",
  });
  const waiver = await recordDonation(ctx.board, {
    kind: "EXPENSE_WAIVER",
    donorMode: "MEMBER",
    memberId: marta.id,
    amount: "240,00",
    receivedOn: day(),
    target: "frei",
    activityText: "Fahrten zu Auswärtsspielen der D-Jugend, 800 km × 0,30 €",
    waiverBasis: "STATUTE",
    claimGrantedOn: day(-60),
    activityFrom: day(-30),
    activityTo: day(-2),
    claimDueOn: day(-1),
    claimConfirmed: true,
  });
  // Firma: bar 50 € (bar ist immer „nötig“).
  const cashGift = await recordDonation(ctx.board, {
    kind: "MONEY",
    ...company,
    amount: "50,00",
    receivedOn: day(),
    accountId: cash.id,
    paymentMethod: "CASH",
    target: "frei",
  });
  const donor = await prisma.donor.findFirstOrThrow({
    where: { clubId: club.id, kind: "COMPANY" },
  });
  return { club, ctx, bank, cash, marta, tax, transfer, waiver, cashGift, donor };
}

describe("Zuwendungsbestätigungen", () => {
  it("ohne Finanzamt-Angaben keine; einzeln über Geld: Nummer, Doppel, gesperrte Spende, Storno, neue Nummer", async () => {
    const { club, ctx, tax, cashGift, transfer } = await setup();
    const before = await getReceiptsPage(ctx.board, thisYear());
    expect(before.canIssue).toBe(false);
    expect(before.blockers.join(" ")).toMatch(/Finanzamt-Angaben/);
    expect(await failure(issueReceipt(ctx.board, { donationIds: [cashGift.donationId] }))).toMatch(
      /Finanzamt-Angaben/,
    );
    await tax();

    const page = await getReceiptsPage(ctx.board, thisYear());
    expect(page.blockers).toEqual([]);
    expect(
      page.candidates.map((c) => [c.donor.name, c.kind, c.donations.length, c.totalCents]),
    ).toEqual([
      ["Autohaus <Brinkmann> GmbH", "MONEY", 1, 5_000],
      ["Marta Wolff", "COLLECTIVE", 2, 59_000],
    ]);
    expect(await failure(issueReceipt(ctx.member, { donationIds: [cashGift.donationId] }))).toMatch(
      /Berechtigung/,
    );

    const first = await issueReceipt(ctx.board, { donationIds: [cashGift.donationId] });
    expect(first.label).toBe(label(1));
    const receipt = (await getReceipt(ctx.board, first.id))!;
    expect(receipt).toMatchObject({ kind: "MONEY", totalCents: 5_000, intact: true });
    expect(receipt.sha256).toBe(createHash("sha256").update(receipt.html).digest("hex"));
    // Name maskiert, Betrag in Worten, „Nein“ beim Verzicht angekreuzt, Mitgliedsbeiträge nicht abziehbar.
    expect(receipt.html).toContain("Autohaus &lt;Brinkmann&gt; GmbH");
    expect(receipt.html).not.toContain("<Brinkmann>");
    expect(receipt.html).toContain("fünfzig Euro");
    expect(receipt.html).toContain('Nein <span class="zb-mark" aria-hidden="true">☒</span>');
    expect(receipt.html).toContain("Musterstadt StNr. 12/345/67890");
    expect(receipt.html).toContain(
      "Es wird bestätigt, dass es sich nicht um einen Mitgliedsbeitrag handelt",
    );
    expect(receipt.html).toContain(`Musterstadt, ${formatCalendarDate(todayCalendarDate())}`);

    // Die Spende zeigt „erstellt“ und ist gesperrt – auch ihre Buchung.
    const rows = await listDonations(ctx.board, { year: thisYear(), status: "erstellt" });
    expect(rows.rows.map((r) => [r.donationId, r.receiptId])).toEqual([
      [cashGift.donationId, first.id],
    ]);
    expect(await failure(issueReceipt(ctx.board, { donationIds: [cashGift.donationId] }))).toMatch(
      new RegExp(`schon die Bestätigung ${label(1)}`),
    );
    expect(await failure(unassignDonation(ctx.board, { id: cashGift.donationId }))).toMatch(
      new RegExp(`Zuwendungsbestätigung ${label(1)}`),
    );
    expect(
      await failure(reverseEntry(ctx.board, { id: cashGift.entryId!, reason: "falsch" })),
    ).toMatch(new RegExp(`storniere zuerst die Bestätigung`));
    await expect(
      prisma.donation.update({
        where: { id: cashGift.donationId },
        data: { purposeText: "Vereinsheim" },
      }),
    ).rejects.toThrow(/DONATION_LOCKED/);
    await prisma.donation.update({
      where: { id: cashGift.donationId },
      data: { note: "Quittung übergeben" },
    });

    // Das Doppel bleibt, wie es ist.
    await expect(
      prisma.donationReceipt.update({ where: { id: first.id }, data: { html: "<p>anders</p>" } }),
    ).rejects.toThrow(/RECEIPT_LOCKED/);
    await expect(prisma.donationReceipt.delete({ where: { id: first.id } })).rejects.toThrow(
      /RECEIPT_LOCKED/,
    );
    await expect(
      prisma.donationReceiptItem.create({
        data: {
          clubId: club.id,
          receiptId: first.id,
          donationId: transfer.donationId,
          receivedOn: (
            await prisma.donation.findUniqueOrThrow({ where: { id: transfer.donationId } })
          ).receivedOn,
          amountCents: 35_000,
          waiver: false,
        },
      }),
    ).rejects.toThrow(/RECEIPT_INVALID/);

    // Zweitschrift im Protokoll; Storno gibt die Spende frei – neue Bestätigung mit der nächsten Nummer.
    await recordReceiptCopy(ctx.board, { id: first.id });
    expect(await failure(voidReceipt(ctx.board, { id: first.id, reason: "" }))).toMatch(/Grund/);
    await voidReceipt(ctx.board, { id: first.id, reason: "Betrag war falsch erfasst" });
    expect(await failure(voidReceipt(ctx.board, { id: first.id, reason: "noch mal" }))).toMatch(
      /schon storniert/,
    );
    expect(await failure(recordReceiptCopy(ctx.board, { id: first.id }))).toMatch(
      /keine Zweitschrift/,
    );
    const afterVoid = await listDonations(ctx.board, { year: thisYear(), status: "noetig" });
    expect(afterVoid.rows.map((r) => r.donationId)).toContain(cashGift.donationId);
    const again = await issueReceipt(ctx.board, { donationIds: [cashGift.donationId] });
    expect(again.label).toBe(label(2));
    const issued = (await getReceiptsPage(ctx.board, thisYear())).issued;
    expect(issued.map((r) => [r.label, r.voided])).toEqual([
      [label(2), false],
      [label(1), true],
    ]);
    const audit = await prisma.auditLog.findMany({
      where: { entityId: first.id },
      orderBy: { createdAt: "asc" },
      select: { action: true, summary: true },
    });
    expect(audit.map((a) => a.action)).toEqual([
      "finance.donation_receipt_issued",
      "finance.donation_receipt_copy",
      "finance.donation_receipt_voided",
    ]);
    expect(audit[0]!.summary).not.toContain("Brinkmann");
  });

  it("Sammelbestätigung über Geld und Aufwand; Anlage mit Verzicht ja/nein; Spender gemischt oder Jahre gemischt geht nicht", async () => {
    const { ctx, tax, transfer, waiver, cashGift } = await setup();
    await tax({ membershipFeesDeductible: true });
    expect(
      await failure(
        issueReceipt(ctx.board, { donationIds: [transfer.donationId, cashGift.donationId] }),
      ),
    ).toMatch(/eines Spenders/);
    const collective = await issueReceipt(ctx.board, {
      donationIds: [waiver.donationId, transfer.donationId],
    });
    const receipt = (await getReceipt(ctx.board, collective.id))!;
    expect(receipt).toMatchObject({
      kind: "COLLECTIVE",
      totalCents: 59_000,
      donorName: "Marta Wolff",
    });
    expect(receipt.html).toContain("Sammelbestätigung über Geldzuwendungen/Mitgliedsbeiträge");
    expect(receipt.html).toContain("fünfhundertneunzig Euro");
    expect(receipt.html).toContain(`01.01.${thisYear()} – `);
    expect(receipt.html).toContain("Anlage zur Sammelbestätigung");
    expect(receipt.html.match(/<td>Geldzuwendung<\/td><td>(ja|nein)<\/td>/g)).toEqual([
      "<td>Geldzuwendung</td><td>nein</td>",
      "<td>Geldzuwendung</td><td>ja</td>",
    ]);
    // Mitgliedsbeiträge abziehbar: der Satz dazu entfällt.
    expect(receipt.html).not.toContain("nicht um einen Mitgliedsbeitrag");
    const items = await prisma.donationReceiptItem.findMany({
      where: { receiptId: collective.id },
      orderBy: { receivedOn: "asc" },
    });
    expect(items.map((i) => [i.amountCents, i.waiver, i.active])).toEqual([
      [35_000, false, true],
      [24_000, true, true],
    ]);
  });

  it("Sachspende: Privatvermögen nur mit Unterlagen zur Wertermittlung; eigene Bestätigung; Storno der Spende gesperrt", async () => {
    const { ctx, tax, marta, cashGift } = await setup();
    await tax({
      exemptionKind: "FINDING_60A",
      exemptionLastYear: "",
      taxPurposesStatute: "den Sport",
    });
    const inKind = (valuationDocs: boolean) =>
      recordDonation(ctx.board, {
        kind: "IN_KIND",
        donorMode: "MEMBER",
        memberId: marta.id,
        amount: "180,00",
        receivedOn: day(),
        target: "frei",
        itemDescription: "Ein Satz Trikots, gebraucht, gut erhalten, Kaufpreis 2023: 300 €",
        inKindOrigin: "PRIVATE",
        valuationDocs,
      });
    const without = await inKind(false);
    expect(await failure(issueReceipt(ctx.board, { donationIds: [without.donationId] }))).toMatch(
      /Unterlagen zur Wertermittlung/,
    );
    const withDocs = await inKind(true);
    expect(
      await failure(
        issueReceipt(ctx.board, { donationIds: [withDocs.donationId, without.donationId] }),
      ),
    ).toMatch(/eigene Bestätigung/);
    const issued = await issueReceipt(ctx.board, { donationIds: [withDocs.donationId] });
    const receipt = (await getReceipt(ctx.board, issued.id))!;
    expect(receipt.kind).toBe("IN_KIND");
    expect(receipt.html).toContain("Bestätigung über Sachzuwendungen");
    expect(receipt.html).toContain("Wert der Zuwendung – in Ziffern –");
    expect(receipt.html).toContain(
      "Die Sachzuwendung stammt nach den Angaben des Zuwendenden aus dem Privatvermögen.",
    );
    expect(receipt.html).toContain("Geeignete Unterlagen, die zur Wertermittlung gedient haben");
    expect(receipt.html).toContain(
      "nach § 60a AO gesondert festgestellt. Wir fördern nach unserer Satzung den Sport.",
    );
    expect(receipt.html).not.toContain("Verzicht auf Erstattung");
    expect(
      await failure(voidDonation(ctx.board, { id: withDocs.donationId, reason: "falsch" })),
    ).toMatch(/Zuwendungsbestätigung/);
    // Gesperrter Spender: keine Bestätigung mehr.
    await prisma.donor.updateMany({
      where: {
        id: (await prisma.donation.findUniqueOrThrow({ where: { id: cashGift.donationId } }))
          .donorId!,
      },
      data: { restrictedAt: new Date(), restrictedReason: "Löschantrag" },
    });
    expect(await failure(issueReceipt(ctx.board, { donationIds: [cashGift.donationId] }))).toMatch(
      /gesperrt/,
    );
  });

  it("Anschrift fehlt: Zeile mit Hinweis, Erstellen abgelehnt; andere Vereine sehen nichts", async () => {
    const { ctx, tax, marta, transfer } = await setup();
    await tax();
    await prisma.member.update({ where: { id: marta.id }, data: { street: null } });
    const page = await getReceiptsPage(ctx.board, thisYear());
    const row = page.candidates.find((c) => c.donor.name === "Marta Wolff")!;
    expect(row.blocker).toMatch(/Adresse fehlt/);
    expect(await failure(issueReceipt(ctx.board, { donationIds: [transfer.donationId] }))).toMatch(
      /Anschrift von Marta Wolff fehlt/,
    );
    await prisma.member.update({ where: { id: marta.id }, data: { street: "Lindenweg 7" } });
    const issued = await issueReceipt(ctx.board, { donationIds: [transfer.donationId] });

    const other = await setup("Anderer Verein");
    expect(await getReceipt(other.ctx.board, issued.id)).toBeNull();
    expect(await failure(voidReceipt(other.ctx.board, { id: issued.id, reason: "fremd" }))).toMatch(
      /nicht gefunden|gibt es nicht/,
    );
  });
});
