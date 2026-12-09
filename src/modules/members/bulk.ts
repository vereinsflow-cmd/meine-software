import type { Prisma } from "@/generated/prisma/client";
import { normalizeCustomValue } from "@/lib/custom-fields";
import { formatCalendarDate, parseCalendarDate } from "@/lib/dates";
import { MEMBER_STATUS_LABEL } from "@/lib/labels";
import { parseInput } from "@/server/action";
import { recordAudit } from "@/server/audit/audit";
import { issueInvitation } from "@/server/auth/invitations";
import { badRequest, forbidden, isAppError, validationFailed } from "@/server/errors";
import { logUnexpectedError } from "@/server/log";
import { assertCan, can, grantsCoverRole, scopeOf } from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertFinance } from "@/modules/finance/access";
import { addAssignment } from "@/modules/fees/service";
import { assignableRole } from "@/modules/users/service";
import {
  BULK_ACTION_LABEL,
  BULK_MAX,
  BULK_STATUS_VALUES,
  bulkRequestSchema,
  type BulkAction,
  type BulkEntry,
  type BulkPreview,
  type BulkReport,
  type BulkSelection,
  type BulkSkip,
} from "./bulk-schemas";
import { listActiveCustomFields, writeCustomValues } from "./custom-fields";
import { canPrintContactLists } from "./lists";
import { memberListWhere } from "./service";

/**
 * Mehrere Mitglieder auf einmal bearbeiten und einladen (ADR-0029).
 *
 *  - Auswahl: einzelne Mitglieder der Liste oder „alle Treffer des Filters“ (dieselbe Abfrage wie die Liste, also nur
 *    sichtbare, aktive Mitglieder). Höchstens `BULK_MAX` je Aufruf.
 *  - Vorschau und Ausführung nutzen dieselbe Planung: je Mitglied „wird geändert“ oder „übersprungen, weil …“.
 *  - Ausgeführt wird je Mitglied in einer eigenen Transaktion mit eigenem Protokolleintrag („sauber teilweise“): Einladungen
 *    verschicken E-Mails, die sich nicht zurückrollen lassen, und ein einzelnes Mitglied mit Konflikt (z. B. Beitragsart
 *    überschneidet sich) soll die übrigen nicht aufhalten. Was nicht ging, steht mit Grund im Bericht.
 *  - Rechte je Mitglied wie beim Einzelbearbeiten (`members:update` mit Reichweite – Abteilungsleiter nur eigene
 *    Abteilungen); Beitragsart nur mit Finanzrecht, Einladung nur mit `users:invite` und Kontaktrecht.
 */

const memberSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  status: true,
  userId: true,
  departments: { select: { departmentId: true } },
  customFieldValues: { select: { fieldId: true, value: true } },
  invitations: {
    where: { acceptedAt: null, revokedAt: null },
    select: { expiresAt: true },
  },
} satisfies Prisma.MemberSelect;
type BulkMember = Prisma.MemberGetPayload<{ select: typeof memberSelect }>;

const nameOf = (m: { firstName: string; lastName: string }) => `${m.firstName} ${m.lastName}`;
const resourceOf = (m: BulkMember) => ({
  departmentIds: m.departments.map((d) => d.departmentId),
  ownerMemberId: m.id,
});

/** Mitglieder der Auswahl (nur aktive, sichtbare) – zu viele: Fehler mit Hinweis. */
async function loadSelection(ctx: TenantContext, selection: BulkSelection): Promise<BulkMember[]> {
  const listWhere = memberListWhere(ctx, {
    view: "active",
    ...(selection.mode === "filter"
      ? {
          q: selection.q || undefined,
          status: selection.status,
          departmentId: selection.departmentId,
          custom: selection.custom,
        }
      : {}),
  });
  const rows = await ctx.db.member.findMany({
    where: {
      AND: [listWhere, selection.mode === "ids" ? { id: { in: [...new Set(selection.ids)] } } : {}],
    },
    select: memberSelect,
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
    take: BULK_MAX + 1,
  });
  if (rows.length > BULK_MAX)
    throw badRequest(
      `Höchstens ${BULK_MAX} Mitglieder auf einmal. Bitte grenze die Auswahl ein (z. B. nach Abteilung).`,
    );
  if (rows.length === 0) throw badRequest("Die Auswahl enthält keine Mitglieder.");
  return rows;
}

type Step = (member: BulkMember) => Promise<void>;

interface Plan {
  description: string;
  members: BulkMember[];
  /** Grund zum Überspringen oder `null` = wird geändert. */
  check: (member: BulkMember) => string | null;
  run: Step;
}

const NO_RIGHT = "keine Berechtigung für dieses Mitglied";

async function plan(
  ctx: TenantContext,
  selection: BulkSelection,
  action: BulkAction,
): Promise<Plan> {
  assertCan(ctx, "members:read");
  const members = await loadSelection(ctx, selection);
  const mayUpdate = (m: BulkMember) => can(ctx, "members:update", resourceOf(m));

  switch (action.kind) {
    case "department_add":
    case "department_remove": {
      assertCan(ctx, "members:update");
      const department = await ctx.db.department.findFirst({
        where: { id: action.departmentId },
        select: { id: true, name: true },
      });
      if (!department) throw validationFailed({ departmentId: ["Bitte wähle eine Abteilung."] });
      // Wie im Formular: Abteilungsleiter ändern nur Zuordnungen zu ihren eigenen Abteilungen.
      if (
        scopeOf(ctx, "members:update") !== "CLUB" &&
        !ctx.ledDepartmentIds.includes(department.id)
      )
        throw forbidden("Du kannst nur Zuordnungen zu deinen eigenen Abteilungen ändern.");
      const adding = action.kind === "department_add";
      const has = (m: BulkMember) => m.departments.some((d) => d.departmentId === department.id);
      return {
        description: adding
          ? `Abteilung „${department.name}“ zuordnen`
          : `Aus Abteilung „${department.name}“ entfernen`,
        members,
        check: (m) => {
          if (!mayUpdate(m)) return NO_RIGHT;
          if (adding && has(m)) return "ist schon in der Abteilung";
          if (!adding && !has(m)) return "ist nicht in der Abteilung";
          return null;
        },
        run: async (m) => {
          await ctx.db.$transaction(async (tx) => {
            if (adding)
              await tx.memberDepartment.create({
                data: { clubId: ctx.clubId, memberId: m.id, departmentId: department.id },
              });
            else
              await tx.memberDepartment.deleteMany({
                where: { memberId: m.id, departmentId: department.id },
              });
            await recordAudit(tx, auditActor(ctx), {
              action: "member.updated",
              entityType: "Member",
              entityId: m.id,
              summary: `Mitglied ${nameOf(m)} geändert (Sammelbearbeitung)`,
              changes: {
                departments: adding ? { to: [department.name] } : { from: [department.name] },
              },
            });
          });
        },
      };
    }

    case "status": {
      assertCan(ctx, "members:update");
      const label = MEMBER_STATUS_LABEL[action.status];
      return {
        description: `Status „${label}“ setzen`,
        members,
        check: (m) => {
          if (!mayUpdate(m)) return NO_RIGHT;
          if (m.status === action.status) return `ist schon „${label}“`;
          // Ausgetretene und Gesperrte haben keinen Zugang mehr – zurückholen nur einzeln und bewusst.
          if (m.status === "LEFT" || m.status === "BLOCKED")
            return "ausgetreten oder gesperrt – bitte einzeln ändern";
          return null;
        },
        run: async (m) => {
          await ctx.db.$transaction(async (tx) => {
            await tx.member.update({ where: { id: m.id }, data: { status: action.status } });
            await recordAudit(tx, auditActor(ctx), {
              action: "member.updated",
              entityType: "Member",
              entityId: m.id,
              summary: `Mitglied ${nameOf(m)} geändert (Sammelbearbeitung)`,
              changes: { status: { from: m.status, to: action.status } },
            });
          });
        },
      };
    }

    case "fee_type": {
      assertFinance(ctx, "finance:manage");
      const type = await ctx.db.feeType.findFirst({
        where: { id: action.feeTypeId, kind: "BASE", archivedAt: null },
        select: { id: true, name: true },
      });
      if (!type) throw validationFailed({ feeTypeId: ["Bitte wähle eine Beitragsart."] });
      const validFrom = parseCalendarDate(action.validFrom)!;
      const overlapping = new Set(
        (
          await ctx.db.memberFeeAssignment.findMany({
            where: {
              memberId: { in: members.map((m) => m.id) },
              kind: "ASSIGN",
              OR: [{ validTo: null }, { validTo: { gte: validFrom } }],
            },
            select: { memberId: true },
          })
        ).map((row) => row.memberId),
      );
      return {
        description: `Beitragsart „${type.name}“ ab ${formatCalendarDate(validFrom)} setzen`,
        members,
        check: (m) =>
          overlapping.has(m.id) ? "hat für diese Zeit schon eine feste Beitragsart" : null,
        // Der Beitragsdienst prüft und protokolliert selbst (je Mitglied eine Transaktion).
        run: (m) =>
          addAssignment(ctx, {
            memberId: m.id,
            kind: "ASSIGN",
            feeTypeId: type.id,
            validFrom: action.validFrom,
          }),
      };
    }

    case "custom_field": {
      assertCan(ctx, "members:update");
      const fields = await listActiveCustomFields(ctx.db);
      const field = fields.find((f) => f.id === action.fieldId);
      if (!field) throw validationFailed({ fieldId: ["Bitte wähle ein Feld."] });
      const normalized = normalizeCustomValue(field, action.value);
      if (!normalized.ok)
        throw validationFailed({ value: [`${field.label}: ${normalized.error}`] });
      const value = normalized.value;
      const current = (m: BulkMember) =>
        m.customFieldValues.find((v) => v.fieldId === field.id)?.value ?? null;
      return {
        description:
          value === null ? `„${field.label}“ leeren` : `„${field.label}“ auf einen Wert setzen`,
        members,
        check: (m) => {
          if (!mayUpdate(m)) return NO_RIGHT;
          if (current(m) === value) return "hat schon diesen Wert";
          return null;
        },
        run: async (m) => {
          await ctx.db.$transaction(async (tx) => {
            const changed = await writeCustomValues(
              tx,
              ctx.clubId,
              m.id,
              fields,
              new Map([[field.id, value]]),
            );
            // Wie beim Formular: nur welches Feld, ohne Inhalt (Datensparsamkeit).
            await recordAudit(tx, auditActor(ctx), {
              action: "member.updated",
              entityType: "Member",
              entityId: m.id,
              summary: `Mitglied ${nameOf(m)} geändert (Sammelbearbeitung)`,
              changes: { eigeneFelder: { to: changed } },
            });
          });
        },
      };
    }

    case "invite": {
      assertCan(ctx, "users:invite");
      const role = await assignableRole(ctx, action.roleId);
      const now = Date.now();
      // Familien teilen oft eine Adresse – je Adresse geht nur eine Einladung (die erste in der Auswahl).
      const firstWithEmail = new Map<string, string>();
      for (const m of members) {
        const email = m.email?.toLowerCase();
        if (email && !firstWithEmail.has(email)) firstWithEmail.set(email, m.id);
      }
      const takenEmails = new Set(
        (
          await ctx.db.clubMembership.findMany({
            where: { user: { email: { in: [...firstWithEmail.keys()] } } },
            select: { user: { select: { email: true } } },
          })
        ).map((row) => row.user.email.toLowerCase()),
      );
      return {
        description: `Einladung als „${role.name}“ senden`,
        members,
        check: (m) => {
          if (!can(ctx, "members:read_contact", resourceOf(m))) return NO_RIGHT;
          if (m.userId) return "hat schon ein Konto";
          if (m.status === "LEFT" || m.status === "BLOCKED") return "ausgetreten oder gesperrt";
          if (!m.email) return "keine E-Mail-Adresse";
          if (m.invitations.some((i) => i.expiresAt.getTime() > now))
            return "Einladung ist schon offen";
          const email = m.email.toLowerCase();
          if (takenEmails.has(email)) return "E-Mail-Adresse gehört schon zu einem Konto";
          if (firstWithEmail.get(email) !== m.id) return "E-Mail-Adresse doppelt in der Auswahl";
          return null;
        },
        run: async (m) => {
          await issueInvitation({
            clubId: ctx.clubId,
            email: m.email!,
            roleId: role.id,
            memberId: m.id,
            invitedByUserId: ctx.userId,
            inviterName: `${ctx.user.firstName} ${ctx.user.lastName}`,
          });
          await ctx.db.$transaction(async (tx) => {
            await recordAudit(tx, auditActor(ctx), {
              action: "invitation.created",
              entityType: "Member",
              entityId: m.id,
              summary: `Einladung als ${role.name} an ${nameOf(m)} versendet (Sammelbearbeitung)`,
              changes: { rolle: { to: role.name } },
            });
          });
        },
      };
    }
  }
}

function split(p: Plan): { apply: BulkMember[]; skipped: BulkSkip[] } {
  const apply: BulkMember[] = [];
  const skipped: BulkSkip[] = [];
  for (const m of p.members) {
    const reason = p.check(m);
    if (reason) skipped.push({ id: m.id, name: nameOf(m), reason });
    else apply.push(m);
  }
  return { apply, skipped };
}

/** Vorschau: zählt, was geändert würde, und nennt Übersprungene mit Grund. Ändert nichts. */
export async function previewBulk(ctx: TenantContext, input: unknown): Promise<BulkPreview> {
  const { selection, action } = parseInput(bulkRequestSchema, input);
  const p = await plan(ctx, selection, action);
  const { apply, skipped } = split(p);
  return { total: p.members.length, apply: apply.length, skipped, description: p.description };
}

/** Ausführen: je Mitglied eigene Transaktion und eigener Protokolleintrag; am Ende ein Sammeleintrag mit den Zahlen. */
export async function runBulk(ctx: TenantContext, input: unknown): Promise<BulkReport> {
  const { selection, action } = parseInput(bulkRequestSchema, input);
  const p = await plan(ctx, selection, action);
  const { apply, skipped } = split(p);
  const changed: BulkEntry[] = [];
  for (const m of apply) {
    try {
      await p.run(m);
      changed.push({ id: m.id, name: nameOf(m) });
    } catch (error) {
      if (!isAppError(error)) logUnexpectedError("mitglieder-sammelbearbeitung", error);
      skipped.push({
        id: m.id,
        name: nameOf(m),
        reason: isAppError(error) ? error.message : "unerwarteter Fehler",
      });
    }
  }
  await ctx.db.$transaction(async (tx) => {
    await recordAudit(tx, auditActor(ctx), {
      action: "members.bulk_action",
      entityType: "Member",
      summary: `Sammelbearbeitung: ${p.description} – ${changed.length} geändert, ${skipped.length} übersprungen`,
      changes: {
        aktion: { to: BULK_ACTION_LABEL[action.kind] },
        geaendert: { to: changed.length },
        uebersprungen: { to: skipped.length },
      },
    });
  });
  return { description: p.description, changed, skipped };
}

export interface BulkOptions {
  departments: { value: string; label: string }[];
  statuses: { value: string; label: string }[];
  feeTypes: { value: string; label: string }[];
  fields: { value: string; label: string; type: string; options: string[] }[];
  roles: { value: string; label: string; isDefault: boolean }[];
  canLabels: boolean;
  canExport: boolean;
}

/** Was die Aktionsleiste anbieten darf – leer, wo das Recht fehlt (die Prüfung macht trotzdem `plan`). */
export async function bulkOptions(ctx: TenantContext): Promise<BulkOptions> {
  const mayUpdate = can(ctx, "members:update");
  const club = scopeOf(ctx, "members:update") === "CLUB";
  const mayInvite = can(ctx, "users:invite") && can(ctx, "members:read_contact");
  const [departments, feeTypes, fields, roles] = await Promise.all([
    mayUpdate
      ? ctx.db.department.findMany({
          where: club ? {} : { id: { in: [...ctx.ledDepartmentIds] } },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : [],
    scopeOf(ctx, "finance:manage") === "CLUB"
      ? ctx.db.feeType.findMany({
          where: { kind: "BASE", archivedAt: null },
          select: { id: true, name: true },
          orderBy: [{ priority: "asc" }, { name: "asc" }],
        })
      : [],
    mayUpdate ? listActiveCustomFields(ctx.db) : [],
    mayInvite
      ? ctx.db.role.findMany({
          select: {
            id: true,
            key: true,
            name: true,
            permissions: { select: { permissionKey: true, scope: true } },
          },
          orderBy: { name: "asc" },
        })
      : [],
  ]);
  return {
    departments: departments.map((d) => ({ value: d.id, label: d.name })),
    statuses: mayUpdate
      ? BULK_STATUS_VALUES.map((s) => ({ value: s, label: MEMBER_STATUS_LABEL[s] }))
      : [],
    feeTypes: feeTypes.map((t) => ({ value: t.id, label: t.name })),
    fields: fields.map((f) => ({ value: f.id, label: f.label, type: f.type, options: f.options })),
    roles: roles
      .filter((r) => grantsCoverRole(ctx, r))
      .map((r) => ({ value: r.id, label: r.name, isDefault: r.key === "MEMBER" })),
    canLabels: canPrintContactLists(ctx),
    canExport: can(ctx, "members:export"),
  };
}
