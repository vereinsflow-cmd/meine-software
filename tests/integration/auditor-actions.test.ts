import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Server Actions und Route Handler laufen hier ohne Next.js: Cookies und Kopfzeilen kommen aus dem Testhelfer.
vi.mock("next/headers", async () => (await import("../helpers/next-request")).nextHeadersMock());
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// Die Eingabeprüfung ist hier ausgeschaltet (jede Eingabe gilt als gültig). Sonst endete fast jeder Aufruf mit leerer
// Eingabe schon an der Prüfung – und der Test sähe nie, ob dahinter die Rechteprüfung steht.
vi.mock("@/server/action", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/action")>()),
  parseInput: (_schema: unknown, input: unknown) => input,
}));

import { NextRequest } from "next/server";
import { POST as importBank } from "@/app/api/finanzen/bank/route";
import { POST as uploadReceipt } from "@/app/api/finanzen/belege/route";
import { GET as debitFile } from "@/app/api/finanzen/lastschrift/[id]/datei/route";
import { POST as uploadEvidence } from "@/app/api/finanzen/spenden/nachweise/route";
import * as bankActions from "@/modules/bank/actions";
import * as donationActions from "@/modules/donations/actions";
import * as donationDialogActions from "@/modules/donations/dialog-actions";
import * as feeActions from "@/modules/fees/actions";
import * as feeDialogActions from "@/modules/fees/dialog-actions";
import * as invoiceActions from "@/modules/finance/actions";
import * as closingActions from "@/modules/finance/closing-actions";
import * as ledgerActions from "@/modules/finance/ledger-actions";
import * as sepaActions from "@/modules/sepa/actions";
import type { ActionResult } from "@/server/action";
import { prisma } from "@/server/db/client";
import { addUserToClub, createClub } from "../helpers/factories";
import { loginAs, request } from "../helpers/next-request";

/**
 * Kassenprüfer (Rolle AUDITOR, ADR-0025): JEDE Server Action der Finanzen und jede schreibende Finanz-Route lehnt ihn mit
 * „keine Berechtigung“ ab. Die Actions werden aus den Modulen aufgezählt, nicht einzeln hingeschrieben – eine neue Action
 * ist damit automatisch dabei und fällt hier auf, wenn ihr Dienst das Recht nicht als Erstes prüft.
 *
 * Gegenprobe: Der Vorstand bekommt bei denselben Aufrufen nie „keine Berechtigung“ (sondern irgendeinen anderen Fehler
 * wegen der leeren Eingabe) – die Ablehnung kommt also von der Rolle und nicht vom Aufruf.
 */
const MODULES = {
  "finance/actions": invoiceActions,
  "finance/closing-actions": closingActions,
  "finance/ledger-actions": ledgerActions,
  "fees/actions": feeActions,
  "fees/dialog-actions": feeDialogActions,
  "sepa/actions": sepaActions,
  "bank/actions": bankActions,
  "donations/actions": donationActions,
  "donations/dialog-actions": donationDialogActions,
} as const;

/**
 * Actions, die nichts ändern und dem Kassenprüfer offenstehen (alle anderen müssen ihn ablehnen):
 *  - `refreshBankAction` lässt nur die Seiten neu laden und liest keine Daten.
 *  - `loadDonationEvidenceAction` holt die Nachweise einer Spende zum Ansehen (`finance:read`).
 */
const READ_ONLY = new Set([
  "bank/actions.refreshBankAction",
  "donations/dialog-actions.loadDonationEvidenceAction",
]);

type Action = (...args: unknown[]) => Promise<ActionResult<unknown> | void>;

const ACTIONS = Object.entries(MODULES).flatMap(([module, exports]) =>
  Object.entries(exports)
    .filter(([, value]) => typeof value === "function")
    .map(([name, value]) => ({ id: `${module}.${name}`, run: value as Action })),
);

/** Zählt alles, was eine Finanz-Action anlegen oder ändern könnte – grob, aber vereinsweit. */
async function fingerprint(clubId: string) {
  const where = { where: { clubId } };
  return {
    settings: await prisma.financeSettings.count(where),
    accounts: await prisma.financeAccount.count(where),
    categories: await prisma.financeCategory.count(where),
    entries: await prisma.ledgerEntry.count(where),
    charges: await prisma.charge.count(where),
    feeTypes: await prisma.feeType.count(where),
    mandates: await prisma.sepaMandate.count(where),
    batches: await prisma.directDebitBatch.count(where),
    bank: await prisma.bankTransaction.count(where),
    donations: await prisma.donation.count(where),
    donors: await prisma.donor.count(where),
    documents: await prisma.document.count(where),
    audit: await prisma.auditLog.count(where),
  };
}

let club: Awaited<ReturnType<typeof createClub>>;
let auditorId: string;
let boardId: string;

beforeAll(async () => {
  club = await createClub("Prüfverein Actions");
  auditorId = (await addUserToClub(club, "AUDITOR")).user.id;
  boardId = (await addUserToClub(club, "BOARD")).user.id;
});

beforeEach(() => {
  request.token = null;
});

describe("Kassenprüfer: Server Actions der Finanzen", () => {
  it("die Liste ist vollständig genug, um etwas zu beweisen", () => {
    expect(ACTIONS.length).toBeGreaterThanOrEqual(80);
    for (const id of READ_ONLY) expect(ACTIONS.map((a) => a.id)).toContain(id);
  });

  it.each(ACTIONS.filter((a) => !READ_ONLY.has(a.id)))(
    "$id lehnt den Kassenprüfer ab",
    async ({ run }) => {
      await loginAs(auditorId, club.id);
      const before = await fingerprint(club.id);
      const result = await run({});
      expect(result).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
      expect(await fingerprint(club.id)).toEqual(before);
    },
  );

  it("ohne Anmeldung endet jede Action an der Anmeldung", async () => {
    for (const { id, run } of ACTIONS.filter((a) => a.id !== "bank/actions.refreshBankAction")) {
      const result = await run({});
      expect(result, id).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    }
  });

  it("Gegenprobe: Der Vorstand wird bei denselben Aufrufen nie wegen fehlender Berechtigung abgelehnt", async () => {
    // Die leeren Eingaben lösen beim Vorstand unerwartete Fehler aus (die Prüfung ist ja ausgeschaltet) – nicht protokollieren.
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await loginAs(boardId, club.id);
    for (const { id, run } of ACTIONS.filter((a) => !READ_ONLY.has(a.id))) {
      const result = await run({});
      if (result && !result.ok) expect(result.error.code, id).not.toBe("FORBIDDEN");
    }
    error.mockRestore();
  });

  it("die lesenden Actions stehen dem Kassenprüfer offen und ändern nichts", async () => {
    await loginAs(auditorId, club.id);
    const before = await fingerprint(club.id);
    expect(await bankActions.refreshBankAction()).toBeUndefined();
    // Eine Spende gibt es nicht – entscheidend ist: nicht „keine Berechtigung“.
    const evidence = await donationDialogActions.loadDonationEvidenceAction({
      donationId: "gibt-es-nicht",
    });
    expect(evidence).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await fingerprint(club.id)).toEqual(before);
  });
});

describe("Kassenprüfer: schreibende Routen der Finanzen", () => {
  const PDF = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  const post = (path: string, fields: Record<string, string>) => {
    const form = new FormData();
    form.set("file", new File([PDF], "beleg.pdf", { type: "application/pdf" }));
    for (const [key, value] of Object.entries(fields)) form.set(key, value);
    return new NextRequest(`http://localhost:3000${path}`, {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
      body: form,
    });
  };
  const outcome = async (response: Response) => ({
    status: response.status,
    code: ((await response.json()) as { error?: { code: string } }).error?.code,
  });

  it("Beleg hochladen, Kontoauszug einlesen (auch nur die Vorschau), Spendennachweis hochladen und SEPA-Datei: 403", async () => {
    await loginAs(auditorId, club.id);
    const before = await fingerprint(club.id);
    const forbidden = { status: 403, code: "FORBIDDEN" };
    expect(
      await outcome(await uploadReceipt(post("/api/finanzen/belege", { entryId: "x" }), undefined)),
    ).toEqual(forbidden);
    for (const step of ["vorschau", "einlesen"])
      expect(
        await outcome(
          await importBank(post("/api/finanzen/bank", { accountId: "x", step }), undefined),
        ),
        step,
      ).toEqual(forbidden);
    expect(
      await outcome(
        await uploadEvidence(
          post("/api/finanzen/spenden/nachweise", { donationId: "x" }),
          undefined,
        ),
      ),
    ).toEqual(forbidden);
    expect(
      await outcome(
        await debitFile(new NextRequest("http://localhost:3000/api/finanzen/lastschrift/x/datei"), {
          params: Promise.resolve({ id: "x" }),
        }),
      ),
    ).toEqual(forbidden);
    expect(await fingerprint(club.id)).toEqual(before);
  });
});
