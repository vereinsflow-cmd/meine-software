import { beforeEach, describe, expect, it, vi } from "vitest";

// Der Route Handler läuft hier ohne Next.js: Cookies und Kopfzeilen der Anfrage kommen aus dem Testhelfer.
vi.mock("next/headers", async () => (await import("../helpers/next-request")).nextHeadersMock());

import { NextRequest } from "next/server";
import { GET as downloadDatev } from "@/app/api/finanzen/export/datev/route";
import { addBerlinDays, toDateInputValue, todayCalendarDate } from "@/lib/dates";
import { fitDatevAccount } from "@/modules/finance/datev-accounts";
import {
  exportDatev,
  getDatevSettings,
  getDatevStatus,
  isDatevYear,
  updateDatevSettings,
  type DatevSettingsDto,
} from "@/modules/finance/datev";
import { exportJournalCsv } from "@/modules/finance/export";
import {
  createEntry,
  createTransfer,
  listAccounts,
  listCategories,
  reverseEntry,
  setupLedger,
} from "@/modules/finance/ledger";
import type { DatevSettingsInput } from "@/modules/finance/ledger-schemas";
import { archiveCategory, createCategory } from "@/modules/finance/settings";
import { toActionError } from "@/server/action";
import { prisma } from "@/server/db/client";
import type { TenantContext } from "@/server/tenancy/context-core";
import { addUserToClub, contextFor, createClub } from "../helpers/factories";
import { loginAs, request } from "../helpers/next-request";

/**
 * DATEV-Export (ADR-0025) gegen die echte Datenbank: Rechte, Einstellungen mit ihren Prüfungen, die Liste dessen, was
 * fehlt, die Datei selbst (Kopf, Zeilenzahl, Anfangsbestände), Protokoll, Mandantentrennung, Abrufgrenze und die Route.
 */

const day = (offset = 0) => toDateInputValue(addBerlinDays(new Date(), offset));
const thisYear = () => todayCalendarDate().getUTCFullYear();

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

/**
 * Verein mit Kassenbuch und den Buchungen des Jahres: Zuschuss (Bank), Einkauf auf zwei Kategorien (Bank), Getränke (Kasse),
 * eine Ausgabe samt Storno und eine Umbuchung Kasse → Bank. Ohne Anfangsbestände sind das sieben Buchungssätze.
 */
async function setup(name = "Datevverein", { entries = true } = {}) {
  const club = await createClub(name);
  const board = await addUserToClub(club, "BOARD");
  const member = await addUserToClub(club, "MEMBER");
  // Nur lesen und exportieren: die Rolle „Helfer“ dieses Vereins bekommt die beiden Rechte dazu (wie eine eigene Rolle).
  const reader = await addUserToClub(club, "HELPER");
  await prisma.rolePermission.createMany({
    data: (["finance:read", "finance:export"] as const).map((permissionKey) => ({
      clubId: club.id,
      roleId: club.roleIds.HELPER!,
      permissionKey,
      scope: "CLUB" as const,
    })),
  });
  const ctx = {
    board: await contextFor(board.user.id, club.id),
    member: await contextFor(member.user.id, club.id),
    reader: await contextFor(reader.user.id, club.id),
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
  if (entries) {
    await createEntry(ctx.board, {
      kind: "INCOME",
      accountId: bank.id,
      bookingDate: day(),
      description: "Zuschuss Stadt",
      lines: [{ categoryId: cat("Zuschüsse"), amount: "500,00" }],
    });
    await createEntry(ctx.board, {
      kind: "EXPENSE",
      accountId: bank.id,
      bookingDate: day(),
      description: "Einkauf Sportplatz",
      counterparty: "Baumarkt",
      lines: [
        { categoryId: cat("Sportmaterial"), amount: "100,00" },
        { categoryId: cat("Büro und Porto"), amount: "20,50" },
      ],
    });
    await createEntry(ctx.board, {
      kind: "INCOME",
      accountId: cash.id,
      bookingDate: day(),
      description: "Getränke Sommerfest",
      lines: [{ categoryId: cat("Verkauf Speisen und Getränke"), amount: "300,00" }],
    });
    const wrong = await createEntry(ctx.board, {
      kind: "EXPENSE",
      accountId: bank.id,
      bookingDate: day(),
      description: "Doppelt gebucht",
      lines: [{ categoryId: cat("Büro und Porto"), amount: "40,00" }],
    });
    await reverseEntry(ctx.board, { id: wrong.id, reason: "doppelt" });
    await createTransfer(ctx.board, {
      fromAccountId: cash.id,
      toAccountId: bank.id,
      bookingDate: day(),
      amount: "30,00",
    });
  }
  return { club, board, member, reader, ctx, bank, cash, cat };
}

/**
 * Vollständige Eingabe wie aus dem Formular: SKR 42, fünf Stellen, überall der Vorschlag – wo es keinen gibt
 * (Kassendifferenz, eigene Kategorien, Saldenvortrag), eine fortlaufende Nummer ab 69001.
 */
async function fullInput(
  ctx: TenantContext,
  patch: Partial<DatevSettingsInput> = {},
): Promise<DatevSettingsInput> {
  const settings = (await getDatevSettings(ctx))!;
  let next = 69_000;
  const number = (
    row: DatevSettingsDto["accounts"][number] | DatevSettingsDto["categories"][number],
  ) => fitDatevAccount(row.suggestion, 5) ?? String((next += 1));
  return {
    consultantNumber: "29098",
    clientNumber: "55003",
    chart: "42",
    accountLength: "5",
    includeOpening: false,
    accounts: settings.accounts.map((row) => ({ id: row.id, number: number(row) })),
    categories: settings.categories.map((row) => ({ id: row.id, number: number(row) })),
    ...patch,
  };
}

/** Die Datei als Text (ein Byte je Zeichen) und in Zeilen, ohne die leere hinter dem letzten CR/LF. */
function read(bytes: Uint8Array) {
  const text = Buffer.from(bytes).toString("latin1");
  const lines = text.split("\r\n");
  expect(lines.pop()).toBe("");
  return { text, lines, header: lines[0]!.split(";"), rows: lines.slice(2) };
}

describe("DATEV: Rechte", () => {
  it("ohne Finanzrecht geht nichts – weder lesen noch speichern noch exportieren", async () => {
    const { ctx } = await setup("Rechteverein", { entries: false });
    const input = await fullInput(ctx.board);
    for (const attempt of [
      () => getDatevSettings(ctx.member),
      () => getDatevStatus(ctx.member, thisYear()),
      () => exportDatev(ctx.member, thisYear()),
      () => updateDatevSettings(ctx.member, input),
    ])
      expect(await failure(attempt())).toMatchObject({
        code: "FORBIDDEN",
        message: expect.stringMatching(/Berechtigung/),
      });
  });

  it("wer nur lesen und exportieren darf, sieht keine Berater- und Mandantennummer und speichert nichts", async () => {
    const { ctx } = await setup("Leserverein");
    await updateDatevSettings(ctx.board, await fullInput(ctx.board));
    const forBoard = (await getDatevSettings(ctx.board))!;
    expect([forBoard.consultantNumber, forBoard.clientNumber]).toEqual([29098, 55003]);
    const forReader = (await getDatevSettings(ctx.reader))!;
    expect(forReader).toMatchObject({
      consultantNumber: null,
      clientNumber: null,
      chart: "42",
      accountLength: 5,
      includeOpening: false,
    });
    expect(forReader.accounts.map((a) => [a.label, a.number])).toEqual([
      ["Girokonto", "18000"],
      ["Barkasse", "16000"],
    ]);
    // „Umbuchung“ steht nie in der Liste, der Anfangsbestand nur mit eingeschaltetem Schalter.
    const labels = forReader.categories.map((c) => c.label);
    expect(labels).toContain("Kassendifferenz");
    expect(labels).not.toContain("Umbuchung");
    expect(labels).not.toContain("Anfangsbestand");
    expect(labels).not.toContain("Saldenvortrag (Anfangsbestand)");
    expect(
      await failure(updateDatevSettings(ctx.reader, await fullInput(ctx.board))),
    ).toMatchObject({
      code: "FORBIDDEN",
    });
    // Exportieren darf der Leser.
    expect((await exportDatev(ctx.reader, thisYear())).count).toBe(7);
  });
});

describe("DATEV: noch nicht eingerichtet", () => {
  it("keine Datei, sondern die Liste dessen, was fehlt – und kein Protokolleintrag", async () => {
    const { club, ctx } = await setup("Unfertiger Verein");
    const status = await getDatevStatus(ctx.board, thisYear());
    expect(status.rowCount).toBe(7);
    expect(status.hints).toEqual([]);
    expect(status.problems.map((p) => p.text)).toEqual([
      "Die Beraternummer fehlt.",
      "Die Mandantennummer fehlt.",
      "Der Kontenrahmen ist nicht gewählt.",
      "Die Sachkontenlänge fehlt.",
      "Konto „Girokonto“ hat keine DATEV-Kontonummer.",
      "Konto „Barkasse“ hat keine DATEV-Kontonummer.",
      "Kategorie „Zuschüsse“ hat keine DATEV-Kontonummer.",
      "Kategorie „Sportmaterial“ hat keine DATEV-Kontonummer.",
      "Kategorie „Büro und Porto“ hat keine DATEV-Kontonummer.",
      "Kategorie „Verkauf Speisen und Getränke“ hat keine DATEV-Kontonummer.",
    ]);
    expect(new Set(status.problems.map((p) => p.href))).toEqual(
      new Set(["/finanzen/einstellungen#datev"]),
    );
    const error = await failure(exportDatev(ctx.board, thisYear()));
    expect(error.code).toBe("CONFLICT");
    expect(error.message).toBe(
      "Der DATEV-Export ist noch nicht vollständig eingerichtet: Die Beraternummer fehlt; Die Mandantennummer fehlt; Der Kontenrahmen ist nicht gewählt (und 7 weitere).",
    );
    expect(
      await prisma.auditLog.count({ where: { clubId: club.id, action: "finance.exported" } }),
    ).toBe(0);
  });

  it("ohne Kassenbuch: Konflikt beim Export, keine Einstellungen", async () => {
    const club = await createClub("Leerer Datevverein");
    const board = await addUserToClub(club, "BOARD");
    const ctx = await contextFor(board.user.id, club.id);
    expect(await getDatevSettings(ctx)).toBeNull();
    expect(await failure(exportDatev(ctx, thisYear()))).toMatchObject({
      code: "CONFLICT",
      message: "Das Kassenbuch ist noch nicht eingerichtet.",
    });
  });

  it("eine archivierte Kategorie mit Buchung im Jahr steht in den Einstellungen und als fehlend im Status", async () => {
    const { ctx, bank } = await setup("Archivverein", { entries: false });
    const { id } = await createCategory(ctx.board, {
      name: "Trikots",
      direction: "EXPENSE",
      sphere: "NON_PROFIT",
    });
    await createEntry(ctx.board, {
      kind: "EXPENSE",
      accountId: bank.id,
      bookingDate: day(),
      description: "Trikotsatz",
      lines: [{ categoryId: id, amount: "80,00" }],
    });
    await archiveCategory(ctx.board, { id, archived: true });
    const settings = (await getDatevSettings(ctx.board))!;
    expect(settings.categories.find((c) => c.id === id)).toMatchObject({
      label: "Trikots (archiviert)",
      number: "",
      suggestion: null,
    });
    // Alles andere ist eingerichtet – nur die archivierte Kategorie fehlt noch.
    const input = await fullInput(ctx.board);
    await updateDatevSettings(ctx.board, {
      ...input,
      categories: input.categories.map((row) => (row.id === id ? { ...row, number: "" } : row)),
    });
    const status = await getDatevStatus(ctx.board, thisYear());
    expect(status.problems.map((p) => p.text)).toEqual([
      "Kategorie „Trikots“ hat keine DATEV-Kontonummer.",
    ]);
    expect((await failure(exportDatev(ctx.board, thisYear()))).message).toBe(
      "Der DATEV-Export ist noch nicht vollständig eingerichtet: Kategorie „Trikots“ hat keine DATEV-Kontonummer.",
    );
  });
});

describe("DATEV: Einstellungen speichern", () => {
  it("jede Nummer braucht die Sachkontenlänge; Bereiche von Berater- und Mandantennummer", async () => {
    const { ctx } = await setup("Längenverein", { entries: false });
    const input = await fullInput(ctx.board);
    const short = await failure(
      updateDatevSettings(ctx.board, {
        ...input,
        accounts: [{ id: input.accounts[0]!.id, number: "1800" }, input.accounts[1]!],
      }),
    );
    expect(short.code).toBe("VALIDATION");
    expect(short.fieldErrors).toEqual({
      "accounts.0.number": ["Die Kontonummer braucht genau 5 Stellen (Sachkontenlänge)."],
    });
    const six = await failure(updateDatevSettings(ctx.board, { ...input, accountLength: "6" }));
    expect(Object.keys(six.fieldErrors ?? {})).toHaveLength(
      input.accounts.length + input.categories.length,
    );
    for (const [patch, field] of [
      [{ consultantNumber: "1000" }, "consultantNumber"],
      [{ consultantNumber: "12345678" }, "consultantNumber"],
      [{ clientNumber: "0" }, "clientNumber"],
      [{ clientNumber: "123456" }, "clientNumber"],
      [{ accounts: [{ id: input.accounts[0]!.id, number: "00000" }] }, "accounts.0.number"],
      [{ accounts: [{ id: input.accounts[0]!.id, number: "18x00" }] }, "accounts.0.number"],
    ] as const) {
      const error = await failure(updateDatevSettings(ctx.board, { ...input, ...patch }));
      expect(Object.keys(error.fieldErrors ?? {}), JSON.stringify(patch)).toEqual([field]);
    }
    // Nichts davon wurde gespeichert.
    expect((await getDatevSettings(ctx.board))!.chart).toBeNull();
    // Führende Null ist erlaubt (SKR 49: „0920“), leere Berater- und Mandantennummer auch.
    await updateDatevSettings(ctx.board, {
      ...input,
      consultantNumber: "",
      clientNumber: "",
      chart: "49",
      accountLength: "4",
      accounts: [
        { id: input.accounts[0]!.id, number: "0920" },
        { id: input.accounts[1]!.id, number: "0910" },
      ],
      categories: [],
    });
    const saved = (await getDatevSettings(ctx.board))!;
    expect(saved).toMatchObject({ consultantNumber: null, chart: "49", accountLength: 4 });
    expect(saved.accounts.map((a) => a.number)).toEqual(["0920", "0910"]);
  });

  it("zwei Geldkonten teilen sich keine Nummer – auch nicht mit einem Konto, das nicht mitgeschickt wurde", async () => {
    const { ctx, bank, cash } = await setup("Doppelverein", { entries: false });
    const input = await fullInput(ctx.board);
    const both = await failure(
      updateDatevSettings(ctx.board, {
        ...input,
        accounts: [
          { id: bank.id, number: "18000" },
          { id: cash.id, number: "18000" },
        ],
      }),
    );
    expect(both.fieldErrors).toEqual({
      "accounts.1.number": ["Diese Nummer hat schon ein anderes Konto."],
    });
    await updateDatevSettings(ctx.board, input);
    // Teil-Eingabe: nur die Kasse, mit der Nummer der Bank – die Prüfung am Stand der Datenbank fängt das.
    const partial = await failure(
      updateDatevSettings(ctx.board, {
        ...input,
        accounts: [{ id: cash.id, number: "18000" }],
        categories: [],
      }),
    );
    expect(partial.code).toBe("VALIDATION");
    expect(partial.fieldErrors).toEqual({
      "accounts.0.number": ["Die Nummer 18000 haben zwei Konten: „Girokonto“ und „Barkasse“."],
    });
    const saved = (await getDatevSettings(ctx.board))!;
    expect(saved.accounts.map((a) => a.number)).toEqual(["18000", "16000"]);
  });

  it("keine Kategorie trägt die Nummer eines Geldkontos", async () => {
    const { ctx, cat } = await setup("Gleichverein", { entries: false });
    const input = await fullInput(ctx.board);
    const index = input.categories.findIndex((row) => row.id === cat("Spenden"));
    const same = await failure(
      updateDatevSettings(ctx.board, {
        ...input,
        categories: input.categories.map((row, i) =>
          i === index ? { ...row, number: "18000" } : row,
        ),
      }),
    );
    expect(same.fieldErrors).toEqual({
      [`categories.${index}.number`]: [
        "Diese Nummer gehört zu einem Geldkonto – eine Kategorie braucht eine andere.",
      ],
    });
    await updateDatevSettings(ctx.board, input);
    // Nur die Kategorie mitgeschickt: Die Nummer der Bank steht in der Datenbank.
    const partial = await failure(
      updateDatevSettings(ctx.board, {
        ...input,
        accounts: [],
        categories: [{ id: cat("Spenden"), number: "18000" }],
      }),
    );
    expect(partial.fieldErrors).toEqual({
      "categories.0.number": [
        "Die Nummer 18000 gehört zum Konto „Girokonto“ – „Spenden“ braucht eine andere.",
      ],
    });
    const saved = (await getDatevSettings(ctx.board))!;
    expect(saved.categories.find((c) => c.id === cat("Spenden"))!.number).toBe("40400");
  });

  it("„Umbuchung“ bekommt keine Nummer – auch nicht, wenn der Browser sie mitschickt", async () => {
    const { club, ctx } = await setup("Umbuchungsverein", { entries: false });
    const transfer = await prisma.financeCategory.findFirstOrThrow({
      where: { clubId: club.id, systemKey: "TRANSFER" },
    });
    const input = await fullInput(ctx.board);
    const error = await failure(
      updateDatevSettings(ctx.board, {
        ...input,
        categories: [...input.categories, { id: transfer.id, number: "13600" }],
      }),
    );
    expect(error).toMatchObject({
      code: "NOT_FOUND",
      message: "Die Kategorie wurde nicht gefunden.",
    });
    // Die ganze Anfrage ist zurückgerollt: weder die Nummer noch die übrigen Einstellungen stehen.
    expect(
      (await prisma.financeCategory.findUniqueOrThrow({ where: { id: transfer.id } })).datevAccount,
    ).toBeNull();
    expect((await getDatevSettings(ctx.board))!.chart).toBeNull();
  });

  it("fremde Kennung aus einem anderen Verein: nichts geändert – auch die Einstellungen derselben Anfrage nicht", async () => {
    const { club, ctx } = await setup("Eigener Verein", { entries: false });
    const other = await setup("Fremder Verein", { entries: false });
    const input = await fullInput(ctx.board);
    await updateDatevSettings(ctx.board, input);
    for (const patch of [
      { accounts: [...input.accounts, { id: other.bank.id, number: "18100" }] },
      { categories: [...input.categories, { id: other.cat("Spenden"), number: "40410" }] },
    ]) {
      const error = await failure(
        updateDatevSettings(ctx.board, { ...input, consultantNumber: "7777777", ...patch }),
      );
      expect(error.code).toBe("NOT_FOUND");
    }
    expect((await getDatevSettings(ctx.board))!.consultantNumber).toBe(29098);
    const foreign = (await getDatevSettings(other.ctx.board))!;
    expect(foreign.chart).toBeNull();
    expect(foreign.accounts.map((a) => a.number)).toEqual(["", ""]);
    expect(foreign.categories.every((c) => c.number === "")).toBe(true);
    // Und der eigene Stand ist unverändert der zuerst gespeicherte.
    expect(
      await prisma.auditLog.count({
        where: { clubId: club.id, action: "finance.datev_settings_updated" },
      }),
    ).toBe(1);
  });

  it("steht im Protokoll – mit Kontenrahmen und Zahl der Nummern, ohne Berater- und Mandantennummer", async () => {
    const { club, ctx } = await setup("Protokollverein", { entries: false });
    const input = await fullInput(ctx.board);
    await updateDatevSettings(ctx.board, input);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { clubId: club.id, action: "finance.datev_settings_updated" },
    });
    const numbers = input.accounts.length + input.categories.length;
    expect(audit.summary).toBe(
      `DATEV-Einstellungen geändert (Kontenrahmen SKR 42, ${numbers} Kontonummern)`,
    );
    expect(audit.entityType).toBe("FinanceSettings");
    const stored = JSON.stringify(audit);
    expect(stored).not.toContain("29098");
    expect(stored).not.toContain("55003");
  });
});

describe("DATEV: Export", () => {
  it("Datei mit Kopf und einer Zeile je Buchungssatz; Umbuchung einmal, Anfangsbestand nur mit Schalter", async () => {
    const { club, ctx, bank } = await setup();
    await updateDatevSettings(ctx.board, await fullInput(ctx.board));
    expect(await getDatevStatus(ctx.board, thisYear())).toEqual({
      rowCount: 7,
      problems: [],
      hints: [],
    });
    const year = thisYear();
    const today = todayCalendarDate();
    const mm = String(today.getUTCMonth() + 1).padStart(2, "0");
    const ddmm = `${String(today.getUTCDate()).padStart(2, "0")}${mm}`;
    const lastDay = new Date(Date.UTC(year, today.getUTCMonth() + 1, 0)).getUTCDate();

    const { bytes, filename, count } = await exportDatev(
      ctx.board,
      year,
      new Date("2026-01-30T13:04:40.439Z"),
    );
    expect(filename).toBe(`EXTF_Buchungsstapel_${year}.csv`);
    expect(count).toBe(7);
    expect([...bytes.slice(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    const { lines, header, rows } = read(bytes);
    expect(lines[0]).toBe(
      `"EXTF";700;21;"Buchungsstapel";13;20260130140440439;;"VF";"";"";29098;55003;${year}0101;5;${year}${mm}01;${year}${mm}${lastDay};"Kassenbuch ${year}";"";1;0;0;"EUR";;"";;;"";;;"";""`,
    );
    // Kopf-Felder 11 bis 16 und 21.
    expect(header.slice(10, 16)).toEqual([
      "29098",
      "55003",
      `${year}0101`,
      "5",
      `${year}${mm}01`,
      `${year}${mm}${lastDay}`,
    ]);
    expect(header[20]).toBe("0");
    expect(lines[1]!.startsWith("Umsatz (ohne Soll/Haben-Kz);Soll/Haben-Kennzeichen;")).toBe(true);
    expect(rows).toHaveLength(7);
    // Felder 1 bis 14 je Zeile (ohne die Buchungsnummern, die der Nummernkreis vergibt).
    const short = rows.map((row) =>
      row
        .split(";")
        .slice(0, 14)
        .join(";")
        .replace(/"\d{4}-\d{4}"/g, '"#"'),
    );
    expect(short).toEqual([
      `500,00;"S";"EUR";;;"";18000;48280;"";${ddmm};"#";"";;"Zuschuss Stadt"`,
      `100,00;"H";"EUR";;;"";18000;68500;"";${ddmm};"#";"";;"Baumarkt: Einkauf Sportplatz"`,
      `20,50;"H";"EUR";;;"";18000;68150;"";${ddmm};"#";"";;"Baumarkt: Einkauf Sportplatz"`,
      `300,00;"S";"EUR";;;"";16000;42000;"";${ddmm};"#";"";;"Getränke Sommerfest"`,
      `40,00;"H";"EUR";;;"";18000;68150;"";${ddmm};"#";"";;"Doppelt gebucht"`,
      expect.stringMatching(
        new RegExp(
          `^40,00;"S";"EUR";;;"";18000;68150;"";${ddmm};"#";"#";;"Storno zu Nr\\. \\d{4}-\\d{4}: doppelt"$`,
        ),
      ),
      // Die Umbuchung: Bank im Soll, Kasse als Gegenkonto, die andere Hälfte im Belegfeld 2.
      expect.stringMatching(
        new RegExp(
          `^30,00;"S";"EUR";;;"";18000;16000;"";${ddmm};"#";"#";;"Umbuchung Barkasse -> Girokonto"$`,
        ),
      ),
    ]);
    for (const row of rows) {
      const parts = row.split(";");
      expect(parts).toHaveLength(125);
      expect(parts[113]).toBe("0");
    }
    // Kostenstelle 1: ideell 1, wirtschaftlicher Geschäftsbetrieb 4, Umbuchung leer. Umlaute als ein Byte (Windows-1252).
    expect(rows.map((row) => row.split(";")[36])).toEqual([
      '"1"',
      '"1"',
      '"1"',
      '"4"',
      '"1"',
      '"1"',
      '""',
    ]);
    expect(
      Buffer.from(bytes).includes(Buffer.from([0x47, 0x65, 0x74, 0x72, 0xe4, 0x6e, 0x6b, 0x65])),
    ).toBe(true);

    // Protokoll: Jahr und Zahl, keine Inhalte, keine Berater- oder Mandantennummer.
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { clubId: club.id, action: "finance.exported" },
    });
    expect(audit.summary).toBe(`DATEV-Buchungsstapel ${year} exportiert (7 Buchungssätze)`);
    expect(JSON.stringify(audit)).not.toContain("29098");

    // Mit „Anfangsbestände mit ausgeben“: erst fehlt die Nummer des Saldenvortrags, dann sind es zwei Zeilen mehr.
    await updateDatevSettings(ctx.board, { ...(await fullInput(ctx.board)), includeOpening: true });
    const withSwitch = (await getDatevSettings(ctx.board))!;
    const opening = withSwitch.categories.find(
      (c) => c.label === "Saldenvortrag (Anfangsbestand)",
    )!;
    expect(opening).toMatchObject({ number: "", suggestion: null });
    expect((await getDatevStatus(ctx.board, year)).problems.map((p) => p.text)).toEqual([
      "Kategorie „Saldenvortrag (Anfangsbestand)“ hat keine DATEV-Kontonummer.",
    ]);
    const input = await fullInput(ctx.board, { includeOpening: true });
    await updateDatevSettings(ctx.board, {
      ...input,
      categories: input.categories.map((row) =>
        row.id === opening.id ? { ...row, number: "90000" } : row,
      ),
    });
    const second = await exportDatev(ctx.board, year);
    expect(second.count).toBe(9);
    const withOpening = read(second.bytes);
    expect(withOpening.header[14]).toBe(`${year}0101`);
    expect(
      withOpening.rows.slice(0, 2).map((row) => row.split(";").slice(0, 10).join(";")),
    ).toEqual([
      '1000,00;"S";"EUR";;;"";18000;90000;"";0101',
      '50,00;"S";"EUR";;;"";16000;90000;"";0101',
    ]);
    // Anfangsbestand ohne Kostenstelle.
    expect(withOpening.rows[0]!.split(";")[36]).toBe('""');

    // Schalter wieder aus: Die Nummer des Saldenvortrags geht mit (die Zeile ist dann unsichtbar) – ein Geldkonto darf
    // sie danach tragen, und das erneute Einschalten scheitert nicht an einer Nummer, die niemand mehr sieht.
    await updateDatevSettings(ctx.board, {
      ...input,
      includeOpening: false,
      categories: input.categories.map((row) =>
        row.id === opening.id ? { ...row, number: "90000" } : row,
      ),
    });
    expect(
      await prisma.financeCategory.findUniqueOrThrow({
        where: { id: opening.id },
        select: { datevAccount: true },
      }),
    ).toEqual({ datevAccount: null });
    const off = await fullInput(ctx.board);
    expect(off.categories.some((row) => row.id === opening.id)).toBe(false);
    const withBank = {
      ...off,
      accounts: off.accounts.map((row) => (row.id === bank.id ? { ...row, number: "90000" } : row)),
    };
    await updateDatevSettings(ctx.board, withBank);
    await updateDatevSettings(ctx.board, { ...withBank, includeOpening: true });
    const again = (await getDatevSettings(ctx.board))!;
    expect(again.includeOpening).toBe(true);
    expect(again.categories.find((c) => c.id === opening.id)).toMatchObject({ number: "" });
    expect((await getDatevStatus(ctx.board, year)).problems.map((p) => p.text)).toEqual([
      "Kategorie „Saldenvortrag (Anfangsbestand)“ hat keine DATEV-Kontonummer.",
    ]);
  });

  it("nur gültige Jahre; ein Jahr ohne Buchungen ergibt keine leere Datei", async () => {
    const { ctx } = await setup("Jahresverein");
    await updateDatevSettings(ctx.board, await fullInput(ctx.board));
    for (const year of [1999, thisYear() + 1, 2026.5]) {
      expect(await failure(exportDatev(ctx.board, year)), String(year)).toMatchObject({
        code: "BAD_REQUEST",
        message: "Bitte wähle ein gültiges Jahr.",
      });
      expect((await failure(getDatevStatus(ctx.board, year))).message).toMatch(/gültiges Jahr/);
      // Die Seite „Berichte“ fragt vorher – sie zeigt den Kassenbericht solcher Jahre ohne DATEV-Karte, statt abzubrechen.
      expect(isDatevYear(year), String(year)).toBe(false);
    }
    expect([2000, thisYear()].map(isDatevYear)).toEqual([true, true]);
    expect(await getDatevStatus(ctx.board, thisYear() - 1)).toEqual({
      rowCount: 0,
      problems: [],
      hints: [],
    });
    expect(await failure(exportDatev(ctx.board, thisYear() - 1))).toMatchObject({
      code: "CONFLICT",
      message: "In diesem Jahr gibt es keine Buchungen für den Export.",
    });
  });

  it("SKR 49 ab 2025: ein Hinweis, der den Export nicht verhindert – und keine Kostenstellen", async () => {
    const { ctx } = await setup("Altverein");
    const input = await fullInput(ctx.board);
    await updateDatevSettings(ctx.board, { ...input, chart: "49" });
    const status = await getDatevStatus(ctx.board, thisYear());
    expect(status.problems).toEqual([]);
    expect(status.hints).toHaveLength(1);
    expect(status.hints[0]).toMatch(/SKR 49 seit 2025 nicht mehr/);
    const { rows } = read((await exportDatev(ctx.board, thisYear())).bytes);
    expect(new Set(rows.map((row) => row.split(";")[36]))).toEqual(new Set(['""']));
  });

  it("nur der eigene Verein", async () => {
    const first = await setup("Verein Eins");
    const second = await setup("Verein Zwei", { entries: false });
    await updateDatevSettings(first.ctx.board, await fullInput(first.ctx.board));
    await updateDatevSettings(second.ctx.board, {
      ...(await fullInput(second.ctx.board)),
      consultantNumber: "1001",
      clientNumber: "1",
    });
    await createEntry(second.ctx.board, {
      kind: "INCOME",
      accountId: second.bank.id,
      bookingDate: day(),
      description: "Spende Zwei",
      lines: [{ categoryId: second.cat("Spenden"), amount: "10,00" }],
    });
    const one = read((await exportDatev(first.ctx.board, thisYear())).bytes);
    const two = read((await exportDatev(second.ctx.board, thisYear())).bytes);
    expect(one.rows).toHaveLength(7);
    expect(one.text).not.toContain("Spende Zwei");
    expect(one.header.slice(10, 12)).toEqual(["29098", "55003"]);
    expect(two.rows).toHaveLength(1);
    expect(two.header.slice(10, 12)).toEqual(["1001", "1"]);
    expect(two.text).not.toContain("Zuschuss Stadt");
  });

  it("Abrufgrenze: 20 Exporte in zehn Minuten je Benutzer und Verein, CSV und DATEV zusammen", async () => {
    const { club, ctx } = await setup("Grenzverein");
    await updateDatevSettings(ctx.board, await fullInput(ctx.board));
    for (let i = 0; i < 19; i += 1) await exportDatev(ctx.board, thisYear());
    await exportJournalCsv(ctx.board, thisYear());
    const limited = await failure(exportDatev(ctx.board, thisYear()));
    expect(limited.code).toBe("RATE_LIMITED");
    expect(limited.retryAfterSeconds).toBeGreaterThan(0);
    expect((await failure(exportJournalCsv(ctx.board, thisYear()))).code).toBe("RATE_LIMITED");
    // Der abgelehnte Abruf steht nicht im Protokoll; ein anderer Benutzer desselben Vereins ist nicht betroffen.
    expect(
      await prisma.auditLog.count({ where: { clubId: club.id, action: "finance.exported" } }),
    ).toBe(20);
    expect((await exportDatev(ctx.reader, thisYear())).count).toBe(7);
  });
});

describe("DATEV: Route /api/finanzen/export/datev", () => {
  async function get(query: string) {
    const response = await downloadDatev(
      new NextRequest(`http://localhost:3000/api/finanzen/export/datev${query}`),
      undefined,
    );
    const body = response.headers.get("content-type")?.startsWith("application/json")
      ? ((await response.json()) as { ok: boolean; error?: { code: string; message: string } })
      : null;
    return { response, status: response.status, code: body?.error?.code };
  }

  it("401 ohne Anmeldung, 403 ohne Exportrecht, 200 mit der Datei in Windows-1252 ohne BOM", async () => {
    const { club, board, member, ctx } = await setup("Routenverein");
    await updateDatevSettings(ctx.board, await fullInput(ctx.board));
    const query = `?jahr=${thisYear()}`;
    expect(await get(query)).toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
    await loginAs(member.user.id, club.id);
    expect(await get(query)).toMatchObject({ status: 403, code: "FORBIDDEN" });
    await loginAs(board.user.id, club.id);
    const { response, status } = await get(query);
    expect(status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "text/csv; charset=windows-1252",
      "content-disposition": `attachment; filename="EXTF_Buchungsstapel_${thisYear()}.csv"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(Buffer.from(bytes.slice(0, 36)).toString("latin1")).toBe(
      '"EXTF";700;21;"Buchungsstapel";13;20',
    );
    expect(read(bytes).rows).toHaveLength(7);
  });

  it("400 ohne Jahr und bei allem, was nicht genau vier Ziffern sind; 409, solange etwas fehlt", async () => {
    const { club, board } = await setup("Jahrverein");
    await loginAs(board.user.id, club.id);
    for (const query of ["", "?jahr=", "?jahr=0x7EA", "?jahr=26", "?jahr=2026.0", "?jahr=%202026"])
      expect(await get(query), query).toMatchObject({ status: 400, code: "BAD_REQUEST" });
    expect(await get("?jahr=1999")).toMatchObject({ status: 400, code: "BAD_REQUEST" });
    expect(await get(`?jahr=${thisYear()}`)).toMatchObject({ status: 409, code: "CONFLICT" });
  });
});
