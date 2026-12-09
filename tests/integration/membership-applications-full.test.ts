import { describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ sent: [] as { to: string }[] }));
vi.mock("@/server/mail", () => ({
  sendMailDeferred: async (m: { to: string }) => void mail.sent.push(m),
  sendMail: async (m: { to: string }) => void mail.sent.push(m),
}));

import { listAccounts, setupLedger } from "@/modules/finance/ledger";
import { createCustomField } from "@/modules/members/custom-fields";
import { customFieldFormSchema } from "@/modules/members/custom-field-schemas";
import { getMember } from "@/modules/members/service";
import {
  applicationFormSchema,
  type ApplicationFormInput,
} from "@/modules/membership-applications/schemas";
import {
  acceptApplication,
  applyApplicationFinance,
  enableJoinLink,
  getJoinFormSettings,
  getJoinPage,
  getPendingApplicationFinance,
  listApplications,
  rejectApplication,
  submitApplication,
  updateJoinFormSettings,
} from "@/modules/membership-applications/service";
import { mandateIban, updateSepaSettings } from "@/modules/sepa/service";
import { prisma } from "@/server/db/client";
import { anonymizeMemberData } from "@/server/privacy/anonymize";
import { buildUserDataExport } from "@/server/privacy/export";
import { addUserToClub, contextFor, createClub, unique } from "../helpers/factories";

/** Vollständiger Beitrittsantrag (ADR-0030): Anschrift, Geschlecht, Beitragsart, Zahlweg, eigene Felder, Erziehungsberechtigte. */

const IBAN = "DE89370400440532013000";
let ipCounter = 0;
const freshIp = () => {
  ipCounter += 1;
  return { ip: `203.0.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`, ipPrefix: "203.0.0.0" };
};

/** Geburtsdatum für ein Kind (zehn Jahre alt) bzw. eine erwachsene Person. */
const yearsAgo = (years: number) => {
  const d = new Date();
  return `${d.getUTCFullYear() - years}-01-15`;
};

async function setup(name = unique("Antragsverein")) {
  const club = await createClub(name);
  const admin = await addUserToClub(club, "CLUB_ADMIN");
  const board = await addUserToClub(club, "BOARD");
  const member = await addUserToClub(club, "MEMBER");
  const ctx = {
    admin: await contextFor(admin.user.id, club.id),
    board: await contextFor(board.user.id, club.id),
    member: await contextFor(member.user.id, club.id),
  };
  // Vorstand ohne Finanzrecht (eigene Rolle): darf annehmen, aber kein Mandat anlegen.
  const boardNoFinance = {
    ...ctx.board,
    permissions: new Map([...ctx.board.permissions].filter(([key]) => !key.startsWith("finance:"))),
  };
  return { club, ctx: { ...ctx, boardNoFinance } };
}

async function enableSepa(ctx: Awaited<ReturnType<typeof setup>>["ctx"]["board"]) {
  await setupLedger(ctx, {
    ledgerStartDate: "2026-01-01",
    bankName: "Girokonto",
    bankInstitute: "",
    bankOpening: "0,00",
    withCash: false,
  });
  const bank = (await listAccounts(ctx))[0]!;
  await updateSepaSettings(ctx, {
    creditorId: "DE98ZZZ09999999999",
    creditorName: "Antragsverein",
    accountId: bank.id,
    iban: "DE02120300000000202051",
    prenotificationDays: "14",
  });
}

const settings = (over: Partial<Parameters<typeof updateJoinFormSettings>[1]> = {}) => ({
  addressRequired: true,
  offerDirectDebit: false,
  notice: "",
  bylawsUrl: "",
  ...over,
});

const input = (token: string, over: Partial<ApplicationFormInput> = {}) =>
  applicationFormSchema.parse({
    token,
    firstName: "Kim",
    lastName: "Kind",
    email: `${unique("kim")}@example.test`,
    street: "Lindenweg 3",
    postalCode: "12345",
    city: "Musterstadt",
    consent: true,
    ...over,
  });

const latest = (clubId: string, email: string) =>
  prisma.membershipApplication.findFirstOrThrow({ where: { clubId, email } });

describe("Vollständiger Beitrittsantrag", () => {
  it("Minderjährige: Erziehungsberechtigte Pflicht; alles wird beim Annehmen übernommen", async () => {
    const s = await setup();
    const field = await createCustomField(
      s.ctx.admin,
      customFieldFormSchema.parse({
        label: "Trikotgröße",
        type: "SELECT",
        optionsText: "S\nM\nL",
        visibility: "ADMIN_ONLY",
        askOnApplication: true,
      }),
    );
    await createCustomField(
      s.ctx.admin,
      customFieldFormSchema.parse({ label: "Intern", type: "TEXT", visibility: "ADMIN_ONLY" }),
    );
    const link = await enableJoinLink(s.ctx.admin, 10);
    const page = await getJoinPage(link.token);
    expect(page?.customFields.map((f) => f.label)).toEqual(["Trikotgröße"]);
    expect(page?.addressRequired).toBe(true);
    expect(page?.mandateText).toBeNull();

    // Ohne Erziehungsberechtigte scheitert schon die Prüfung des Formulars.
    const noGuardian = applicationFormSchema.safeParse({
      token: link.token,
      firstName: "Kim",
      lastName: "Kind",
      email: "kim@example.test",
      birthDate: yearsAgo(10),
      consent: true,
    });
    expect(noGuardian.success).toBe(false);
    expect(noGuardian.error?.issues.map((i) => i.path[0])).toEqual(
      expect.arrayContaining([
        "guardian1Name",
        "guardian1Email",
        "guardian1Phone",
        "guardianConsent",
      ]),
    );

    // Ohne Anschrift: der Dienst lehnt ab (Vereinseinstellung).
    await expect(
      submitApplication(input(link.token, { street: "", postalCode: "", city: "" }), freshIp()),
    ).rejects.toMatchObject({ code: "VALIDATION" });

    const data = input(link.token, {
      birthDate: yearsAgo(10),
      gender: "FEMALE",
      custom: { [field.id]: "m" },
      guardian1Name: "Petra Kind",
      guardian1Email: "Petra@Example.test",
      guardian1Phone: "0170 1234567",
      guardian2Name: "Paul Kind",
      guardianConsent: true,
    });
    await submitApplication(data, freshIp());
    const stored = await latest(s.club.id, data.email);
    expect(stored).toMatchObject({
      street: "Lindenweg 3",
      country: "DE",
      gender: "FEMALE",
      customValues: { [field.id]: "M" },
      guardianConsentVersion: "erziehungsberechtigte-2026-12",
      paymentMethod: null,
      ibanEncrypted: null,
    });
    expect(stored.guardians).toEqual([
      { name: "Petra Kind", email: "petra@example.test", phone: "0170 1234567" },
      { name: "Paul Kind", email: null, phone: null },
    ]);

    const { pending } = await listApplications(s.ctx.board);
    const dto = pending.find((a) => a.id === stored.id)!;
    expect(dto.guardians).toHaveLength(2);
    expect(dto.customValues).toEqual([{ label: "Trikotgröße", value: "M" }]);

    const result = await acceptApplication(s.ctx.board, stored.id);
    expect(result.financePending).toBe(false);
    const member = await getMember(s.ctx.admin, result.memberId);
    expect(member.contact).toMatchObject({
      street: "Lindenweg 3",
      postalCode: "12345",
      city: "Musterstadt",
      country: "DE",
    });
    expect(member.contact?.guardians.map((g) => g.name)).toEqual(["Petra Kind", "Paul Kind"]);
    expect(member.private?.gender).toBe("FEMALE");
    expect(member.customFields.find((f) => f.id === field.id)?.value).toBe("M");
  });

  it("Lastschrift im Antrag: nur mit Einstellung; mit Finanzrecht sofort Mandat, sonst bereit für die Kasse", async () => {
    const s = await setup();
    await enableSepa(s.ctx.board);
    const fee = await prisma.feeType.create({
      data: { clubId: s.club.id, name: "Erwachsene", kind: "BASE" },
    });
    const link = await enableJoinLink(s.ctx.admin, 10);
    const debit = (over: Partial<ApplicationFormInput> = {}) =>
      input(link.token, {
        birthDate: yearsAgo(30),
        feeTypeId: fee.id,
        paymentMethod: "DIRECT_DEBIT",
        accountHolder: "Kim Kind",
        iban: IBAN,
        mandateConsent: true,
        ...over,
      });

    // Standard aus: keine Lastschrift im Antrag.
    expect((await getJoinFormSettings(s.ctx.admin)).offerDirectDebit).toBe(false);
    expect((await getJoinPage(link.token))?.mandateText).toBeNull();
    await expect(submitApplication(debit(), freshIp())).rejects.toMatchObject({
      code: "VALIDATION",
    });

    await updateJoinFormSettings(s.ctx.admin, settings({ offerDirectDebit: true }));
    const page = await getJoinPage(link.token);
    expect(page?.mandateText).toContain("DE98ZZZ09999999999");
    expect(page?.feeTypes).toEqual([{ id: fee.id, name: "Erwachsene" }]);
    expect(
      await prisma.auditLog.count({
        where: { clubId: s.club.id, action: "club.join_form_updated" },
      }),
    ).toBe(1);

    // a) Annehmen mit Finanzrecht: Mandat sofort, Beitragsart und Zahlweg übernommen, IBAN am Antrag gelöscht.
    const first = debit();
    await submitApplication(first, freshIp());
    const a = await latest(s.club.id, first.email);
    expect(a.ibanEncrypted).not.toBeNull();
    expect(a.ibanEncrypted).not.toContain(IBAN);
    expect(a.ibanMasked).toMatch(/3000$/);
    const accepted = await acceptApplication(s.ctx.board, a.id);
    expect(accepted.financePending).toBe(false);
    const mandate = await prisma.sepaMandate.findFirstOrThrow({
      where: { clubId: s.club.id, memberId: accepted.memberId },
    });
    expect(mandateIban(s.club.id, mandate)).toBe(IBAN);
    expect(mandate.signedOn.toISOString().slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
    expect(
      await prisma.memberFinance.findFirst({ where: { memberId: accepted.memberId } }),
    ).toMatchObject({ paymentMethod: "DIRECT_DEBIT" });
    expect(
      await prisma.memberFeeAssignment.findFirst({ where: { memberId: accepted.memberId } }),
    ).toMatchObject({ kind: "ASSIGN", feeTypeId: fee.id });
    expect(await latest(s.club.id, first.email)).toMatchObject({
      ibanEncrypted: null,
      mandateId: mandate.id,
    });

    // b) Annehmen ohne Finanzrecht: Angaben liegen bereit, die Kasse übernimmt sie.
    const second = debit();
    await submitApplication(second, freshIp());
    const b = await latest(s.club.id, second.email);
    const res = await acceptApplication(s.ctx.boardNoFinance, b.id);
    expect(res.financePending).toBe(true);
    expect(await prisma.sepaMandate.count({ where: { memberId: res.memberId } })).toBe(0);
    expect(await getPendingApplicationFinance(s.ctx.member, res.memberId)).toBeNull();
    const ready = await getPendingApplicationFinance(s.ctx.board, res.memberId);
    expect(ready?.debit?.ibanMasked).toMatch(/3000$/);
    await expect(applyApplicationFinance(s.ctx.boardNoFinance, b.id)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await applyApplicationFinance(s.ctx.board, b.id);
    expect(await prisma.sepaMandate.count({ where: { memberId: res.memberId } })).toBe(1);
    expect(await getPendingApplicationFinance(s.ctx.board, res.memberId)).toBeNull();
    await expect(applyApplicationFinance(s.ctx.board, b.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });

    // c) Ablehnen: Bankdaten sofort gelöscht.
    const third = debit();
    await submitApplication(third, freshIp());
    const c = await latest(s.club.id, third.email);
    await rejectApplication(s.ctx.board, c.id);
    expect(await latest(s.club.id, third.email)).toMatchObject({
      accountHolder: null,
      ibanEncrypted: null,
      ibanMasked: null,
      mandateText: null,
    });

    // d) IBAN nicht mehr lesbar (z. B. nach Schlüsselwechsel): Annehmen klappt trotzdem, Bankdaten verworfen, Überweisung.
    const fourth = debit();
    await submitApplication(fourth, freshIp());
    const d = await latest(s.club.id, fourth.email);
    await prisma.membershipApplication.update({
      where: { id: d.id },
      data: { ibanEncrypted: "v1.kaputt" },
    });
    const lost = await acceptApplication(s.ctx.board, d.id);
    expect(lost).toMatchObject({ financePending: false, mandateLost: true });
    expect(await prisma.sepaMandate.count({ where: { memberId: lost.memberId } })).toBe(0);
    expect(
      await prisma.memberFinance.findFirst({ where: { memberId: lost.memberId } }),
    ).toMatchObject({ paymentMethod: "TRANSFER" });
    expect(
      await prisma.memberFeeAssignment.findFirst({ where: { memberId: lost.memberId } }),
    ).toMatchObject({ feeTypeId: fee.id });
    expect(await latest(s.club.id, fourth.email)).toMatchObject({
      ibanEncrypted: null,
      mandateId: null,
    });
    expect(
      await prisma.auditLog.count({
        where: { clubId: s.club.id, action: "finance.application_mandate_unreadable" },
      }),
    ).toBe(1);
    expect(accepted.mandateLost).toBe(false);
  });

  it("Satzung bestätigen, Einstellungen nur mit Vereinsrecht, unbekannte Beitragsart abgelehnt", async () => {
    const s = await setup();
    await expect(getJoinFormSettings(s.ctx.member)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateJoinFormSettings(s.ctx.member, settings())).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await updateJoinFormSettings(
      s.ctx.admin,
      settings({ addressRequired: false, bylawsUrl: "https://example.test/satzung.pdf" }),
    );
    const link = await enableJoinLink(s.ctx.admin, 10);
    expect(await getJoinPage(link.token)).toMatchObject({
      addressRequired: false,
      bylawsUrl: "https://example.test/satzung.pdf",
    });
    await expect(
      submitApplication(input(link.token, { street: "", postalCode: "", city: "" }), freshIp()),
    ).rejects.toMatchObject({
      code: "VALIDATION",
      fieldErrors: { bylawsConfirmed: expect.anything() },
    });
    await expect(
      submitApplication(
        input(link.token, {
          bylawsConfirmed: true,
          feeTypeId: "0190a0a0-0000-7000-8000-000000000000",
        }),
        freshIp(),
      ),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    const ok = input(link.token, { street: "", postalCode: "", city: "", bylawsConfirmed: true });
    await submitApplication(ok, freshIp());
    expect((await latest(s.club.id, ok.email)).bylawsConfirmedAt).not.toBeNull();
  });

  it("Zwei Vereine: Beitragsart und Antrag des anderen Vereins sind „nicht gefunden“", async () => {
    const a = await setup();
    const b = await setup();
    await enableSepa(a.ctx.board);
    await updateJoinFormSettings(a.ctx.admin, settings({ offerDirectDebit: true }));
    const foreignFee = await prisma.feeType.create({
      data: { clubId: b.club.id, name: "Fremd", kind: "BASE" },
    });
    const link = await enableJoinLink(a.ctx.admin, 10);
    await expect(
      submitApplication(input(link.token, { feeTypeId: foreignFee.id }), freshIp()),
    ).rejects.toMatchObject({ code: "VALIDATION" });

    const data = input(link.token, {
      paymentMethod: "DIRECT_DEBIT",
      accountHolder: "Kim Kind",
      iban: IBAN,
      mandateConsent: true,
    });
    await submitApplication(data, freshIp());
    const app = await latest(a.club.id, data.email);
    const accepted = await acceptApplication(a.ctx.boardNoFinance, app.id);
    // Verein B sieht weder die bereitliegenden Angaben noch kann er sie übernehmen.
    expect(await getPendingApplicationFinance(b.ctx.board, accepted.memberId)).toBeNull();
    await expect(applyApplicationFinance(b.ctx.board, app.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(acceptApplication(b.ctx.board, app.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("Datenschutz: Erziehungsberechtigte in der Auskunft und bei der Anonymisierung gelöscht", async () => {
    const s = await setup();
    const link = await enableJoinLink(s.ctx.admin, 10);
    const data = input(link.token, {
      birthDate: yearsAgo(12),
      guardian1Name: "Petra Kind",
      guardian1Email: "petra@example.test",
      guardian1Phone: "0170 1234567",
      guardianConsent: true,
    });
    await submitApplication(data, freshIp());
    const app = await latest(s.club.id, data.email);
    const { memberId } = await acceptApplication(s.ctx.board, app.id);
    // Mitglied mit Konto verknüpfen, damit die Auskunft (je Konto) den Datensatz enthält.
    const user = await addUserToClub(s.club, "MEMBER");
    await prisma.member.update({ where: { id: user.member.id }, data: { userId: null } });
    await prisma.member.update({ where: { id: memberId }, data: { userId: user.user.id } });
    const exported = JSON.stringify(await buildUserDataExport(user.user.id));
    expect(exported).toContain("Petra Kind");
    expect(exported).toContain("erziehungsberechtigte");

    await prisma.$transaction((tx) => anonymizeMemberData(tx, s.club.id, memberId));
    expect(await prisma.memberGuardian.count({ where: { memberId } })).toBe(0);
  });
});
