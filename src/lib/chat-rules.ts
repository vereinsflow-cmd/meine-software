/**
 * Nutzungsregeln des Chats und Gründe für Meldungen (ADR-0027) – reine Daten, auch im Browser nutzbar.
 *
 * Der Standardtext ist bewusst kurz und allgemein. Vor dem Start der Apps in den Stores rechtlich prüfen lassen.
 * Ändert sich der Text (neue Fassung) oder der Zusatz des Vereins, bestätigt jede Person die Regeln vor dem nächsten
 * Schreiben erneut.
 */
export const CHAT_RULES_VERSION = "2026-12-06";

export const CHAT_RULES: readonly string[] = [
  "Wir gehen respektvoll miteinander um.",
  "Keine Beleidigungen, keine Belästigung, keine Drohungen.",
  "Keine rechtswidrigen oder jugendgefährdenden Inhalte.",
  "Keine Daten, Fotos oder Videos anderer Personen ohne deren Erlaubnis.",
  "Keine Werbung und kein Spam.",
  "Der Verein darf Nachrichten ausblenden, die gegen diese Regeln verstoßen.",
  "Du kannst Nachrichten, die gegen die Regeln verstoßen, über „Melden“ an den Verein geben.",
];

/** Höchstlänge des Zusatzes, den ein Verein ergänzen kann. */
export const CHAT_RULES_ADDITION_MAX = 1000;

export const REPORT_REASONS = [
  "OFFENSIVE",
  "HARASSMENT",
  "INAPPROPRIATE",
  "SPAM",
  "OTHER",
] as const;
export type ReportReasonKey = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_LABEL: Record<ReportReasonKey, string> = {
  OFFENSIVE: "Beleidigend",
  HARASSMENT: "Belästigend",
  INAPPROPRIATE: "Unangemessen",
  SPAM: "Spam",
  OTHER: "Sonstiges",
};

/** Zusatz des Vereins aus `Club.settings.chatRules.addition` (tolerant gelesen). */
export function readChatRulesAddition(settings: unknown): string | null {
  const raw = (settings as { chatRules?: { addition?: unknown } } | null)?.chatRules?.addition;
  return typeof raw === "string" && raw.trim()
    ? raw.trim().slice(0, CHAT_RULES_ADDITION_MAX)
    : null;
}
