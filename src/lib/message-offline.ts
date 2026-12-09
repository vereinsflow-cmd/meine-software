/**
 * Rundschreiben an Mitglieder ohne Konto (ADR-0031): Auf welchem Weg erreicht eine Nachricht ein Mitglied, das kein
 * aktives Benutzerkonto hat? Reine Funktionen – der Dienst teilt damit beim Versand ein, das Formular rechnet damit die
 * Vorschau („12 per E-Mail, 5 per Brief“).
 *
 * Reihenfolge: E-Mail (wenn eingeschaltet, Adresse vorhanden und nicht abbestellt) vor Brief (wenn eingeschaltet und die
 * Anschrift vollständig ist). Wer weder E-Mail noch Anschrift hat, ist „nicht erreichbar“; wer erreichbar wäre, dessen Weg
 * aber abgeschaltet ist, wird „ausgelassen“.
 */

export type OfflineChannel = "EMAIL" | "LETTER" | "SKIPPED" | "UNREACHABLE";

export interface OfflineSwitches {
  offlineEmail: boolean;
  offlineLetters: boolean;
}

export interface OfflineContact {
  email: string | null;
  circularEmailOptOutAt: Date | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
}

const filled = (value: string | null | undefined) => (value ?? "").trim().length > 0;

/** Nutzbare E-Mail: vorhanden und Rundschreiben per E-Mail nicht abbestellt. */
export const hasUsableEmail = (contact: OfflineContact) =>
  filled(contact.email) && contact.circularEmailOptOutAt === null;

/** Vollständige Anschrift für den Brief (wie bei den Adressetiketten: Straße, PLZ und Ort). */
export const hasPostalAddress = (contact: OfflineContact) =>
  filled(contact.street) && filled(contact.postalCode) && filled(contact.city);

export function offlineChannel(contact: OfflineContact, switches: OfflineSwitches): OfflineChannel {
  const email = hasUsableEmail(contact);
  const address = hasPostalAddress(contact);
  if (switches.offlineEmail && email) return "EMAIL";
  if (switches.offlineLetters && address) return "LETTER";
  if (!email && !address) return "UNREACHABLE";
  return "SKIPPED";
}

/** Zählung der Mitglieder ohne Konto nach vorhandenen Kontaktwegen (für die Vorschau – unabhängig von den Schaltern). */
export interface OfflineReach {
  /** nutzbare E-Mail, keine vollständige Anschrift */
  emailOnly: number;
  /** nutzbare E-Mail und vollständige Anschrift */
  emailAndAddress: number;
  /** nur Anschrift (keine E-Mail oder abbestellt) */
  addressOnly: number;
  /** weder noch */
  neither: number;
}

export const EMPTY_REACH: OfflineReach = {
  emailOnly: 0,
  emailAndAddress: 0,
  addressOnly: 0,
  neither: 0,
};

export function countReach(contacts: readonly OfflineContact[]): OfflineReach {
  const reach = { ...EMPTY_REACH };
  for (const contact of contacts) {
    const email = hasUsableEmail(contact);
    const address = hasPostalAddress(contact);
    if (email && address) reach.emailAndAddress += 1;
    else if (email) reach.emailOnly += 1;
    else if (address) reach.addressOnly += 1;
    else reach.neither += 1;
  }
  return reach;
}

/** Wie viele gingen mit diesen Schaltern per E-Mail, per Brief – und wie viele nicht? (Gleiche Regel wie `offlineChannel`.) */
export function planOffline(
  reach: OfflineReach,
  switches: OfflineSwitches,
): { email: number; letter: number; skipped: number; unreachable: number } {
  const email = switches.offlineEmail ? reach.emailOnly + reach.emailAndAddress : 0;
  const letter = switches.offlineLetters
    ? reach.addressOnly + (switches.offlineEmail ? 0 : reach.emailAndAddress)
    : 0;
  const total = reach.emailOnly + reach.emailAndAddress + reach.addressOnly + reach.neither;
  return {
    email,
    letter,
    unreachable: reach.neither,
    skipped: total - email - letter - reach.neither,
  };
}

export const OFFLINE_CHANNEL_LABEL: Record<OfflineChannel, string> = {
  EMAIL: "per E-Mail",
  LETTER: "per Brief",
  SKIPPED: "ausgelassen",
  UNREACHABLE: "nicht erreichbar",
};
