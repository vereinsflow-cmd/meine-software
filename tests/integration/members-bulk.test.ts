import { beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ sent: [] as { to: string }[] }));
vi.mock("@/server/mail", () => ({
  sendMailDeferred: async (m: { to: string }) => void mail.sent.push(m),
  sendMail: async (m: { to: string }) => void mail.sent.push(m),
}));

import { bulkOptions, previewBulk, runBulk } from "@/modules/members/bulk";
import { createCustomField } from "@/modules/members/custom-fields";
import { customFieldFormSchema } from "@/modules/members/custom-field-schemas";
import { exportMembersCsv } from "@/modules/members/export";
import { labelRecipients, listFilterFromParams } from "@/modules/members/lists";
import { prisma } from "@/server/db/client";
import {
  addUserToClub,
  contextFor,
  createClub,
  createDepartment,
  createMember,
  unique,
} from "../helpers/factories";

/** Sammelbearbeitung (ADR-0029) gegen die echte Datenbank: Vorschau, Bericht, Rechte, Protokoll, Mandantentrennung. */

const failure = async (promise: Promise<unknown>) =>
  promise.then(
    () => "kein Fehler",
    (error: unknown) => (error as { code?: string }).code ?? String(error),
  );

beforeEach(() => {
  mail.sent.length = 0;
});

async function setup(name = "Sammelverein") {
  const club = await createClub(name);
  const fussball = await createDepartment(club.id, "Fußball");
  const tennis = await createDepartment(club.id, "Tennis");
  const admin = await addUserToClub(club, "CLUB_ADMIN");
  const lead = await addUserToClub(club, "DEPARTMENT_LEAD", { ledDepartmentIds: [fussball.id] });
  const plain = await addUserToClub(club, "MEMBER");
  const anna = await createMember(club.id, { firstName: "Anna", email: "anna@example.test" });
  const ben = await createMember(club.id, { firstName: "Ben" });
  const cleo = await createMember(club.id, {
    firstName: "Cleo",
    lastName: "Familie A",
    email: "familie@example.test",
  });
  const dora = await createMember(club.id, {
    firstName: "Dora",
    lastName: "Familie B",
    email: "familie@example.test",
  });
  await prisma.memberDepartment.create({
    data: { clubId: club.id, memberId: anna.id, departmentId: fussball.id },
  });
  return {
    club,
    fussball,
    tennis,
    lead,
    members: { anna, ben, cleo, dora },
    ctx: {
      admin: await contextFor(admin.user.id, club.id),
      lead: await contextFor(lead.user.id, club.id),
      plain: await contextFor(plain.user.id, club.id),
    },
  };
}

describe("Sammelbearbeitung", () => {
  it("Abteilung zuordnen: Vorschau zählt, Übersprungene mit Grund, Protokoll je Mitglied", async () => {
    const { ctx, fussball, members } = await setup();
    const ids = Object.values(members).map((m) => m.id);
    const request = {
      selection: { mode: "ids", ids },
      action: { kind: "department_add", departmentId: fussball.id },
    };
    const preview = await previewBulk(ctx.admin, request);
    expect(preview.total).toBe(4);
    expect(preview.apply).toBe(3);
    expect(preview.skipped).toEqual([
      expect.objectContaining({ id: members.anna.id, reason: "ist schon in der Abteilung" }),
    ]);
    // Die Vorschau ändert nichts.
    expect(await prisma.memberDepartment.count({ where: { departmentId: fussball.id } })).toBe(2);

    const report = await runBulk(ctx.admin, request);
    expect(report.changed).toHaveLength(3);
    expect(report.skipped).toHaveLength(1);
    expect(await prisma.memberDepartment.count({ where: { departmentId: fussball.id } })).toBe(5);
    const logs = await prisma.auditLog.findMany({
      where: {
        clubId: ctx.admin.clubId,
        action: { in: ["member.updated", "members.bulk_action"] },
      },
    });
    expect(logs.filter((l) => l.action === "member.updated")).toHaveLength(3);
    expect(logs.filter((l) => l.action === "members.bulk_action")).toHaveLength(1);
  });

  it("alle Treffer des Filters, Status ändern, eigenes Feld, Obergrenze", async () => {
    const { ctx, fussball, members } = await setup();
    const report = await runBulk(ctx.admin, {
      selection: { mode: "filter", departmentId: fussball.id },
      action: { kind: "status", status: "PASSIVE" },
    });
    // Fußball: Anna und die Abteilungsleitung.
    expect(report.changed).toHaveLength(2);
    expect((await prisma.member.findUniqueOrThrow({ where: { id: members.anna.id } })).status).toBe(
      "PASSIVE",
    );

    const field = await createCustomField(
      ctx.admin,
      customFieldFormSchema.parse({
        label: "Trikot",
        type: "SELECT",
        optionsText: "S\nM",
        visibility: "ADMIN_ONLY",
      }),
    );
    const set = await runBulk(ctx.admin, {
      selection: { mode: "ids", ids: [members.ben.id] },
      action: { kind: "custom_field", fieldId: field.id, value: "m" },
    });
    expect(set.changed).toHaveLength(1);
    expect(
      (
        await prisma.memberCustomFieldValue.findFirstOrThrow({
          where: { memberId: members.ben.id },
        })
      ).value,
    ).toBe("M");
    expect(
      await failure(
        previewBulk(ctx.admin, {
          selection: { mode: "ids", ids: [members.ben.id] },
          action: { kind: "custom_field", fieldId: field.id, value: "XXL" },
        }),
      ),
    ).toBe("VALIDATION");
    expect(
      await failure(
        previewBulk(ctx.admin, {
          selection: { mode: "ids", ids: Array.from({ length: 501 }, (_, i) => `id-${i}`) },
          action: { kind: "status", status: "ACTIVE" },
        }),
      ),
    ).toBe("VALIDATION");
  });

  it("Einladung: nur mit E-Mail, ohne Konto, je Adresse einmal; offene Einladung wird übersprungen", async () => {
    const { ctx, club, members, lead } = await setup();
    const ids = [...Object.values(members).map((m) => m.id), lead.member.id];
    const request = {
      selection: { mode: "ids", ids },
      action: { kind: "invite", roleId: club.roleIds.MEMBER! },
    };
    const preview = await previewBulk(ctx.admin, request);
    expect(preview.apply).toBe(2);
    const reasons = Object.fromEntries(preview.skipped.map((s) => [s.id, s.reason]));
    expect(reasons[members.ben.id]).toBe("keine E-Mail-Adresse");
    expect(reasons[members.dora.id]).toBe("E-Mail-Adresse doppelt in der Auswahl");
    expect(reasons[lead.member.id]).toBe("hat schon ein Konto");

    const report = await runBulk(ctx.admin, request);
    expect(report.changed.map((c) => c.id).sort()).toEqual(
      [members.anna.id, members.cleo.id].sort(),
    );
    expect(mail.sent.map((m) => m.to).sort()).toEqual([
      "anna@example.test",
      "familie@example.test",
    ]);
    const again = await previewBulk(ctx.admin, request);
    expect(again.apply).toBe(0);
    expect(again.skipped.find((s) => s.id === members.anna.id)?.reason).toBe(
      "Einladung ist schon offen",
    );
  });

  it("Rechte: Abteilungsleitung nur eigene Abteilung, einfache Mitglieder gar nicht", async () => {
    const { ctx, fussball, tennis, members } = await setup();
    // Abteilungsleitung sieht nur Mitglieder ihrer Abteilung – Ben kommt gar nicht in die Auswahl.
    const preview = await previewBulk(ctx.lead, {
      selection: { mode: "ids", ids: [members.anna.id, members.ben.id] },
      action: { kind: "department_remove", departmentId: fussball.id },
    });
    expect(preview.total).toBe(1);
    expect(
      await failure(
        previewBulk(ctx.lead, {
          selection: { mode: "ids", ids: [members.anna.id] },
          action: { kind: "department_add", departmentId: tennis.id },
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await failure(
        previewBulk(ctx.lead, {
          selection: { mode: "ids", ids: [members.anna.id] },
          action: { kind: "fee_type", feeTypeId: "x", validFrom: "2026-01-01" },
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await failure(
        previewBulk(ctx.plain, {
          selection: { mode: "ids", ids: [members.anna.id] },
          action: { kind: "status", status: "PASSIVE" },
        }),
      ),
    ).not.toBe("kein Fehler");
    const options = await bulkOptions(ctx.lead);
    expect(options.departments.map((d) => d.label)).toEqual(["Fußball"]);
    expect(options.feeTypes).toEqual([]);
  });

  it("Zwei Vereine: fremde Mitglieder landen nie in der Auswahl", async () => {
    const a = await setup("Verein A");
    const b = await setup("Verein B");
    const preview = await previewBulk(a.ctx.admin, {
      selection: { mode: "ids", ids: [b.members.anna.id, a.members.ben.id] },
      action: { kind: "department_add", departmentId: a.tennis.id },
    });
    expect(preview.total).toBe(1);
    expect(
      await failure(
        previewBulk(a.ctx.admin, {
          selection: { mode: "ids", ids: [b.members.anna.id] },
          action: { kind: "status", status: "PASSIVE" },
        }),
      ),
    ).toBe("BAD_REQUEST");
    // Fremde Abteilung: nicht gefunden (Validierung), nichts geändert.
    expect(
      await failure(
        previewBulk(a.ctx.admin, {
          selection: { mode: "ids", ids: [a.members.ben.id] },
          action: { kind: "department_add", departmentId: b.tennis.id },
        }),
      ),
    ).toBe("VALIDATION");
  });

  it("Etiketten und CSV nur für die Auswahl", async () => {
    const { ctx, members } = await setup(unique("Etiketten"));
    const filter = listFilterFromParams({ ids: `${members.anna.id},${members.ben.id}` });
    const labels = await labelRecipients(ctx.admin, filter);
    expect(labels.map((l) => l.id).sort()).toEqual([members.anna.id, members.ben.id].sort());
    const { count } = await exportMembersCsv(ctx.admin, { memberIds: [members.cleo.id] });
    expect(count).toBe(1);
  });
});
