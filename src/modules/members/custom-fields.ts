import type { CustomFieldType, CustomFieldVisibility } from "@/generated/prisma/enums";
import { CUSTOM_FIELD_MAX_PER_CLUB, normalizeCustomValue } from "@/lib/custom-fields";
import { recordAudit } from "@/server/audit/audit";
import type { TenantDb, TenantTx } from "@/server/db/tenant";
import { badRequest, conflict, notFound, validationFailed } from "@/server/errors";
import { assertCan } from "@/server/permissions/policy";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { fieldOptions, type CustomFieldInput } from "./custom-field-schemas";

/**
 * Vereinseigene Mitgliederfelder (ADR-0028).
 *
 *  - Definitionen pflegt, wer die Vereinseinstellungen ändern darf (`club:update`).
 *  - Werte sieht, wer das Mitglied sehen darf (`members:read`), und ändert, wer es bearbeiten darf (`members:update`) –
 *    die Prüfung je Mitglied macht der Mitgliederdienst, der `writeCustomValues` aufruft.
 *  - Ein Feld mit Werten wird nicht gelöscht, nur archiviert (die Datenbank verhindert das harte Löschen zusätzlich).
 */

export interface CustomFieldDef {
  id: string;
  label: string;
  type: CustomFieldType;
  options: string[];
  required: boolean;
  visibility: CustomFieldVisibility;
  askOnApplication: boolean;
  sortOrder: number;
  archivedAt: Date | null;
}

const defSelect = {
  id: true,
  label: true,
  type: true,
  options: true,
  required: true,
  visibility: true,
  askOnApplication: true,
  sortOrder: true,
  archivedAt: true,
} as const;

/** Aktive Felder in Anzeigereihenfolge – für Formular, Detail, Liste, Import und Export. */
export async function listActiveCustomFields(db: TenantDb | TenantTx): Promise<CustomFieldDef[]> {
  return db.memberCustomField.findMany({
    where: { archivedAt: null },
    select: defSelect,
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
  });
}

/** Alle Felder (auch archivierte) mit Anzahl der Werte – für die Verwaltung unter Einstellungen. */
export async function listCustomFieldsForSettings(
  ctx: TenantContext,
): Promise<(CustomFieldDef & { valueCount: number })[]> {
  assertCan(ctx, "club:update");
  const rows = await ctx.db.memberCustomField.findMany({
    select: { ...defSelect, _count: { select: { values: true } } },
    orderBy: [
      { archivedAt: { sort: "asc", nulls: "first" } },
      { sortOrder: "asc" },
      { label: "asc" },
    ],
  });
  return rows.map(({ _count, ...row }) => ({ ...row, valueCount: _count.values }));
}

async function assertLabelFree(ctx: TenantContext, label: string, exceptId?: string) {
  const existing = await ctx.db.memberCustomField.findFirst({
    where: {
      label: { equals: label, mode: "insensitive" },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (existing) throw validationFailed({ label: ["Ein Feld mit diesem Namen gibt es schon."] });
}

async function loadField(ctx: TenantContext, id: string) {
  const field = await ctx.db.memberCustomField.findFirst({ where: { id }, select: defSelect });
  if (!field) throw notFound("Das Feld");
  return field;
}

export async function createCustomField(
  ctx: TenantContext,
  input: CustomFieldInput,
): Promise<{ id: string }> {
  assertCan(ctx, "club:update");
  await assertLabelFree(ctx, input.label);
  const count = await ctx.db.memberCustomField.count({ where: { archivedAt: null } });
  if (count >= CUSTOM_FIELD_MAX_PER_CLUB)
    throw conflict(`Es sind höchstens ${CUSTOM_FIELD_MAX_PER_CLUB} eigene Felder möglich.`);
  const last = await ctx.db.memberCustomField.aggregate({ _max: { sortOrder: true } });
  return ctx.db.$transaction(async (tx) => {
    const field = await tx.memberCustomField.create({
      data: {
        clubId: ctx.clubId,
        label: input.label,
        type: input.type,
        options: fieldOptions(input),
        required: input.required,
        visibility: input.visibility,
        askOnApplication: input.askOnApplication,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "member_field.created",
      entityType: "MemberCustomField",
      entityId: field.id,
      summary: `Eigenes Feld „${input.label}“ angelegt`,
    });
    return { id: field.id };
  });
}

export async function updateCustomField(
  ctx: TenantContext,
  id: string,
  input: CustomFieldInput,
): Promise<void> {
  assertCan(ctx, "club:update");
  const field = await loadField(ctx, id);
  if (input.type !== field.type)
    throw validationFailed({ type: ["Der Typ lässt sich nachträglich nicht ändern."] });
  await assertLabelFree(ctx, input.label, id);
  if (field.type === "SELECT") {
    // Gelöschte Optionen dürfen nicht mehr in Gebrauch sein – sonst wären vorhandene Werte ungültig.
    const next = fieldOptions(input);
    const removed = field.options.filter((o) => !next.includes(o));
    if (removed.length > 0) {
      const inUse = await ctx.db.memberCustomFieldValue.count({
        where: { fieldId: id, value: { in: removed } },
      });
      if (inUse > 0)
        throw validationFailed({
          optionsText: [
            `„${removed.join("“, „")}“ ist noch bei Mitgliedern eingetragen. Ändere dort zuerst den Wert.`,
          ],
        });
    }
  }
  await ctx.db.$transaction(async (tx) => {
    await tx.memberCustomField.update({
      where: { id },
      data: {
        label: input.label,
        options: fieldOptions(input),
        required: input.required,
        visibility: input.visibility,
        askOnApplication: input.askOnApplication,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "member_field.updated",
      entityType: "MemberCustomField",
      entityId: id,
      summary: `Eigenes Feld „${input.label}“ geändert`,
      changes:
        field.label !== input.label ? { label: { from: field.label, to: input.label } } : null,
    });
  });
}

export async function moveCustomField(
  ctx: TenantContext,
  id: string,
  direction: "up" | "down",
): Promise<void> {
  assertCan(ctx, "club:update");
  await loadField(ctx, id);
  const fields = await listActiveCustomFields(ctx.db);
  const index = fields.findIndex((f) => f.id === id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= fields.length) return;
  const order = [...fields];
  [order[index], order[target]] = [order[target]!, order[index]!];
  await ctx.db.$transaction(async (tx) => {
    for (const [position, field] of order.entries()) {
      if (field.sortOrder !== position)
        await tx.memberCustomField.update({
          where: { id: field.id },
          data: { sortOrder: position },
        });
    }
  });
}

export async function archiveCustomField(
  ctx: TenantContext,
  id: string,
  archived: boolean,
): Promise<void> {
  assertCan(ctx, "club:update");
  const field = await loadField(ctx, id);
  if (Boolean(field.archivedAt) === archived) return;
  if (!archived) {
    const count = await ctx.db.memberCustomField.count({ where: { archivedAt: null } });
    if (count >= CUSTOM_FIELD_MAX_PER_CLUB)
      throw conflict(`Es sind höchstens ${CUSTOM_FIELD_MAX_PER_CLUB} eigene Felder möglich.`);
  }
  await ctx.db.$transaction(async (tx) => {
    await tx.memberCustomField.update({
      where: { id },
      data: { archivedAt: archived ? new Date() : null },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: archived ? "member_field.archived" : "member_field.restored",
      entityType: "MemberCustomField",
      entityId: id,
      summary: `Eigenes Feld „${field.label}“ ${archived ? "archiviert" : "wieder aktiviert"}`,
    });
  });
}

/** Löscht ein Feld endgültig – nur, solange kein Mitglied einen Wert hat. */
export async function deleteCustomField(ctx: TenantContext, id: string): Promise<void> {
  assertCan(ctx, "club:update");
  const field = await loadField(ctx, id);
  const values = await ctx.db.memberCustomFieldValue.count({ where: { fieldId: id } });
  if (values > 0)
    throw conflict(
      "Bei Mitgliedern sind Werte eingetragen. Archiviere das Feld statt es zu löschen.",
    );
  await ctx.db.$transaction(async (tx) => {
    await tx.memberCustomField.delete({ where: { id } });
    await recordAudit(tx, auditActor(ctx), {
      action: "member_field.deleted",
      entityType: "MemberCustomField",
      entityId: id,
      summary: `Eigenes Feld „${field.label}“ gelöscht`,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Werte
// ---------------------------------------------------------------------------------------------

/** Gespeicherte Werte eines Mitglieds: Feld-ID → Wert. Die Rechteprüfung macht der Aufrufer. */
export async function readCustomValues(
  db: TenantDb | TenantTx,
  memberId: string,
): Promise<Map<string, string>> {
  const rows = await db.memberCustomFieldValue.findMany({
    where: { memberId },
    select: { fieldId: true, value: true },
  });
  return new Map(rows.map((row) => [row.fieldId, row.value]));
}

/**
 * Prüft Rohwerte gegen die aktiven Felder. Unbekannte oder archivierte Felder werden abgewiesen. Mit `requireAll`
 * (Verwaltungsformular) gilt die Pflicht-Einstellung; Felder, die gar nicht übergeben wurden, bleiben unverändert.
 *
 * Bewusst so (ADR-0028): „Pflicht“ gilt nur für das Verwaltungsformular, das immer alle Feldschlüssel sendet. Aufrufe
 * ohne den Schlüssel eines Felds (CSV-Import, Sammelbearbeitung, Selbstpflege, Dienstaufrufe ohne `custom`) prüfen die
 * Pflicht nicht – sonst könnte z. B. ein Import ohne die neue Spalte nicht mehr anlegen.
 */
export function validateCustomValues(
  fields: readonly CustomFieldDef[],
  raw: Record<string, string> | undefined,
  options: { requireAll?: boolean } = {},
): Map<string, string | null> {
  const result = new Map<string, string | null>();
  if (!raw) return result;
  const byId = new Map(fields.map((f) => [f.id, f]));
  const errors: Record<string, string[]> = {};
  for (const [fieldId, value] of Object.entries(raw)) {
    const field = byId.get(fieldId);
    if (!field) throw badRequest("Ein eigenes Feld existiert nicht (mehr).");
    const normalized = normalizeCustomValue(field, value);
    if (!normalized.ok) errors[`custom.${fieldId}`] = [`${field.label}: ${normalized.error}`];
    else result.set(fieldId, normalized.value);
  }
  if (options.requireAll) {
    for (const field of fields) {
      if (field.required && raw[field.id] !== undefined && !result.get(field.id))
        errors[`custom.${field.id}`] ??= [`Bitte fülle „${field.label}“ aus.`];
    }
  }
  if (Object.keys(errors).length > 0) throw validationFailed(errors);
  return result;
}

/**
 * Schreibt geprüfte Werte (leer = Wert löschen) und gibt die geänderten Feldnamen zurück (für das Protokoll; Inhalte
 * werden nicht protokolliert – Datensparsamkeit).
 */
export async function writeCustomValues(
  tx: TenantTx,
  clubId: string,
  memberId: string,
  fields: readonly CustomFieldDef[],
  values: Map<string, string | null>,
): Promise<string[]> {
  if (values.size === 0) return [];
  const current = await readCustomValues(tx, memberId);
  const labels = new Map(fields.map((f) => [f.id, f.label]));
  const changed: string[] = [];
  for (const [fieldId, value] of values) {
    const before = current.get(fieldId) ?? null;
    if (before === value) continue;
    changed.push(labels.get(fieldId) ?? fieldId);
    if (value === null) {
      await tx.memberCustomFieldValue.deleteMany({ where: { fieldId, memberId } });
    } else {
      await tx.memberCustomFieldValue.upsert({
        where: { clubId_fieldId_memberId: { clubId, fieldId, memberId } },
        create: { clubId, fieldId, memberId, value },
        update: { value },
      });
    }
  }
  return changed.sort();
}
