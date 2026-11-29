import { describe, expect, it } from "vitest";
import { prisma } from "@/server/db/client";
import { toActionError } from "@/server/action";
import { listAccounts, setupLedger } from "@/modules/finance/ledger";
import {
  createMandate,
  getSepaSettings,
  listMandates,
  revokeMandate,
  updateSepaSettings,
} from "@/modules/sepa/service";
import { addUserToClub, contextFor, createClub } from "../helpers/factories";

/** Lastschrift, Etappe 11: Einstellungen und Mandate gegen die echte Datenbank (Verschlüsselung, Regeln, Rechte). */

const CLUB_IBAN = "DE89370400440532013000";
const MEMBER_IBAN = "DE02120300000000202051";

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const result = toActionError(error);
    return [result.message, ...Object.values(result.fieldErrors ?? {}).flat()].join(" | ");
  }
  throw new Error("Es wurde ein Fehler erwartet.");
}

async function setup(name = "Lastschriftverein") {
  const club = await createClub(name);
  const board = await addUserToClub(club, "BOARD");
  const member = await addUserToClub(club, "MEMBER");
  const ctx = {
    board: await contextFor(board.user.id, club.id),
    member: await contextFor(member.user.id, club.id),
  };
  await setupLedger(ctx.board, {
    ledgerStartDate: "2026-01-01",
    bankName: "Girokonto",
    bankInstitute: "",
    bankOpening: "0,00",
    withCash: false,
  });
  const bank = (await listAccounts(ctx.board))[0]!;
  const anna = await prisma.member.create({
    data: { clubId: club.id, firstName: "Anna", lastName: "Müller", status: "ACTIVE" },
  });
  return { club, ctx, bank, anna };
}

describe("Lastschrift: Einstellungen und Mandate", () => {
  it("Einstellungen: Gläubiger-ID geprüft, IBAN verschlüsselt, BIC aus der Bankleitzahl", async () => {
    const { club, ctx, bank } = await setup();
    expect((await getSepaSettings(ctx.board))!.ready).toBe(false);
    expect(
      await failure(
        updateSepaSettings(ctx.board, {
          creditorId: "DE98ZZZ09999999998",
          creditorName: "TSV",
          accountId: bank.id,
          iban: CLUB_IBAN,
          prenotificationDays: "14",
        }),
      ),
    ).toMatch(/Gläubiger-ID/);
    await updateSepaSettings(ctx.board, {
      creditorId: "de98 zzz0 9999 9999 99",
      creditorName: "TSV Müßighausen e.V.",
      accountId: bank.id,
      iban: CLUB_IBAN,
      prenotificationDays: "14",
    });
    const settings = (await getSepaSettings(ctx.board))!;
    expect(settings).toMatchObject({
      creditorId: "DE98ZZZ09999999999",
      creditorName: "TSV Muessighausen e.V.",
      ibanMasked: "DE89 •••• 3000",
      bic: "COBADEFFXXX",
      ready: true,
    });
    const row = await prisma.financeSettings.findUniqueOrThrow({ where: { clubId: club.id } });
    expect(JSON.stringify(row)).not.toContain(CLUB_IBAN);
    // Leere IBAN behält die gespeicherte.
    await updateSepaSettings(ctx.board, {
      creditorId: "DE98ZZZ09999999999",
      creditorName: "TSV",
      accountId: bank.id,
      iban: "",
      prenotificationDays: "5",
    });
    expect((await getSepaSettings(ctx.board))!).toMatchObject({
      ibanMasked: "DE89 •••• 3000",
      prenotificationDays: 5,
    });
    expect(await failure(updateSepaSettings(ctx.member, { creditorId: "x" }))).toMatch(
      /Berechtigung|Gläubiger/,
    );
  });

  it("Mandat: Referenz automatisch, IBAN verschlüsselt, eins je Mitglied, widerrufen endgültig, unveränderlich", async () => {
    const { club, ctx, anna } = await setup();
    const first = await createMandate(ctx.board, {
      memberId: anna.id,
      iban: "de02 1203 0000 0000 2020 51",
      accountHolder: "Anna Müller",
      signedOn: "2026-03-01",
    });
    expect(first.reference).toMatch(/^M-\d{4}-0001$/);
    const [mandate] = await listMandates(ctx.board, anna.id);
    expect(mandate).toMatchObject({
      status: "ACTIVE",
      ibanMasked: "DE02 •••• 2051",
      expired: false,
    });
    const stored = await prisma.sepaMandate.findUniqueOrThrow({ where: { id: first.id } });
    expect(JSON.stringify(stored)).not.toContain(MEMBER_IBAN);
    expect(
      await failure(
        createMandate(ctx.board, {
          memberId: anna.id,
          iban: MEMBER_IBAN,
          accountHolder: "Anna Müller",
          signedOn: "2026-03-02",
        }),
      ),
    ).toMatch(/gilt schon das Mandat/);
    expect(
      await failure(
        createMandate(ctx.board, {
          memberId: anna.id,
          iban: "DE02120300000000202052",
          accountHolder: "A",
          signedOn: "2026-03-02",
        }),
      ),
    ).toMatch(/IBAN/);
    await expect(
      prisma.sepaMandate.update({ where: { id: first.id }, data: { ibanMasked: "x" } }),
    ).rejects.toThrow(/MANDATE_LOCKED/);
    await expect(prisma.sepaMandate.delete({ where: { id: first.id } })).rejects.toThrow(
      /MANDATE_LOCKED/,
    );
    await revokeMandate(ctx.board, { id: first.id, reason: "Konto aufgelöst" });
    await expect(
      prisma.sepaMandate.update({
        where: { id: first.id },
        data: { status: "ACTIVE", revokedAt: null, revokedReason: null },
      }),
    ).rejects.toThrow(/MANDATE_LOCKED/);
    const second = await createMandate(ctx.board, {
      memberId: anna.id,
      iban: MEMBER_IBAN,
      accountHolder: "Anna Müller",
      signedOn: "2026-04-01",
      reference: "ANNA-2",
    });
    expect(second.reference).toBe("ANNA-2");
    expect(
      await failure(
        createMandate(ctx.board, {
          memberId: (
            await prisma.member.create({
              data: { clubId: club.id, firstName: "B", lastName: "C", status: "ACTIVE" },
            })
          ).id,
          iban: MEMBER_IBAN,
          accountHolder: "B C",
          signedOn: "2026-04-01",
          reference: "ANNA-2",
        }),
      ),
    ).toMatch(/Mandatsreferenz gibt es/);
    expect(await failure(createMandate(ctx.member, { memberId: anna.id }))).toMatch(
      /Berechtigung|IBAN/,
    );
    const other = await setup("Fremdverein");
    expect(await listMandates(other.ctx.board, anna.id)).toEqual([]);
    expect(
      await failure(
        createMandate(other.ctx.board, {
          memberId: anna.id,
          iban: MEMBER_IBAN,
          accountHolder: "Anna",
          signedOn: "2026-04-01",
        }),
      ),
    ).toMatch(/nicht gefunden/i);
  });
});
