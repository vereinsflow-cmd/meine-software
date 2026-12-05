import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Route Handler laufen hier ohne Next.js: Cookies und Kopfzeilen der Anfrage kommen aus dem Testhelfer.
vi.mock("next/headers", async () => (await import("../helpers/next-request")).nextHeadersMock());

import { NextRequest } from "next/server";
import { GET as downloadInvoice } from "@/app/api/finanzen/rechnungen/[id]/datei/route";
import { addBerlinDays, toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { ignoreBankTransaction } from "@/modules/bank/service";
import { uploadDocument } from "@/modules/documents/service";
import { restrictDonor } from "@/modules/donations/service";
import { recordPayment } from "@/modules/fees/payments";
import { setBudget } from "@/modules/finance/budgets";
import { countCash } from "@/modules/finance/cash-count";
import { closePeriod, listPeriodCloses } from "@/modules/finance/closing";
import { fitDatevAccount } from "@/modules/finance/datev-accounts";
import {
  exportDatev,
  getDatevSettings,
  getDatevStatus,
  updateDatevSettings,
} from "@/modules/finance/datev";
import { exportJournalCsv } from "@/modules/finance/export";
import {
  createEntry,
  createTransfer,
  listAccounts,
  listCategories,
  listEntries,
  reverseEntry,
  setupLedger,
} from "@/modules/finance/ledger";
import { getCashReport } from "@/modules/finance/report";
import { holdRetention } from "@/modules/finance/retention";
import { listInvoices, openInvoiceFile, setInvoiceStatus } from "@/modules/finance/service";
import { createAccount, updateCategory } from "@/modules/finance/settings";
import { getMember } from "@/modules/members/service";
import { createMandate } from "@/modules/sepa/service";
import { toActionError } from "@/server/action";
import { prisma } from "@/server/db/client";
import { getSystemRole } from "@/server/permissions/defaults";
import { addUserToClub, contextFor, createClub, createMember } from "../helpers/factories";
import { loginAs, request } from "../helpers/next-request";

/**
 * Standardrolle „Kassenprüfer“ (AUDITOR, ADR-0024) gegen die echte Datenbank: Er liest und exportiert die Finanzen, öffnet
 * jede Rechnungsdatei – und ändert nichts. Dazu die Migration für bestehende Vereine (deckungsgleich mit `defaults.ts`).
 * Dass JEDE Server Action und jede schreibende Route ihn ablehnt, prüft `auditor-actions.test.ts`.
 */

const MIGRATION = "20261205110000_auditor_role";
const day = (offset = 0) => toDateInputValue(addBerlinDays(new Date(), offset));
const thisYear = () => todayCalendarDate().getUTCFullYear();
const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return toActionError(error);
  }
  throw new Error("Es wurde ein Fehler erwartet.");
}

beforeEach(() => {
  request.token = null;
});

/** Verein mit Kassenbuch (Bank und Kasse), zwei Buchungen, einer Rechnung der Stufe „Vorstand“ und fertigem DATEV-Export. */
async function setup(name = "Prüfverein") {
  const club = await createClub(name);
  const board = await addUserToClub(club, "BOARD");
  const member = await addUserToClub(club, "MEMBER");
  const auditor = await addUserToClub(club, "AUDITOR");
  const ctx = {
    board: await contextFor(board.user.id, club.id),
    member: await contextFor(member.user.id, club.id),
    auditor: await contextFor(auditor.user.id, club.id),
  };
  await setupLedger(ctx.board, {
    ledgerStartDate: `${thisYear()}-01-01`,
    bankName: "Girokonto",
    bankOpening: "1.000,00",
    withCash: true,
    cashName: "Barkasse",
    cashOpening: "50,00",
  });
  const accounts = await listAccounts(ctx.board);
  const categories = await listCategories(ctx.board);
  const bank = accounts.find((a) => a.kind === "BANK")!;
  const cash = accounts.find((a) => a.kind === "CASH")!;
  const cat = (n: string) => categories.find((c) => c.name === n)!.id;
  const income = await createEntry(ctx.board, {
    kind: "INCOME",
    accountId: bank.id,
    bookingDate: day(),
    description: "Zuschuss Stadt",
    lines: [{ categoryId: cat("Zuschüsse"), amount: "500,00" }],
  });
  await createEntry(ctx.board, {
    kind: "EXPENSE",
    accountId: cash.id,
    bookingDate: day(),
    description: "Druckerpapier",
    lines: [{ categoryId: cat("Büro und Porto"), amount: "23,80" }],
  });
  const uploaded = await uploadDocument(ctx.board, {
    fileName: "rechnung-hallenmiete.pdf",
    bytes: PDF,
    access: "BOARD",
    invoice: { status: "OPEN", amountCents: 24_990 },
  });
  const invoiceDoc = await prisma.document.findUniqueOrThrow({ where: { id: uploaded.id } });
  const invoice = await prisma.invoice.findFirstOrThrow({ where: { documentId: invoiceDoc.id } });

  // DATEV vollständig einrichten (SKR 42, fünf Stellen): Vorschlag, sonst eine fortlaufende Nummer.
  const settings = (await getDatevSettings(ctx.board))!;
  let next = 69_000;
  const number = (row: { suggestion: string | null }) =>
    fitDatevAccount(row.suggestion, 5) ?? String((next += 1));
  await updateDatevSettings(ctx.board, {
    consultantNumber: "29098",
    clientNumber: "55003",
    chart: "42",
    accountLength: "5",
    includeOpening: false,
    accounts: settings.accounts.map((row) => ({ id: row.id, number: number(row) })),
    categories: settings.categories.map((row) => ({ id: row.id, number: number(row) })),
  });
  return { club, board, member, auditor, ctx, bank, cash, cat, income, invoice, invoiceDoc };
}

describe("Kassenprüfer: ändert an den Finanzen nichts", () => {
  it("jede schreibende Finanzfunktion wirft „Berechtigung“ – Kassenbuch, Abschluss, Einstellungen, Beiträge, Lastschrift, Bank, Spenden", async () => {
    const { club, ctx, bank, cash, cat, income, invoice } = await setup();
    const a = ctx.auditor;
    const before = {
      entries: await prisma.ledgerEntry.count({ where: { clubId: club.id } }),
      accounts: await prisma.financeAccount.count({ where: { clubId: club.id } }),
      audit: await prisma.auditLog.count({ where: { clubId: club.id } }),
    };
    const attempts: Record<string, Promise<unknown>> = {
      createEntry: createEntry(a, {
        kind: "INCOME",
        accountId: bank.id,
        bookingDate: day(),
        description: "Prüfer bucht",
        lines: [{ categoryId: cat("Zuschüsse"), amount: "1,00" }],
      }),
      reverseEntry: reverseEntry(a, { id: income.id, reason: "Prüfer storniert" }),
      createTransfer: createTransfer(a, {
        fromAccountId: cash.id,
        toAccountId: bank.id,
        bookingDate: day(),
        amount: "5,00",
      }),
      closePeriod: closePeriod(a, { month: `${thisYear()}-01` }),
      countCash: countCash(a, { accountId: cash.id, counted: "26,20" }),
      createAccount: createAccount(a, { name: "Prüferkonto", kind: "BANK" }),
      updateCategory: updateCategory(a, {
        id: cat("Zuschüsse"),
        name: "Umbenannt",
        sphere: "NON_PROFIT",
      }),
      setBudget: setBudget(a, { year: String(thisYear()), target: "x", amount: "100,00" }),
      setInvoiceStatus: setInvoiceStatus(a, invoice.id, "PAID"),
      updateDatevSettings: updateDatevSettings(a, {
        consultantNumber: "1001",
        clientNumber: "1",
        chart: "42",
        accountLength: "5",
        includeOpening: true,
        accounts: [],
        categories: [],
      }),
      holdRetention: holdRetention(a, { reason: "Prüfer hält an" }),
      // Je eine Funktion aus Beiträgen, Lastschrift, Bank und Spenden.
      recordPayment: recordPayment(a, {}),
      createMandate: createMandate(a, {
        memberId: "x",
        iban: "DE02120300000000202051",
        accountHolder: "X",
        signedOn: day(),
      }),
      ignoreBankTransaction: ignoreBankTransaction(a, { id: "x" }),
      restrictDonor: restrictDonor(a, { id: "x", reason: "x" }),
    };
    for (const [name, attempt] of Object.entries(attempts)) {
      const error = await failure(attempt);
      expect(error.code, name).toBe("FORBIDDEN");
      expect(error.message, name).toMatch(/Berechtigung/);
    }
    expect({
      entries: await prisma.ledgerEntry.count({ where: { clubId: club.id } }),
      accounts: await prisma.financeAccount.count({ where: { clubId: club.id } }),
      audit: await prisma.auditLog.count({ where: { clubId: club.id } }),
    }).toEqual(before);
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe(
      "OPEN",
    );
  });

  it("lesen geht: Kassenbuch, Kassenbericht, Abschlüsse, Rechnungen und DATEV-Status", async () => {
    const { ctx, invoiceDoc } = await setup("Leseverein");
    const a = ctx.auditor;
    expect((await listEntries(a)).total).toBeGreaterThanOrEqual(2);
    expect(await getCashReport(a, thisYear())).not.toBeNull();
    expect(await listPeriodCloses(a)).toEqual([]);
    const invoices = await listInvoices(a);
    expect(invoices.canManage).toBe(false);
    // Die Rechnung hat die Stufe „Vorstand“ – in dieser Liste öffnet er sie trotzdem.
    expect(invoices.items.map((i) => [i.name, i.canOpen])).toEqual([[invoiceDoc.name, true]]);
    expect(await getDatevStatus(a, thisYear())).toMatchObject({ rowCount: 2, problems: [] });
    // Berater- und Mandantennummer sieht er nicht.
    expect(await getDatevSettings(a)).toMatchObject({
      consultantNumber: null,
      clientNumber: null,
      chart: "42",
    });
  });

  it("exportiert Buchungsjournal und DATEV-Datei – jeder Abruf steht im Protokoll, unter seinem Namen", async () => {
    const { club, auditor, ctx } = await setup("Exportverein");
    const csv = await exportJournalCsv(ctx.auditor, thisYear());
    expect(csv.filename).toBe(`Buchungsjournal-${thisYear()}.csv`);
    expect(csv.csv).toContain("Zuschuss Stadt");
    const datev = await exportDatev(ctx.auditor, thisYear());
    expect(datev.filename).toBe(`EXTF_Buchungsstapel_${thisYear()}.csv`);
    expect(datev.count).toBe(2);
    expect(Buffer.from(datev.bytes.slice(0, 11)).toString("latin1")).toBe('"EXTF";700;');
    const logged = await prisma.auditLog.findMany({
      where: { clubId: club.id, action: "finance.exported", actorUserId: auditor.user.id },
      orderBy: { createdAt: "asc" },
    });
    expect(logged.map((row) => row.summary)).toEqual([
      expect.stringMatching(/^Buchungsjournal \d{4} exportiert/),
      `DATEV-Buchungsstapel ${thisYear()} exportiert (2 Buchungssätze)`,
    ]);
  });

  it("sieht fremde Mitglieder weiterhin nicht (nur das eigene Profil)", async () => {
    const { club, auditor, ctx } = await setup("Mitgliederverein");
    const other = await createMember(club.id, { firstName: "Frieda", lastName: "Fremd" });
    expect((await failure(getMember(ctx.auditor, other.id))).code).toBe("NOT_FOUND");
    expect((await getMember(ctx.auditor, auditor.member.id)).id).toBe(auditor.member.id);
  });
});

describe("Kassenprüfer: Datei einer Rechnung", () => {
  async function get(id: string) {
    const response = await downloadInvoice(
      new NextRequest(`http://localhost:3000/api/finanzen/rechnungen/${id}/datei`),
      { params: Promise.resolve({ id }) },
    );
    const body = response.headers.get("content-type")?.startsWith("application/json")
      ? ((await response.json()) as { ok: boolean; error?: { code: string } })
      : null;
    return { response, status: response.status, code: body?.error?.code };
  }

  it("öffnet auch eine Rechnung der Stufe „Vorstand“ – der Dienst und die Route mit Schutz-Kopfzeilen", async () => {
    const { club, auditor, ctx, invoice, invoiceDoc } = await setup("Rechnungsverein");
    expect(invoiceDoc.access).toBe("BOARD");
    const opened = await openInvoiceFile(ctx.auditor, invoice.id);
    expect(opened.document).toMatchObject({ name: invoiceDoc.name, mimeType: "application/pdf" });
    expect(opened.size).toBe(PDF.length);
    await opened.stream.cancel();

    await loginAs(auditor.user.id, club.id);
    const { response, status } = await get(invoice.id);
    expect(status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "application/pdf",
      "content-length": String(PDF.length),
      "content-disposition": expect.stringMatching(/^attachment; filename="/),
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox; default-src 'none'",
      "cache-control": "private, no-store",
      "referrer-policy": "no-referrer",
    });
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PDF);
  });

  it("401 ohne Anmeldung, 403 ohne Finanzrecht, 404 für einen fremden Verein und für eine gelöschte Rechnung", async () => {
    const { club, board, member, auditor, ctx, invoice, invoiceDoc } =
      await setup("Zugriffsverein");
    expect(await get(invoice.id)).toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    await loginAs(member.user.id, club.id);
    expect(await get(invoice.id)).toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect((await failure(openInvoiceFile(ctx.member, invoice.id))).code).toBe("FORBIDDEN");

    // Fremder Verein: Auch der Vorstand und der Kassenprüfer dort bekommen die Rechnung nicht.
    const other = await setup("Fremdverein");
    await loginAs(other.auditor.user.id, other.club.id);
    expect(await get(invoice.id)).toMatchObject({ status: 404, code: "NOT_FOUND" });
    await loginAs(other.board.user.id, other.club.id);
    expect(await get(invoice.id)).toMatchObject({ status: 404, code: "NOT_FOUND" });

    await loginAs(auditor.user.id, club.id);
    expect(await get("gibt-es-nicht")).toMatchObject({ status: 404, code: "NOT_FOUND" });
    await prisma.document.update({
      where: { id: invoiceDoc.id },
      data: { deletedAt: new Date() },
    });
    expect(await get(invoice.id)).toMatchObject({ status: 404, code: "NOT_FOUND" });
    expect(board.user.id).not.toBe(auditor.user.id);
  });
});

describe("Kassenprüfer: Migration für bestehende Vereine", () => {
  /** Spielt die Migration als Ganzes in die Datenbank dieser Testdatei ein – wie `prisma migrate deploy`. */
  async function applyMigration() {
    const sql = readFileSync(
      path.resolve(__dirname, "../../prisma/migrations", MIGRATION, "migration.sql"),
      "utf8",
    );
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    try {
      await db.query(sql);
    } finally {
      await db.end();
    }
  }
  const grantsOf = async (clubId: string) =>
    Object.fromEntries(
      (
        await prisma.rolePermission.findMany({
          where: { clubId, role: { key: "AUDITOR" } },
        })
      ).map((row) => [row.permissionKey, row.scope]),
    );
  const snapshot = async () => ({
    roles: await prisma.role.findMany({ orderBy: { id: "asc" } }),
    grants: await prisma.rolePermission.findMany({
      orderBy: [{ roleId: "asc" }, { permissionKey: "asc" }],
    }),
    permissions: await prisma.permission.findMany({ orderBy: { key: "asc" } }),
    memberships: await prisma.clubMembership.count(),
  });

  it("legt die Rolle mit genau den Rechten aus defaults.ts an, weist sie niemandem zu – und ein zweiter Lauf ändert nichts", async () => {
    // „Bestehender Verein“: wie vor der Migration, ohne die Rolle.
    const club = await createClub("Altverein");
    const admin = await addUserToClub(club, "CLUB_ADMIN");
    await prisma.role.delete({ where: { id: club.roleIds.AUDITOR! } });
    expect(await grantsOf(club.id)).toEqual({});
    // Der Katalog wird sonst nur beim Anlegen eines Vereins abgeglichen – die Migration muss fehlende Zeilen selbst anlegen.
    await prisma.rolePermission.deleteMany({ where: { permissionKey: "finance:export" } });
    await prisma.permission.delete({ where: { key: "finance:export" } });

    await applyMigration();

    const role = await prisma.role.findFirstOrThrow({
      where: { clubId: club.id, key: "AUDITOR" },
    });
    const definition = getSystemRole("AUDITOR")!;
    expect(role).toMatchObject({
      name: definition.name,
      description: definition.description,
      isSystem: true,
    });
    expect(await grantsOf(club.id)).toEqual(definition.permissions);
    expect(await prisma.clubMembership.count({ where: { roleId: role.id } })).toBe(0);
    expect(await prisma.permission.findUnique({ where: { key: "finance:export" } })).toMatchObject({
      module: "Finanzen",
      description: "Finanzdaten exportieren (Berichte, Steuerberater, Kassenprüfung)",
    });
    // Am Ende der Rollenliste, wie bei einem neuen Verein.
    const { listRoles } = await import("@/modules/users/service");
    const roles = await listRoles(await contextFor(admin.user.id, club.id));
    expect(roles.map((r) => r.key).at(-1)).toBe("AUDITOR");

    const after = await snapshot();
    await applyMigration();
    expect(await snapshot()).toEqual(after);
  });

  it("lässt eine vorhandene Rolle Kassenprüfer und eigene Rollen unangetastet", async () => {
    const club = await createClub("Angepasster Verein");
    // Der Verein hat seiner Rolle inzwischen ein Recht genommen und führt eine eigene Rolle gleichen Namens.
    await prisma.rolePermission.delete({
      where: {
        roleId_permissionKey: { roleId: club.roleIds.AUDITOR!, permissionKey: "finance:export" },
      },
    });
    const custom = await prisma.role.create({
      data: { clubId: club.id, key: "custom:Kassenprüfer", name: "Kassenprüfer", isSystem: false },
    });
    await prisma.rolePermission.create({
      data: { clubId: club.id, roleId: custom.id, permissionKey: "club:read", scope: "CLUB" },
    });
    const before = await snapshot();
    await applyMigration();
    expect(await snapshot()).toEqual(before);
    expect(await grantsOf(club.id)).not.toHaveProperty("finance:export");
  });

  it("die Katalogzeilen der Migration stimmen wörtlich mit catalog.ts überein", async () => {
    const { PERMISSIONS } = await import("@/server/permissions/catalog");
    const sql = readFileSync(
      path.resolve(__dirname, "../../prisma/migrations", MIGRATION, "migration.sql"),
      "utf8",
    );
    const rows = [...sql.matchAll(/^\s*\('([a-z_:]+)', '([^']+)', '([^']+)'\)[,]?$/gm)].map(
      ([, key, module, description]) => [key, module, description],
    );
    const expected = Object.keys(getSystemRole("AUDITOR")!.permissions).map((key) => [
      key,
      PERMISSIONS[key as keyof typeof PERMISSIONS].module,
      PERMISSIONS[key as keyof typeof PERMISSIONS].label,
    ]);
    expect(rows).toEqual(expected);
  });
});
