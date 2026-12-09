/**
 * Selbstpflege mit Freigabe (ADR-0029) – reine Logik ohne Datenbank: Vereinseinstellung, Felder, Vergleich alt → neu,
 * Zustimmungstext zum Lastschriftmandat.
 */

export interface SelfServiceSettings {
  /** Telefon und Kontakt-E-Mail ohne Freigabe sofort übernehmen (Standard aus). */
  autoApplyContact: boolean;
}

export function readSelfServiceSettings(settings: unknown): SelfServiceSettings {
  const raw =
    settings && typeof settings === "object"
      ? (settings as Record<string, unknown>).selfService
      : undefined;
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { autoApplyContact: value.autoApplyContact === true };
}

/** Felder, deren Änderung ein Mitglied beantragen darf (Kontakt-E-Mail = E-Mail im Mitgliedsdatensatz, nicht die Anmeldung). */
export const CHANGE_FIELDS = ["street", "postalCode", "city", "phone", "email", "gender"] as const;
export type ChangeField = (typeof CHANGE_FIELDS)[number];

export const CHANGE_FIELD_LABEL: Record<ChangeField, string> = {
  street: "Straße und Hausnummer",
  postalCode: "PLZ",
  city: "Ort",
  phone: "Telefon",
  email: "Kontakt-E-Mail",
  gender: "Geschlecht",
};

/** Diese Felder kann der Verein ohne Freigabe übernehmen lassen (Einstellung `autoApplyContact`). */
export const AUTO_APPLY_FIELDS: readonly ChangeField[] = ["phone", "email"];

/** Ein beantragter Wechsel: alter und neuer Wert (leer = `null`). Eigene Felder mit Schlüssel `custom:<Feld-ID>`. */
export interface FieldChange {
  label: string;
  from: string | null;
  to: string | null;
}
export type ChangeSet = Record<string, FieldChange>;

/** Nur wirklich geänderte Werte (leere Texte gelten als `null`). */
export function diffValues(
  current: Record<string, string | null>,
  requested: Record<string, string | null>,
  labels: Record<string, string>,
): ChangeSet {
  const result: ChangeSet = {};
  for (const [key, raw] of Object.entries(requested)) {
    const to = raw && raw.trim() !== "" ? raw.trim() : null;
    const from = current[key] ?? null;
    if (from === to) continue;
    result[key] = { label: labels[key] ?? key, from, to };
  }
  return result;
}

/** Teilt einen Antrag in sofort Übernehmbares und Freizugebendes. */
export function splitAutoApply(
  changes: ChangeSet,
  settings: SelfServiceSettings,
): { now: ChangeSet; later: ChangeSet } {
  const now: ChangeSet = {};
  const later: ChangeSet = {};
  for (const [key, change] of Object.entries(changes)) {
    if (settings.autoApplyContact && (AUTO_APPLY_FIELDS as readonly string[]).includes(key))
      now[key] = change;
    else later[key] = change;
  }
  return { now, later };
}

/** Fassung des Zustimmungstexts – ändert sich der Wortlaut, ändert sich die Fassung (sie wird am Antrag gespeichert). */
export const MANDATE_CONSENT_VERSION = "2026-12-v1";

/**
 * Zustimmung zum neuen Lastschriftmandat (Wortlaut nach dem verbreiteten Muster für die SEPA-Basislastschrift; der Verein
 * sollte ihn im Einzelfall prüfen lassen). Die Mandatsreferenz vergibt der Verein beim Übernehmen.
 */
export function mandateConsentText(input: { creditorName: string; creditorId: string }): string {
  return [
    `Ich ermächtige ${input.creditorName} (Gläubiger-Identifikationsnummer ${input.creditorId}), Zahlungen von meinem Konto mittels Lastschrift einzuziehen.`,
    `Zugleich weise ich mein Kreditinstitut an, die von ${input.creditorName} auf mein Konto gezogenen Lastschriften einzulösen.`,
    "Hinweis: Ich kann innerhalb von acht Wochen, beginnend mit dem Belastungsdatum, die Erstattung des belasteten Betrages verlangen. Es gelten dabei die mit meinem Kreditinstitut vereinbarten Bedingungen.",
    "Die Mandatsreferenz teilt mir der Verein mit. Mein bisheriges Mandat für diesen Verein endet, sobald der Verein das neue übernimmt.",
  ].join(" ");
}

/**
 * Erledigte Anträge werden so viele Tage nach der Entscheidung gelöscht (Begründung in ADR-0029: Rückfragen des Mitglieds
 * zu „was wurde wann übernommen?“ lassen sich ein Jahr lang beantworten; die Änderung selbst steht im Mitglied).
 */
export const CHANGE_REQUEST_RETENTION_DAYS = 365;

/**
 * Ein offener Kontowechsel, den niemand entscheidet, endet nach so vielen Tagen von selbst (Datensparsamkeit, ADR-0029):
 * Der Antrag gilt als abgelehnt, die verschlüsselte IBAN wird gelöscht. Keine Rechtsfrist – ein Vierteljahr reicht für
 * übliche Rückfragen; danach soll das Mitglied den Wechsel neu stellen.
 */
export const PENDING_BANK_REQUEST_MAX_DAYS = 90;
export const PENDING_BANK_REQUEST_EXPIRED_REASON =
  "Der Antrag wurde nicht rechtzeitig bearbeitet und ist von selbst beendet. Bitte stelle den Kontowechsel bei Bedarf neu.";
