import { clubLogoVersion } from "./club-logo";

/**
 * Mitglied werden per QR-Code – Werte, die Server und Oberfläche gemeinsam brauchen (reine Werte ohne Server-Code;
 * Formular-Schemas laufen im Browser).
 */

/** Adresse der öffentlichen Antragsseite zu einem Beitrittslink (ohne Anmeldung erreichbar). */
export const joinPath = (token: string): string => `/beitreten/${token}`;

/**
 * Logo auf der öffentlichen Beitrittsseite: eigene Adresse unter dem Beitrittslink, weil Besucher nicht angemeldet sind
 * (die normale Logo-Adresse liefert nur an Mitglieder). `null` ohne Logo – dann erscheinen die Anfangsbuchstaben.
 */
export const joinLogoUrl = (token: string, logoSha256: string | null): string | null =>
  logoSha256 ? `/api/beitreten/${token}/logo?v=${clubLogoVersion(logoSha256)}` : null;

/**
 * Entschiedene Anträge (angenommen oder abgelehnt) werden so viele Tage nach der Entscheidung gelöscht. So lange stehen
 * sie auch unter „Zuletzt entschieden“ – danach genügt das Mitglied selbst bzw. das Änderungsprotokoll (ohne Namen).
 */
export const APPLICATION_DECIDED_RETENTION_DAYS = 30;

/** Nie entschiedene Anträge werden nach so vielen Tagen gelöscht (Speicherbegrenzung – niemand wartet ein halbes Jahr). */
export const APPLICATION_PENDING_RETENTION_DAYS = 180;

/** Höchstlängen der freien Felder (dieselben Grenzen prüft die Datenbank). */
export const APPLICATION_LIMITS = { name: 80, email: 254, phone: 40, message: 1000 } as const;

/** Text des Pflicht-Kästchens – steht so im Formular und als Nachweis in der Doku. */
export const APPLICATION_CONSENT_TEXT =
  "Ich bin einverstanden, dass der Verein meine Angaben speichert, um meinen Antrag zu bearbeiten.";

/**
 * Fassung von {@link APPLICATION_CONSENT_TEXT}. Sie wird mit dem Zeitpunkt am Antrag gespeichert, damit sich auch nach einer
 * Änderung des Kästchens belegen lässt, welchem Text die Person zugestimmt hat (Art. 7 Abs. 1 DSGVO). Bei JEDER Änderung
 * des Texts eine neue Fassung vergeben. Bewusst getrennt von der Version der Plattform-Bedingungen (`TERMS_VERSION`): Das
 * Kästchen deckt nur die Bearbeitung des Antrags ab, nicht die Datenverarbeitung der Mitgliedschaft.
 */
export const APPLICATION_CONSENT_VERSION = "beitrittsantrag-2026-09";

export const INVALID_JOIN_LINK_TEXT =
  "Dieser Link ist nicht (mehr) gültig. Bitte frag im Verein nach dem aktuellen QR-Code.";

/** Höchstzahl der Anmeldungen, die ein QR-Code zulassen kann (Prüfregel `Club_join_limit_chk`). */
export const JOIN_LIMIT_MAX = 5000;

export const JOIN_LINK_FULL_TEXT =
  "Über diesen QR-Code sind schon alle Plätze vergeben. Bitte sprich den Verein direkt an.";

/** „12 von 50 Plätzen genutzt“ – Stand eines begrenzten QR-Codes. */
export interface JoinCapacity {
  /** Leer = unbegrenzt (QR-Code von vor der Begrenzung). */
  limit: number | null;
  used: number;
}

export const isJoinLinkFull = ({ limit, used }: JoinCapacity): boolean =>
  limit !== null && used >= limit;

export const APPLICATION_STATUS_LABEL = {
  PENDING: "Offen",
  ACCEPTED: "Angenommen",
  REJECTED: "Abgelehnt",
} as const;

// ---------------------------------------------------------------------------------------------
// Vollständiger Antrag (ADR-0030)
// ---------------------------------------------------------------------------------------------

/** Vereinseinstellung zum Antragsformular (in `Club.settings.joinForm`). */
export interface JoinFormSettings {
  /** Anschrift (Straße, PLZ, Ort) ist Pflicht – Standard ja. */
  addressRequired: boolean;
  /** Lastschrift schon im Antrag anbieten – Standard aus; wirkt nur, wenn die Lastschrift eingerichtet ist. */
  offerDirectDebit: boolean;
  /** Hinweistext des Vereins über dem Formular (z. B. zur Beitragsordnung), leer = keiner. */
  notice: string | null;
  /** Link zur Satzung; gesetzt = Pflicht-Bestätigung „Satzung gelesen“. */
  bylawsUrl: string | null;
}

export const JOIN_NOTICE_MAX = 1000;

const cleanText = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : null;

/** Nur http(s)-Adressen gelten als Satzungs-Link (keine `javascript:`-Links auf einer öffentlichen Seite). */
export function safeHttpUrl(value: unknown): string | null {
  const text = cleanText(value, 500);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function readJoinFormSettings(settings: unknown): JoinFormSettings {
  const raw =
    settings && typeof settings === "object"
      ? (settings as Record<string, unknown>).joinForm
      : undefined;
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    addressRequired: value.addressRequired !== false,
    offerDirectDebit: value.offerDirectDebit === true,
    notice: cleanText(value.notice, JOIN_NOTICE_MAX),
    bylawsUrl: safeHttpUrl(value.bylawsUrl),
  };
}

/** Bis zu diesem Alter (ausschließlich) braucht der Antrag eine erziehungsberechtigte Person. */
export const ADULT_AGE = 18;

/** Text der Bestätigung durch die erziehungsberechtigte Person – steht so im Formular und als Nachweis am Antrag. */
export const GUARDIAN_CONSENT_TEXT =
  "Ich bin erziehungsberechtigt und mit dem Beitritt einverstanden. Bei zwei Erziehungsberechtigten bestätige ich, dass die andere Person ebenfalls einverstanden ist.";
/** Fassung von {@link GUARDIAN_CONSENT_TEXT} – bei jeder Änderung des Texts hochzählen. */
export const GUARDIAN_CONSENT_VERSION = "erziehungsberechtigte-2026-12";

/** Fassung des Mandatstexts im Antrag – ändert sich der Wortlaut, ändert sich die Fassung. */
export const APPLICATION_MANDATE_VERSION = "beitrittsantrag-mandat-2026-12";

/**
 * Zustimmung zum Lastschriftmandat im Antrag (Wortlaut nach dem verbreiteten Muster der SEPA-Basislastschrift; der Verein
 * sollte ihn – und ob ein online erteiltes Mandat genügt – mit seiner Bank klären). Die Mandatsreferenz vergibt der Verein
 * beim Anlegen des Mandats.
 */
export function applicationMandateText(input: {
  creditorName: string;
  creditorId: string;
}): string {
  return [
    `Ich ermächtige ${input.creditorName} (Gläubiger-Identifikationsnummer ${input.creditorId}), Zahlungen von meinem Konto mittels Lastschrift einzuziehen.`,
    `Zugleich weise ich mein Kreditinstitut an, die von ${input.creditorName} auf mein Konto gezogenen Lastschriften einzulösen.`,
    "Hinweis: Ich kann innerhalb von acht Wochen, beginnend mit dem Belastungsdatum, die Erstattung des belasteten Betrages verlangen. Es gelten dabei die mit meinem Kreditinstitut vereinbarten Bedingungen.",
    "Die Mandatsreferenz teilt mir der Verein mit, wenn er meinen Antrag angenommen hat.",
  ].join(" ");
}

/** Eine erziehungsberechtigte Person, wie sie am Antrag gespeichert wird. */
export interface ApplicationGuardian {
  name: string;
  email: string | null;
  phone: string | null;
}

/** Liest die gespeicherten Erziehungsberechtigten (JSON) robust ein. */
export function readGuardians(value: unknown): ApplicationGuardian[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const raw = entry as Record<string, unknown>;
    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name) return [];
    const text = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
    return [{ name, email: text(raw.email), phone: text(raw.phone) }];
  });
}

/** Liest gespeicherte eigene Werte (JSON: Feld-ID → Wert). */
export function readApplicationCustomValues(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>))
    if (typeof raw === "string" && raw !== "") result[key] = raw;
  return result;
}
