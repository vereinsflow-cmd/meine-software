import { beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ sent: [] as { to: string }[] }));
vi.mock("@/server/mail", () => ({
  sendMailDeferred: async (m: { to: string }) => void mail.sent.push(m),
  sendMail: async (m: { to: string }) => void mail.sent.push(m),
}));

import { MANDATE_CONSENT_VERSION } from "@/lib/change-requests";
import { listAccounts, setupLedger } from "@/modules/finance/ledger";
import {
  approveChangeRequest,
  countPendingChangeRequests,
  getMyMemberData,
  listPendingChangeRequests,
  rejectChangeRequest,
  requestBankChange,
  requestContactChange,
  updateSelfServiceSettings,
  withdrawChangeRequest,
} from "@/modules/members/change-requests";
import { createCustomField, updateCustomField } from "@/modules/members/custom-fields";
import { customFieldFormSchema } from "@/modules/members/custom-field-schemas";
import { createMandate, updateSepaSettings } from "@/modules/sepa/service";
import { prisma } from "@/server/db/client";
import { expireStaleBankChangeRequests, purgeOldChangeRequests } from "@/server/jobs/retention";
import { anonymizeMemberData } from "@/server/privacy/anonymize";
import { buildUserDataExport } from "@/server/privacy/export";
import { addUserToClub, contextFor, createClub, createDepartment } from "../helpers/factories";

/** Selbstpflege mit Freigabe (ADR-0029) gegen die echte Datenbank. */

const NEW_IBAN = "DE02120300000000202051";
const OLD_IBAN = "DE89370400440532013000";

const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => "kein Fehler",
    (error: unknown) => (error as { code?: string }).code ?? String(error),
  );

beforeEach(() => {
  mail.sent.length = 0;
});

async function setup(name = "Selbstpflegeverein") {
  const club = await createClub(name);
  const fussball = await createDepartment(club.id, "Fußball");
  const admin = await addUserToClub(club, "CLUB_ADMIN");
  const board = await addUserToClub(club, "BOARD");
  const lead = await addUserToClub(club, "DEPARTMENT_LEAD", { ledDepartmentIds: [fussball.id] });
  const member = await addUserToClub(club, "MEMBER", { firstName: "Mia", lastName: "Mitglied" });
  await prisma.member.update({
    where: { id: member.member.id },
    data: { street: "Alte Straße 1", postalCode: "12345", city: "Altstadt", phone: "0301" },
  });
  return {
    club,
    fussball,
    member,
    ctx: {
      admin: await contextFor(admin.user.id, club.id),
      board: await contextFor(board.user.id, club.id),
      lead: await contextFor(lead.user.id, club.id),
      member: await contextFor(member.user.id, club.id),
    },
  };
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
    creditorName: "Selbstpflegeverein",
    accountId: bank.id,
    iban: OLD_IBAN,
    prenotificationDays: "14",
  });
}

describe("Änderungsanträge: Kontaktdaten", () => {
  it("beantragen → alt/neu sichtbar → übernehmen; eigenes Feld; Benachrichtigung; Protokoll ohne Werte", async () => {
    const { ctx, member, club } = await setup();
    const field = await createCustomField(
      ctx.admin,
      customFieldFormSchema.parse({
        label: "Trikot",
        type: "SELECT",
        optionsText: "S\nM",
        visibility: "MEMBER_EDITABLE",
      }),
    );
    const result = await requestContactChange(ctx.member, {
      street: "Neue Straße 2",
      postalCode: "12345",
      city: "Altstadt",
      phone: "0301",
      email: member.user.email,
      gender: "FEMALE",
      custom: { [field.id]: "m" },
    });
    expect(result.applied).toEqual([]);
    expect(result.pending.sort()).toEqual(["Geschlecht", "Straße und Hausnummer", "Trikot"]);
    // Zweiter Antrag geht erst nach Rücknahme.
    expect(await failure(requestContactChange(ctx.member, { street: "X 1", custom: {} }))).toBe(
      "CONFLICT",
    );
    expect(await countPendingChangeRequests(ctx.admin)).toBe(1);
    const [pending] = await listPendingChangeRequests(ctx.admin);
    expect(pending!.changes.street).toEqual({
      label: "Straße und Hausnummer",
      from: "Alte Straße 1",
      to: "Neue Straße 2",
    });
    expect(pending!.changes.gender!.to).toBe("weiblich");
    // Wer das Mitglied ändern darf, bekommt einen Hinweis.
    expect(
      await prisma.notification.count({
        where: { clubId: club.id, title: { startsWith: "Änderungsantrag von" } },
      }),
    ).toBeGreaterThan(0);

    await approveChangeRequest(ctx.admin, pending!.id);
    const after = await prisma.member.findUniqueOrThrow({ where: { id: member.member.id } });
    expect(after.street).toBe("Neue Straße 2");
    expect(after.gender).toBe("FEMALE");
    expect(
      (await prisma.memberCustomFieldValue.findFirstOrThrow({ where: { fieldId: field.id } }))
        .value,
    ).toBe("M");
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { clubId: club.id, action: "member.change_approved" },
    });
    expect(JSON.stringify(log)).not.toContain("Neue Straße");
    expect(await failure(approveChangeRequest(ctx.admin, pending!.id))).toBe("NOT_FOUND");
  });

  it("übernehmen prüft eigene Felder gegen die aktuelle Definition", async () => {
    const { ctx, member } = await setup();
    const parse = (over: Record<string, unknown>) =>
      customFieldFormSchema.parse({
        label: "Trikot",
        type: "SELECT",
        optionsText: "S\nM",
        visibility: "MEMBER_EDITABLE",
        ...over,
      });
    const size = await createCustomField(ctx.admin, parse({}));
    const note = await createCustomField(
      ctx.admin,
      parse({ label: "Spitzname", type: "TEXT", optionsText: "" }),
    );
    await requestContactChange(ctx.member, {
      street: "Neue Straße 2",
      custom: { [size.id]: "M", [note.id]: "Mimi" },
    });
    // Zwischen Antrag und Freigabe: Option „M“ entfernt, Spitzname nur noch für die Verwaltung.
    await updateCustomField(ctx.admin, size.id, parse({ optionsText: "S\nL" }));
    await updateCustomField(
      ctx.admin,
      note.id,
      parse({ label: "Spitzname", type: "TEXT", optionsText: "", visibility: "ADMIN_ONLY" }),
    );
    const [pending] = await listPendingChangeRequests(ctx.admin);
    await approveChangeRequest(ctx.admin, pending!.id);
    expect(
      (await prisma.member.findUniqueOrThrow({ where: { id: member.member.id } })).street,
    ).toBe("Neue Straße 2");
    expect(
      await prisma.memberCustomFieldValue.count({ where: { memberId: member.member.id } }),
    ).toBe(0);
  });

  it("Vereinseinstellung: Telefon und E-Mail sofort, Rest mit Freigabe; ablehnen mit Begründung", async () => {
    const { ctx, member } = await setup();
    await updateSelfServiceSettings(ctx.admin, { autoApplyContact: true });
    const result = await requestContactChange(ctx.member, {
      street: "Alte Straße 1",
      postalCode: "54321",
      city: "Altstadt",
      phone: "0999 123",
      email: "mia@example.test",
      custom: {},
    });
    expect(result.applied.sort()).toEqual(["Kontakt-E-Mail", "Telefon"]);
    expect(result.pending).toEqual(["PLZ"]);
    const row = await prisma.member.findUniqueOrThrow({ where: { id: member.member.id } });
    expect(row.phone).toBe("0999 123");
    expect(row.postalCode).toBe("12345");

    const [pending] = await listPendingChangeRequests(ctx.admin);
    expect(await failure(rejectChangeRequest(ctx.admin, { id: pending!.id, reason: "" }))).toBe(
      "VALIDATION",
    );
    await rejectChangeRequest(ctx.admin, { id: pending!.id, reason: "PLZ passt nicht zum Ort." });
    const mine = await getMyMemberData(ctx.member);
    expect(mine!.pendingContact).toBeNull();
    expect(mine!.recent[0]).toMatchObject({
      status: "REJECTED",
      rejectionReason: "PLZ passt nicht zum Ort.",
    });
  });

  it("zurücknehmen; nichts geändert = Fehler; Vier Augen", async () => {
    const { ctx, member } = await setup();
    expect(
      await failure(
        requestContactChange(ctx.member, {
          street: "Alte Straße 1",
          postalCode: "12345",
          city: "Altstadt",
          phone: "0301",
          email: member.user.email,
          custom: {},
        }),
      ),
    ).toBe("VALIDATION");
    await requestContactChange(ctx.admin, { street: "Adminweg 1", custom: {} });
    const own = await prisma.memberChangeRequest.findFirstOrThrow({
      where: { memberId: ctx.admin.memberId! },
    });
    // Eigener Antrag: nicht in der eigenen Liste, Übernehmen verboten.
    expect((await listPendingChangeRequests(ctx.admin)).map((r) => r.id)).not.toContain(own.id);
    expect(await failure(approveChangeRequest(ctx.admin, own.id))).toBe("FORBIDDEN");
    await withdrawChangeRequest(ctx.admin, own.id);
    expect(
      (await prisma.memberChangeRequest.findUniqueOrThrow({ where: { id: own.id } })).status,
    ).toBe("WITHDRAWN");
  });

  it("Rechte: Abteilungsleitung nur für Mitglieder ihrer Abteilung", async () => {
    const { ctx, fussball, member, club } = await setup();
    await requestContactChange(ctx.member, { street: "Neue Straße 2", custom: {} });
    const id = (await prisma.memberChangeRequest.findFirstOrThrow({ where: { clubId: club.id } }))
      .id;
    expect(await listPendingChangeRequests(ctx.lead)).toEqual([]);
    expect(await failure(approveChangeRequest(ctx.lead, id))).toBe("NOT_FOUND");
    await prisma.memberDepartment.create({
      data: { clubId: club.id, memberId: member.member.id, departmentId: fussball.id },
    });
    const lead = await contextFor(ctx.lead.userId, club.id);
    expect((await listPendingChangeRequests(lead)).map((r) => r.id)).toEqual([id]);
    await approveChangeRequest(lead, id);
  });
});

describe("Änderungsanträge: Kontowechsel", () => {
  it("nur mit Lastschrift; IBAN verschlüsselt; Finanzrecht widerruft altes und legt neues Mandat an", async () => {
    const { ctx, member, club } = await setup();
    expect((await getMyMemberData(ctx.member))!.bank).toBeNull();
    expect(
      await failure(
        requestBankChange(ctx.member, { accountHolder: "Mia", iban: NEW_IBAN, consent: true }),
      ),
    ).toBe("FORBIDDEN");
    await enableSepa(ctx.board);
    const old = await createMandate(ctx.board, {
      memberId: member.member.id,
      accountHolder: "Mia Mitglied",
      iban: OLD_IBAN,
      signedOn: "2026-01-02",
    });
    expect(
      await failure(
        requestBankChange(ctx.member, { accountHolder: "Mia", iban: "DE00123", consent: true }),
      ),
    ).toBe("VALIDATION");
    const consentedAt = new Date("2026-11-20T10:00:00Z");
    await requestBankChange(
      ctx.member,
      { accountHolder: "Mia Mitglied", iban: NEW_IBAN, consent: true },
      consentedAt,
    );
    const raw = await prisma.memberChangeRequest.findFirstOrThrow({
      where: { clubId: club.id, kind: "BANK" },
    });
    expect(raw.ibanEncrypted).not.toContain(NEW_IBAN);
    expect(raw.ibanMasked).toBe("DE02 •••• 2051");
    expect(raw.consentVersion).toBe(MANDATE_CONSENT_VERSION);
    expect(raw.consentText).toContain("DE98ZZZ09999999999");
    const logs = await prisma.auditLog.findMany({ where: { clubId: club.id } });
    expect(JSON.stringify(logs)).not.toContain(NEW_IBAN);

    // Mitglieder ändern reicht nicht – Kontowechsel nur mit Finanzrecht.
    expect(await failure(approveChangeRequest(ctx.lead, raw.id))).toBe("NOT_FOUND");
    expect((await listPendingChangeRequests(ctx.lead)).length).toBe(0);
    await approveChangeRequest(ctx.board, raw.id);

    const mandates = await prisma.sepaMandate.findMany({
      where: { memberId: member.member.id },
      orderBy: { createdAt: "asc" },
    });
    expect(mandates).toHaveLength(2);
    expect(mandates[0]).toMatchObject({
      id: old.id,
      status: "REVOKED",
      revokedReason: "Kontowechsel",
    });
    expect(mandates[1]).toMatchObject({ status: "ACTIVE", ibanMasked: "DE02 •••• 2051" });
    expect(mandates[1]!.signedOn.toISOString().slice(0, 10)).toBe("2026-11-20");
    expect(mandates[1]!.reference).toMatch(/^M-\d{4}-\d{4}$/);
    const done = await prisma.memberChangeRequest.findUniqueOrThrow({ where: { id: raw.id } });
    expect(done).toMatchObject({
      status: "APPROVED",
      ibanEncrypted: null,
      mandateId: mandates[1]!.id,
    });
  });
});

describe("Änderungsanträge: offener Kontowechsel endet von selbst", () => {
  it("nach 90 Tagen ohne Entscheidung: abgelehnt, IBAN gelöscht, Mitglied benachrichtigt", async () => {
    const { ctx, member, club } = await setup();
    await enableSepa(ctx.board);
    await requestBankChange(ctx.member, {
      accountHolder: "Mia Mitglied",
      iban: NEW_IBAN,
      consent: true,
    });
    const raw = await prisma.memberChangeRequest.findFirstOrThrow({
      where: { clubId: club.id, kind: "BANK" },
    });
    expect(await expireStaleBankChangeRequests(new Date(Date.now() + 89 * 86_400_000))).toBe(0);
    expect(
      await expireStaleBankChangeRequests(new Date(Date.now() + 91 * 86_400_000)),
    ).toBeGreaterThanOrEqual(1);
    const done = await prisma.memberChangeRequest.findUniqueOrThrow({ where: { id: raw.id } });
    expect(done).toMatchObject({ status: "REJECTED", ibanEncrypted: null });
    expect(done.rejectionReason).toContain("von selbst beendet");
    expect(
      await prisma.notification.count({
        where: { userId: member.user.id, title: "Dein Kontowechsel ist beendet" },
      }),
    ).toBe(1);
    // Danach kann das Mitglied neu beantragen.
    expect((await getMyMemberData(ctx.member))!.pendingBank).toBeNull();
  });
});

describe("Änderungsanträge: Zwei Vereine und Datenschutz", () => {
  it("fremde Anträge sind nicht zu finden", async () => {
    const a = await setup("Verein A");
    const b = await setup("Verein B");
    await requestContactChange(b.ctx.member, { street: "B-Weg 1", custom: {} });
    const foreign = await prisma.memberChangeRequest.findFirstOrThrow({
      where: { clubId: b.club.id },
    });
    expect(await listPendingChangeRequests(a.ctx.admin)).toEqual([]);
    expect(await failure(approveChangeRequest(a.ctx.admin, foreign.id))).toBe("NOT_FOUND");
    expect(await failure(rejectChangeRequest(a.ctx.admin, { id: foreign.id, reason: "x" }))).toBe(
      "NOT_FOUND",
    );
    expect(await failure(withdrawChangeRequest(a.ctx.member, foreign.id))).toBe("NOT_FOUND");
  });

  it("Auskunft enthält Anträge, Anonymisierung löscht sie, Aufbewahrung räumt erledigte ab", async () => {
    const { ctx, member, club } = await setup();
    await requestContactChange(ctx.member, { street: "Neue Straße 2", custom: {} });
    const exported = JSON.stringify(await buildUserDataExport(member.user.id));
    expect(exported).toContain("aenderungsantraege");
    expect(exported).toContain("Neue Straße 2");

    const [pending] = await listPendingChangeRequests(ctx.admin);
    await rejectChangeRequest(ctx.admin, { id: pending!.id, reason: "Bitte mit Hausnummer." });
    const later = new Date(Date.now() + 366 * 24 * 60 * 60 * 1000);
    expect(await purgeOldChangeRequests(new Date())).toBe(0);
    expect(await purgeOldChangeRequests(later)).toBeGreaterThanOrEqual(1);

    await requestContactChange(ctx.member, { street: "Dritte Straße 3", custom: {} });
    await prisma.$transaction((tx) =>
      anonymizeMemberData(tx, club.id, member.member.id, new Date()),
    );
    expect(await prisma.memberChangeRequest.count({ where: { memberId: member.member.id } })).toBe(
      0,
    );
  });
});
