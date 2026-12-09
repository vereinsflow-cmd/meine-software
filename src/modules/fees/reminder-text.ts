import { formatCalendarDate, formatEuroFromCents } from "@/lib/dates";

/**
 * Texte für Erinnerungen und Mahnungen (Etappe 14) – sachlich und freundlich, für E-Mail und Brief gleich. Reine
 * Funktionen, einzeln getestet.
 */

export const REMINDER_LEVEL_LABEL: Record<number, string> = {
  1: "Zahlungserinnerung",
  2: "Mahnung",
  3: "Letzte Mahnung",
};

export interface ReminderTextInput {
  level: number;
  payerName: string;
  clubName: string;
  charges: { number: string; title: string; dueDate: Date; openCents: number }[];
  /** Berechnete Mahngebühr (eigener Beitrag) – 0 = keine. */
  feeCents: number;
  /** Nummer des Gebühren-Beitrags – im Brief vor dem Vermerken gibt es sie noch nicht (dann ohne Nummer). */
  feeNumber: string | null;
  deadline: Date;
  /** IBAN des Vereinskontos (für die Überweisung), sonst kein Hinweis darauf. */
  iban: string | null;
  /** Brief: Hinweis auf den aufgedruckten GiroCode (nur wenn er gedruckt wird). */
  scanHint?: boolean;
  /** E-Mail: Adresse von „Mein Beitrag“ in der App, wo der GiroCode zum Scannen steht. */
  myFeesUrl?: string | null;
}

const groupIban = (iban: string) => iban.replace(/(.{4})/g, "$1 ").trim();

export function reminderText(input: ReminderTextInput): { subject: string; text: string } {
  const label = REMINDER_LEVEL_LABEL[input.level] ?? "Zahlungserinnerung";
  const total = input.charges.reduce((sum, c) => sum + c.openCents, 0) + input.feeCents;
  const numbers = [
    ...input.charges.map((c) => c.number),
    ...(input.feeNumber ? [input.feeNumber] : []),
  ];
  const intro =
    input.level === 1
      ? "vielleicht ist es im Alltag untergegangen: Für diese Beiträge haben wir noch keine Zahlung erhalten."
      : input.level === 2
        ? "trotz unserer Erinnerung haben wir für diese Beiträge noch keine Zahlung erhalten."
        : "für diese Beiträge haben wir trotz Erinnerung und Mahnung noch keine Zahlung erhalten. Das ist unsere letzte Mahnung.";
  const lines = [
    `Guten Tag ${input.payerName},`,
    "",
    intro,
    "",
    ...input.charges.map(
      (c) =>
        `- ${c.number}: ${c.title}, fällig am ${formatCalendarDate(c.dueDate)} – offen ${formatEuroFromCents(c.openCents)}`,
    ),
    ...(input.feeCents > 0
      ? [
          `- ${input.feeNumber ? `${input.feeNumber}: ` : ""}Mahngebühr – ${formatEuroFromCents(input.feeCents)}`,
        ]
      : []),
    "",
    `Zusammen: ${formatEuroFromCents(total)}`,
    "",
    input.iban
      ? `Bitte überweisen Sie den Betrag bis zum ${formatCalendarDate(input.deadline)} auf unser Konto ${groupIban(input.iban)} (Verwendungszweck: ${numbers.join(", ")}).`
      : `Bitte zahlen Sie den Betrag bis zum ${formatCalendarDate(input.deadline)} (Verwendungszweck: ${numbers.join(", ")}).`,
    ...(input.iban && input.scanHint
      ? ["Bequemer geht es mit dem QR-Code unten: mit der Banking-App scannen."]
      : []),
    ...(input.iban && input.myFeesUrl
      ? [
          `Mit einem Zugang zu VereinsFlow finden Sie unter „Mein Beitrag“ einen QR-Code zum Scannen mit der Banking-App: ${input.myFeesUrl}`,
        ]
      : []),
    "",
    "Haben Sie schon gezahlt? Dann ist diese Nachricht gegenstandslos. Gibt es Schwierigkeiten, sprechen Sie uns gern an – gemeinsam finden wir eine Lösung.",
    "",
    "Viele Grüße",
    input.clubName,
  ];
  return { subject: `${label}: ${numbers.join(", ")}`, text: lines.join("\n") };
}
