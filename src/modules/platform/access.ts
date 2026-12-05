/**
 * Wer die Systemadministration benutzen darf – die reine Regel, ohne Datenbank (geladen und durchgesetzt in
 * server/platform/access.ts).
 *
 * Plattform-Administrator allein genügt nicht: Für dieses mächtigste Konto ist die Zwei-Faktor-Anmeldung seit 05.12.2026
 * Pflicht (Entscheidung von Ben, docs/SECURITY.md). Ohne sie bleibt nur die Konto-Seite {@link PLATFORM_ACCOUNT_PATH}, auf der
 * man sie einrichtet. Gesperrte und gelöschte Konten haben keinen Zugang, auch wenn das Recht noch eingetragen ist.
 */
export type PlatformAccess = "granted" | "two-factor-missing" | "denied";

export interface PlatformAccessFacts {
  isPlatformAdmin: boolean;
  disabledAt: Date | null;
  deletedAt: Date | null;
  totpEnabledAt: Date | null;
}

/** Konto-Seite der Systemadministration: Name, Passwort, Zwei-Faktor-Anmeldung, angemeldete Geräte. */
export const PLATFORM_ACCOUNT_PATH = "/system/konto";

/** Antwort einer Server Action, solange die Zwei-Faktor-Anmeldung fehlt. */
export const PLATFORM_TWO_FACTOR_REQUIRED =
  "Für die Systemadministration brauchst du die Zwei-Faktor-Anmeldung. Richte sie unter „Mein Konto“ ein.";

export function platformAccess(user: PlatformAccessFacts | null): PlatformAccess {
  if (!user?.isPlatformAdmin || user.disabledAt || user.deletedAt) return "denied";
  return user.totpEnabledAt ? "granted" : "two-factor-missing";
}
