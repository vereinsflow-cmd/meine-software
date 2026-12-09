import type { Prisma } from "@/generated/prisma/client";
import type { Gender } from "@/generated/prisma/enums";
import {
  CHANGE_FIELD_LABEL,
  CHANGE_FIELDS,
  MANDATE_CONSENT_VERSION,
  diffValues,
  mandateConsentText,
  readSelfServiceSettings,
  splitAutoApply,
  type ChangeSet,
  type SelfServiceSettings,
} from "@/lib/change-requests";
import { formatCustomValue, normalizeCustomValue } from "@/lib/custom-fields";
import { formatCalendarDate, todayCalendarDate } from "@/lib/dates";
import { GENDER_LABEL } from "@/lib/labels";
import { parseInput } from "@/server/action";
import { diffChanges, recordAudit } from "@/server/audit/audit";
import type { TenantTx } from "@/server/db/tenant";
import { conflict, forbidden, notFound, validationFailed } from "@/server/errors";
import { assertCan, can, scopeFilter } from "@/server/permissions/policy";
import { openSecret, sealSecret } from "@/server/security/secret-box";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { maskIban, normalizeIban } from "@/modules/bank/statement-types";
import { assertFinance, canFinance } from "@/modules/finance/access";
import { notifyUsers } from "@/modules/notifications/service";
import { insertMandate } from "@/modules/sepa/service";
import {
  bankRequestSchema,
  contactRequestSchema,
  rejectChangeRequestSchema,
} from "./change-request-schemas";
import { listActiveCustomFields, writeCustomValues } from "./custom-fields";
import { managersOf } from "./resignation";

/**
 * Mitglieder ändern eigene Daten – die Verwaltung gibt frei (ADR-0029).
 *
 *  - Kontaktdaten (Anschrift, Telefon, Kontakt-E-Mail, Geschlecht, eigene Felder „Mitglied darf ändern“): Antrag mit alt → neu.
 *    Übernehmen darf, wer das Mitglied ändern darf (`members:update` mit Reichweite) und die Werte sehen darf.
 *    Vereinseinstellung: Telefon und Kontakt-E-Mail ohne Freigabe sofort übernehmen (Standard aus).
 *  - Kontowechsel für die Lastschrift: Kontoinhaber, IBAN (verschlüsselt, nur solange offen), Zustimmung mit Wortlaut, Fassung
 *    und Zeitpunkt. Übernehmen nur mit Finanzrecht (`finance:manage`): altes Mandat widerrufen („Kontowechsel“), neues anlegen
 *    (Unterschriftsdatum = Zustimmungsdatum) – in einer Transaktion (ADR-0016: neues Konto = neues Mandat).
 *  - Vier Augen: Den eigenen Antrag entscheidet immer jemand anderes.
 */

const bankAad = (clubId: string, memberId: string) => `member-bank-change:${clubId}:${memberId}`;
const KONTOWECHSEL = "Kontowechsel";

// ---------------------------------------------------------------------------------------------
// Vereinseinstellung
// ---------------------------------------------------------------------------------------------

export async function getSelfServiceSettings(ctx: TenantContext): Promise<SelfServiceSettings> {
  assertCan(ctx, "club:update");
  const club = await ctx.db.club.findFirstOrThrow({ select: { settings: true } });
  return readSelfServiceSettings(club.settings);
}

export async function updateSelfServiceSettings(
  ctx: TenantContext,
  input: SelfServiceSettings,
): Promise<void> {
  assertCan(ctx, "club:update");
  await ctx.db.$transaction(async (tx) => {
    const club = await tx.club.findFirstOrThrow({ select: { settings: true } });
    const previous = (club.settings as Record<string, unknown> | null) ?? {};
    const before = readSelfServiceSettings(previous);
    const after: SelfServiceSettings = { autoApplyContact: input.autoApplyContact };
    await tx.club.update({
      where: { id: ctx.clubId },
      data: { settings: { ...previous, selfService: { ...after } } },
    });
    const changes = diffChanges({ ...before }, { ...after });
    if (changes)
      await recordAudit(tx, auditActor(ctx), {
        action: "club.self_service_settings_updated",
        entityType: "Club",
        entityId: ctx.clubId,
        summary: after.autoApplyContact
          ? "Telefon und Kontakt-E-Mail der Mitglieder werden ohne Freigabe übernommen"
          : "Änderungen der Mitglieder an Telefon und Kontakt-E-Mail brauchen eine Freigabe",
        changes,
      });
  });
}

// ---------------------------------------------------------------------------------------------
// Mitglied: eigene Daten und Anträge
// ---------------------------------------------------------------------------------------------

export interface ChangeRequestView {
  id: string;
  kind: "CONTACT" | "BANK";
  status: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN";
  changes: ChangeSet;
  accountHolder: string | null;
  ibanMasked: string | null;
  createdAt: Date;
  decidedAt: Date | null;
  rejectionReason: string | null;
}

const viewSelect = {
  id: true,
  kind: true,
  status: true,
  changes: true,
  accountHolder: true,
  ibanMasked: true,
  createdAt: true,
  decidedAt: true,
  rejectionReason: true,
} satisfies Prisma.MemberChangeRequestSelect;

const toView = (row: Prisma.MemberChangeRequestGetPayload<{ select: typeof viewSelect }>) => ({
  ...row,
  changes: (row.changes as ChangeSet | null) ?? {},
});

export interface MyMemberData {
  memberName: string;
  values: Record<(typeof CHANGE_FIELDS)[number], string | null>;
  /** Eigene Felder, die das Mitglied sieht; `editable` = darf eine Änderung beantragen. */
  customFields: {
    id: string;
    label: string;
    type: string;
    options: string[];
    value: string | null;
    display: string;
    editable: boolean;
  }[];
  pendingContact: ChangeRequestView | null;
  pendingBank: ChangeRequestView | null;
  /** Zuletzt entschiedene Anträge (höchstens 5). */
  recent: ChangeRequestView[];
  /** Kontowechsel nur, wenn der Verein Lastschrift nutzt (Gläubiger-ID eingerichtet). */
  bank: {
    consentText: string;
    currentMandate: { reference: string; ibanMasked: string } | null;
  } | null;
}

/** Werte der eigenen Mitgliedsdaten im Antragsformat (Geschlecht als Schlüssel, leer = `null`). */
function currentValues(member: {
  street: string | null;
  postalCode: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  gender: Gender | null;
}): MyMemberData["values"] {
  return {
    street: member.street,
    postalCode: member.postalCode,
    city: member.city,
    phone: member.phone,
    email: member.email,
    gender: member.gender,
  };
}

const memberSelect = {
  id: true,
  firstName: true,
  lastName: true,
  street: true,
  postalCode: true,
  city: true,
  phone: true,
  email: true,
  gender: true,
  userId: true,
  departments: { select: { departmentId: true } },
} satisfies Prisma.MemberSelect;

async function sepaCreditor(db: TenantContext["db"] | TenantTx) {
  const settings = await db.financeSettings.findFirst({
    select: { sepaCreditorId: true, sepaCreditorName: true },
  });
  return settings?.sepaCreditorId && settings.sepaCreditorName
    ? { creditorId: settings.sepaCreditorId, creditorName: settings.sepaCreditorName }
    : null;
}

/** „Meine Mitgliedsdaten“ – nur das eigene Mitglied; `null` ohne verknüpftes Mitglied. */
export async function getMyMemberData(ctx: TenantContext): Promise<MyMemberData | null> {
  if (!ctx.memberId) return null;
  const memberId = ctx.memberId;
  const [member, fields, values, requests, creditor, mandate] = await Promise.all([
    ctx.db.member.findFirst({
      where: { id: memberId, deletedAt: null, archivedAt: null },
      select: memberSelect,
    }),
    listActiveCustomFields(ctx.db),
    ctx.db.memberCustomFieldValue.findMany({
      where: { memberId },
      select: { fieldId: true, value: true },
    }),
    ctx.db.memberChangeRequest.findMany({
      where: { memberId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: viewSelect,
    }),
    sepaCreditor(ctx.db),
    ctx.db.sepaMandate.findFirst({
      where: { memberId, status: "ACTIVE" },
      select: { reference: true, ibanMasked: true },
    }),
  ]);
  if (!member) return null;
  const valueOf = new Map(values.map((v) => [v.fieldId, v.value]));
  const views = requests.map(toView);
  return {
    memberName: `${member.firstName} ${member.lastName}`,
    values: currentValues(member),
    customFields: fields
      .filter((f) => f.visibility !== "ADMIN_ONLY")
      .map((f) => ({
        id: f.id,
        label: f.label,
        type: f.type,
        options: f.options,
        value: valueOf.get(f.id) ?? null,
        display: formatCustomValue(f.type, valueOf.get(f.id)) || "–",
        editable: f.visibility === "MEMBER_EDITABLE",
      })),
    pendingContact: views.find((r) => r.kind === "CONTACT" && r.status === "PENDING") ?? null,
    pendingBank: views.find((r) => r.kind === "BANK" && r.status === "PENDING") ?? null,
    recent: views.filter((r) => r.status !== "PENDING").slice(0, 5),
    bank: creditor ? { consentText: mandateConsentText(creditor), currentMandate: mandate } : null,
  };
}

/** Lesbarer Wert für alt → neu (Geschlecht ausgeschrieben). */
function displayValue(key: string, value: string | null): string | null {
  if (value === null) return null;
  if (key === "gender") return GENDER_LABEL[value as Gender] ?? value;
  return value;
}

export interface ContactRequestResult {
  /** Sofort übernommene Felder (Vereinseinstellung). */
  applied: string[];
  /** Felder, die auf Freigabe warten. */
  pending: string[];
}

export async function requestContactChange(
  ctx: TenantContext,
  input: unknown,
): Promise<ContactRequestResult> {
  const data = parseInput(contactRequestSchema, input);
  if (!ctx.memberId) throw notFound("Dein Mitglied");
  const memberId = ctx.memberId;
  return ctx.db.$transaction(async (tx) => {
    const member = await tx.member.findFirst({
      where: { id: memberId, deletedAt: null, archivedAt: null },
      select: memberSelect,
    });
    if (!member) throw notFound("Dein Mitglied");
    const club = await tx.club.findFirstOrThrow({ select: { settings: true } });
    const settings = readSelfServiceSettings(club.settings);

    // Eigene Felder: nur „Mitglied darf ändern“; Werte wie im Formular geprüft.
    const fields = (await listActiveCustomFields(tx)).filter(
      (f) => f.visibility === "MEMBER_EDITABLE",
    );
    const currentCustom = new Map(
      (
        await tx.memberCustomFieldValue.findMany({
          where: { memberId, fieldId: { in: fields.map((f) => f.id) } },
          select: { fieldId: true, value: true },
        })
      ).map((v) => [v.fieldId, v.value]),
    );
    const requestedCustom: Record<string, string | null> = {};
    const customLabels: Record<string, string> = {};
    const errors: Record<string, string[]> = {};
    for (const [fieldId, raw] of Object.entries(data.custom ?? {})) {
      const field = fields.find((f) => f.id === fieldId);
      if (!field) continue; // nicht änderbare Felder werden still ignoriert
      const normalized = normalizeCustomValue(field, raw);
      if (!normalized.ok) errors[`custom.${fieldId}`] = [`${field.label}: ${normalized.error}`];
      else {
        requestedCustom[`custom:${fieldId}`] = normalized.value;
        customLabels[`custom:${fieldId}`] = field.label;
      }
    }
    if (Object.keys(errors).length > 0) throw validationFailed(errors);

    const base = diffValues(
      currentValues(member),
      {
        street: data.street ?? null,
        postalCode: data.postalCode ?? null,
        city: data.city ?? null,
        phone: data.phone ?? null,
        email: data.email ?? null,
        gender: data.gender ?? null,
      },
      CHANGE_FIELD_LABEL,
    );
    const custom = diffValues(
      Object.fromEntries(
        fields.map((f) => [`custom:${f.id}`, currentCustom.get(f.id) ?? null] as const),
      ),
      requestedCustom,
      customLabels,
    );
    const all: ChangeSet = { ...base, ...custom };
    if (Object.keys(all).length === 0)
      throw validationFailed({ _form: ["Du hast nichts geändert."] });

    const { now, later } = splitAutoApply(all, settings);
    const name = `${member.firstName} ${member.lastName}`;
    if (Object.keys(now).length > 0) {
      await tx.member.update({
        where: { id: memberId },
        data: Object.fromEntries(
          Object.entries(now).map(([key, change]) => [key, change.to]),
        ) as Prisma.MemberUpdateInput,
      });
      await recordAudit(tx, auditActor(ctx), {
        action: "member.self_updated",
        entityType: "Member",
        entityId: memberId,
        summary: `${name} hat eigene Kontaktdaten geändert (ohne Freigabe, Vereinseinstellung)`,
        // Wie beim Formular: Kontaktdaten nur als „geändert“, ohne Werte.
        changes: { felder: { to: Object.values(now).map((c) => c.label) } },
      });
    }
    if (Object.keys(later).length > 0) {
      const open = await tx.memberChangeRequest.findFirst({
        where: { memberId, kind: "CONTACT", status: "PENDING" },
        select: { id: true },
      });
      if (open)
        throw conflict(
          "Du hast schon einen offenen Antrag. Nimm ihn zurück, wenn du ihn ändern möchtest.",
        );
      // Werte lesbar speichern (Geschlecht als Schlüssel, damit es sich übernehmen lässt).
      const created = await tx.memberChangeRequest.create({
        data: {
          clubId: ctx.clubId,
          memberId,
          kind: "CONTACT",
          changes: later as unknown as Prisma.InputJsonValue,
          requestedById: ctx.userId,
        },
        select: { id: true },
      });
      await recordAudit(tx, auditActor(ctx), {
        action: "member.change_requested",
        entityType: "Member",
        entityId: memberId,
        summary: `${name} hat eine Änderung der eigenen Daten beantragt`,
        changes: { felder: { to: Object.values(later).map((c) => c.label) } },
      });
      await notifyUsers(tx, ctx.clubId, {
        userIds: (await managersOf(tx, memberId)).filter((id) => id !== ctx.userId),
        type: "SYSTEM",
        title: `Änderungsantrag von ${name}`.slice(0, 200),
        body: `Neue Angaben: ${Object.values(later)
          .map((c) => c.label)
          .join(", ")}. Bitte prüfen und übernehmen oder ablehnen.`,
        linkUrl: `/mitglieder/aenderungen#antrag-${created.id}`,
        email: true,
        push: false,
      });
    }
    return {
      applied: Object.values(now).map((c) => c.label),
      pending: Object.values(later).map((c) => c.label),
    };
  });
}

/** Benutzer mit Finanzrecht im ganzen Verein (übernehmen Kontowechsel). */
async function financeManagers(tx: TenantTx): Promise<string[]> {
  const rows = await tx.clubMembership.findMany({
    where: {
      status: "ACTIVE",
      user: { disabledAt: null, deletedAt: null },
      role: { permissions: { some: { permissionKey: "finance:manage", scope: "CLUB" } } },
    },
    select: { userId: true },
  });
  return rows.map((r) => r.userId);
}

export async function requestBankChange(
  ctx: TenantContext,
  input: unknown,
  now: Date = new Date(),
): Promise<void> {
  const data = parseInput(bankRequestSchema, input);
  if (!ctx.memberId) throw notFound("Dein Mitglied");
  const memberId = ctx.memberId;
  const iban = normalizeIban(data.iban)!;
  await ctx.db.$transaction(async (tx) => {
    const creditor = await sepaCreditor(tx);
    if (!creditor) throw forbidden("Dein Verein nutzt keine Lastschrift.");
    const member = await tx.member.findFirst({
      where: { id: memberId, deletedAt: null, archivedAt: null },
      select: { firstName: true, lastName: true },
    });
    if (!member) throw notFound("Dein Mitglied");
    const open = await tx.memberChangeRequest.findFirst({
      where: { memberId, kind: "BANK", status: "PENDING" },
      select: { id: true },
    });
    if (open)
      throw conflict(
        "Du hast schon einen offenen Kontowechsel. Nimm ihn zurück, wenn du ihn ändern möchtest.",
      );
    const created = await tx.memberChangeRequest.create({
      data: {
        clubId: ctx.clubId,
        memberId,
        kind: "BANK",
        accountHolder: data.accountHolder,
        ibanEncrypted: sealSecret(iban, bankAad(ctx.clubId, memberId)),
        ibanMasked: maskIban(iban),
        consentText: mandateConsentText(creditor),
        consentVersion: MANDATE_CONSENT_VERSION,
        consentedAt: now,
        requestedById: ctx.userId,
      },
      select: { id: true },
    });
    const name = `${member.firstName} ${member.lastName}`;
    // Nie die IBAN im Klartext protokollieren – nur maskiert.
    await recordAudit(tx, auditActor(ctx), {
      action: "member.bank_change_requested",
      entityType: "Member",
      entityId: memberId,
      summary: `${name} hat einen Kontowechsel für die Lastschrift beantragt (${maskIban(iban)})`,
    });
    await notifyUsers(tx, ctx.clubId, {
      userIds: (await financeManagers(tx)).filter((id) => id !== ctx.userId),
      type: "SYSTEM",
      title: `Kontowechsel von ${name}`.slice(0, 200),
      body: "Neue Bankverbindung für die Lastschrift. Bitte prüfen und übernehmen oder ablehnen.",
      linkUrl: `/mitglieder/aenderungen#antrag-${created.id}`,
      email: true,
      push: false,
    });
  });
}

export async function withdrawChangeRequest(ctx: TenantContext, id: string): Promise<void> {
  if (!ctx.memberId) throw notFound("Der Antrag");
  const memberId = ctx.memberId;
  await ctx.db.$transaction(async (tx) => {
    const result = await tx.memberChangeRequest.updateMany({
      where: { id, memberId, status: "PENDING" },
      data: {
        status: "WITHDRAWN",
        decidedAt: new Date(),
        decidedById: ctx.userId,
        ibanEncrypted: null,
      },
    });
    if (result.count === 0) throw notFound("Der offene Antrag");
    await recordAudit(tx, auditActor(ctx), {
      action: "member.change_withdrawn",
      entityType: "Member",
      entityId: memberId,
      summary: "Änderungsantrag zurückgenommen",
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Verwaltung
// ---------------------------------------------------------------------------------------------

const updateScope = (ctx: TenantContext) =>
  scopeFilter<Prisma.MemberWhereInput>(ctx, "members:update", {
    department: (ids) => ({ departments: { some: { departmentId: { in: [...ids] } } } }),
    own: (holder) => ({ id: holder.memberId ?? "kein-mitglied" }),
  });

/** Wer Änderungsanträge sieht: Mitglieder ändern (Kontaktdaten) oder Finanzen verwalten (Kontowechsel). */
export function canHandleChangeRequests(ctx: TenantContext): boolean {
  return can(ctx, "members:update") || canFinance(ctx, "finance:manage");
}

/** Offene Anträge, die man entscheiden darf (eigene nie). */
function pendingWhere(ctx: TenantContext): Prisma.MemberChangeRequestWhereInput {
  const kinds: Prisma.MemberChangeRequestWhereInput[] = [];
  if (can(ctx, "members:update"))
    kinds.push({ kind: "CONTACT", member: { deletedAt: null, ...(updateScope(ctx) ?? {}) } });
  if (canFinance(ctx, "finance:manage")) kinds.push({ kind: "BANK", member: { deletedAt: null } });
  return {
    status: "PENDING",
    memberId: ctx.memberId ? { not: ctx.memberId } : undefined,
    OR: kinds.length > 0 ? kinds : [{ id: "keiner" }],
  };
}

export async function countPendingChangeRequests(ctx: TenantContext): Promise<number> {
  if (!canHandleChangeRequests(ctx)) return 0;
  return ctx.db.memberChangeRequest.count({ where: pendingWhere(ctx) });
}

export interface PendingChangeRequest extends ChangeRequestView {
  memberId: string;
  memberName: string;
  /** Beim Kontowechsel: das bisher geltende Mandat. */
  currentMandate: { reference: string; ibanMasked: string } | null;
  consentVersion: string | null;
  consentedAt: Date | null;
}

const resourceOf = (m: { id: string; departments: { departmentId: string }[] }) => ({
  departmentIds: m.departments.map((d) => d.departmentId),
  ownerMemberId: m.id,
});

export async function listPendingChangeRequests(
  ctx: TenantContext,
): Promise<PendingChangeRequest[]> {
  if (!canHandleChangeRequests(ctx)) throw forbidden();
  const rows = await ctx.db.memberChangeRequest.findMany({
    where: pendingWhere(ctx),
    orderBy: { createdAt: "asc" },
    select: {
      ...viewSelect,
      consentVersion: true,
      consentedAt: true,
      member: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          departments: { select: { departmentId: true } },
          sepaMandates: {
            where: { status: "ACTIVE" },
            select: { reference: true, ibanMasked: true },
            take: 1,
          },
        },
      },
    },
  });
  return rows.map(({ member, consentVersion, consentedAt, ...row }) => {
    const resource = resourceOf(member);
    const contact = can(ctx, "members:read_contact", resource);
    const sensitive = can(ctx, "members:read_private", resource);
    const view = toView(row);
    // Werte nur zeigen, wenn man sie am Mitglied auch sehen dürfte.
    const changes: ChangeSet = Object.fromEntries(
      Object.entries(view.changes).map(([key, change]) => {
        const visible = key === "gender" ? sensitive : key.startsWith("custom:") || contact;
        return [
          key,
          visible
            ? {
                ...change,
                from: displayValue(key, change.from),
                to: displayValue(key, change.to),
              }
            : { ...change, from: "(verborgen)", to: "(verborgen)" },
        ];
      }),
    );
    return {
      ...view,
      changes,
      memberId: member.id,
      memberName: `${member.firstName} ${member.lastName}`,
      currentMandate: member.sepaMandates[0] ?? null,
      consentVersion,
      consentedAt,
    };
  });
}

async function loadForDecision(ctx: TenantContext, id: string) {
  const row = await ctx.db.memberChangeRequest.findFirst({
    where: { id, status: "PENDING" },
    select: {
      id: true,
      kind: true,
      changes: true,
      accountHolder: true,
      ibanEncrypted: true,
      ibanMasked: true,
      consentedAt: true,
      memberId: true,
      member: { select: { ...memberSelect, deletedAt: true } },
    },
  });
  if (!row || row.member.deletedAt) throw notFound("Der Antrag");
  if (row.kind === "BANK") {
    if (!canFinance(ctx, "finance:manage")) throw notFound("Der Antrag");
  } else {
    if (!can(ctx, "members:read", resourceOf(row.member))) throw notFound("Der Antrag");
    if (!can(ctx, "members:update", resourceOf(row.member))) throw forbidden();
  }
  // Vier Augen: den eigenen Antrag entscheidet jemand anderes.
  if (row.memberId === ctx.memberId) throw forbidden();
  return row;
}

export async function approveChangeRequest(ctx: TenantContext, id: string): Promise<void> {
  const row = await loadForDecision(ctx, id);
  const name = `${row.member.firstName} ${row.member.lastName}`;

  if (row.kind === "CONTACT") {
    const changes = (row.changes as ChangeSet | null) ?? {};
    const resource = resourceOf(row.member);
    const keys = Object.keys(changes);
    if (keys.some((k) => !k.startsWith("custom:")) && !can(ctx, "members:read_contact", resource))
      throw forbidden("Für Kontaktdaten fehlt dir das Recht, sie zu sehen.");
    if (keys.includes("gender") && !can(ctx, "members:read_private", resource))
      throw forbidden("Das Geschlecht übernimmt, wer sensible Angaben sehen darf.");
    const fields = await listActiveCustomFields(ctx.db);
    const base: Record<string, string | null> = {};
    const custom = new Map<string, string | null>();
    const applied: string[] = [];
    for (const [key, change] of Object.entries(changes)) {
      if (key.startsWith("custom:")) {
        const field = fields.find((f) => f.id === key.slice("custom:".length));
        // Gegen die aktuelle Definition prüfen: Inzwischen archivierte, nicht mehr änderbare Felder oder
        // Werte, die nicht mehr passen (z. B. entfernte Auswahl-Option), bleiben außen vor.
        if (!field || field.visibility !== "MEMBER_EDITABLE") continue;
        const normalized = normalizeCustomValue(field, change.to);
        if (!normalized.ok) continue;
        custom.set(field.id, normalized.value);
        applied.push(change.label);
      } else if ((CHANGE_FIELDS as readonly string[]).includes(key)) {
        base[key] = change.to;
        applied.push(change.label);
      }
    }
    await ctx.db.$transaction(async (tx) => {
      const result = await tx.memberChangeRequest.updateMany({
        where: { id: row.id, status: "PENDING" },
        data: { status: "APPROVED", decidedAt: new Date(), decidedById: ctx.userId },
      });
      if (result.count === 0) throw conflict("Der Antrag wurde gerade schon bearbeitet.");
      if (Object.keys(base).length > 0)
        await tx.member.update({
          where: { id: row.memberId },
          data: base as Prisma.MemberUpdateInput,
        });
      await writeCustomValues(tx, ctx.clubId, row.memberId, fields, custom);
      await recordAudit(tx, auditActor(ctx), {
        action: "member.change_approved",
        entityType: "Member",
        entityId: row.memberId,
        summary: `Änderungsantrag von ${name} übernommen`,
        // Datensparsamkeit wie beim Formular: welche Felder, nicht die Werte.
        changes: { felder: { to: applied } },
      });
      if (row.member.userId)
        await notifyUsers(tx, ctx.clubId, {
          userIds: [row.member.userId],
          type: "SYSTEM",
          title: "Deine Änderung wurde übernommen",
          body:
            applied.length > 0
              ? `Der Verein hat deine neuen Angaben übernommen: ${applied.join(", ")}.`
              : "Dein Antrag ist erledigt. Die beantragten Felder können inzwischen nicht mehr geändert werden.",
          linkUrl: "/profil/daten",
          email: true,
          push: false,
        });
    });
    return;
  }

  // Kontowechsel: altes Mandat widerrufen, neues anlegen – alles oder nichts.
  assertFinance(ctx, "finance:manage");
  if (!row.ibanEncrypted || !row.accountHolder || !row.consentedAt)
    throw conflict("Der Antrag ist unvollständig.");
  const iban = openSecret(row.ibanEncrypted, bankAad(ctx.clubId, row.memberId));
  if (!iban) throw conflict("Die neue Bankverbindung lässt sich nicht lesen.");
  await ctx.db.$transaction(async (tx) => {
    const claimed = await tx.memberChangeRequest.updateMany({
      where: { id: row.id, status: "PENDING" },
      data: {
        status: "APPROVED",
        decidedAt: new Date(),
        decidedById: ctx.userId,
        ibanEncrypted: null,
      },
    });
    if (claimed.count === 0) throw conflict("Der Antrag wurde gerade schon bearbeitet.");
    const active = await tx.sepaMandate.findMany({
      where: { memberId: row.memberId, status: "ACTIVE" },
      select: { id: true, reference: true },
    });
    for (const mandate of active) {
      await tx.sepaMandate.update({
        where: { id: mandate.id },
        data: {
          status: "REVOKED",
          revokedAt: new Date(),
          revokedReason: KONTOWECHSEL,
          revokedById: ctx.userId,
        },
      });
      await recordAudit(tx, auditActor(ctx), {
        action: "finance.mandate_revoked",
        entityType: "SepaMandate",
        entityId: mandate.id,
        summary: `Lastschriftmandat ${mandate.reference} widerrufen: ${KONTOWECHSEL}`,
      });
    }
    const created = await insertMandate(tx, ctx, {
      member: row.member,
      signedOn: todayCalendarDate(row.consentedAt!),
      accountHolder: row.accountHolder!,
      iban,
      summarySuffix: " – Kontowechsel aus Änderungsantrag",
    });
    await tx.memberChangeRequest.update({
      where: { id: row.id },
      data: { mandateId: created.id },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "member.bank_change_approved",
      entityType: "Member",
      entityId: row.memberId,
      summary: `Kontowechsel von ${name} übernommen: neues Mandat ${created.reference} (${row.ibanMasked})`,
    });
    if (row.member.userId)
      await notifyUsers(tx, ctx.clubId, {
        userIds: [row.member.userId],
        type: "SYSTEM",
        title: "Kontowechsel übernommen",
        body: `Der Verein zieht künftig von deinem neuen Konto (${row.ibanMasked}) ein. Neue Mandatsreferenz: ${created.reference}, gültig ab ${formatCalendarDate(todayCalendarDate(row.consentedAt!))}.`,
        linkUrl: "/profil/daten",
        email: true,
        push: false,
      });
  });
}

export async function rejectChangeRequest(ctx: TenantContext, input: unknown): Promise<void> {
  const data = parseInput(rejectChangeRequestSchema, input);
  const row = await loadForDecision(ctx, data.id);
  if (row.kind === "BANK") assertFinance(ctx, "finance:manage");
  const name = `${row.member.firstName} ${row.member.lastName}`;
  const what = row.kind === "BANK" ? "Kontowechsel" : "Änderungsantrag";
  await ctx.db.$transaction(async (tx) => {
    const result = await tx.memberChangeRequest.updateMany({
      where: { id: row.id, status: "PENDING" },
      data: {
        status: "REJECTED",
        decidedAt: new Date(),
        decidedById: ctx.userId,
        rejectionReason: data.reason,
        ibanEncrypted: null,
      },
    });
    if (result.count === 0) throw conflict("Der Antrag wurde gerade schon bearbeitet.");
    await recordAudit(tx, auditActor(ctx), {
      action: "member.change_rejected",
      entityType: "Member",
      entityId: row.memberId,
      summary: `${what} von ${name} abgelehnt`,
    });
    if (row.member.userId)
      await notifyUsers(tx, ctx.clubId, {
        userIds: [row.member.userId],
        type: "SYSTEM",
        title: `${what} abgelehnt`,
        body: `Der Verein hat deinen Antrag abgelehnt. Begründung: ${data.reason}`,
        linkUrl: "/profil/daten",
        email: true,
        push: false,
      });
  });
}
