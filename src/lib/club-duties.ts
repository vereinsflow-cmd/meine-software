/**
 * Ämter mit Amtszeit und wiederkehrende Vereinspflichten (ADR-0027) – reine Hilfen ohne Server-Code.
 *
 * Bewusst ohne Fristen oder Rechtsangaben: Die Vorschläge sind nur Titel, die Frist setzt der Verein selbst.
 */

/** Vorschläge für das Feld „Amt“ (freier Text bleibt möglich). */
export const OFFICE_SUGGESTIONS = [
  "Vorsitz",
  "Stellvertretender Vorsitz",
  "Kassenwart",
  "Schriftführung",
  "Jugendwart",
  "Kassenprüfung",
] as const;

/** So viele Tage vor dem Ende der Amtszeit erinnern Hinweis und Benachrichtigung. */
export const OFFICE_REMINDER_DAYS = 90;

/** So viele Tage nach dem Ende der Amtszeit zeigt das Dashboard das abgelaufene Amt noch an (danach nur in der Ämterliste). */
export const OFFICE_EXPIRED_VISIBLE_DAYS = 30;

/** So viele Tage vor der Frist einer Aufgabe erinnert die Benachrichtigung die zuständige Person. */
export const TASK_DUE_REMINDER_DAYS = 7;

export const TASK_RECURRENCES = ["MONTHLY", "QUARTERLY", "HALF_YEARLY", "YEARLY"] as const;
export type TaskRecurrenceKey = (typeof TASK_RECURRENCES)[number];

export const TASK_RECURRENCE_LABEL: Record<TaskRecurrenceKey, string> = {
  MONTHLY: "Jeden Monat",
  QUARTERLY: "Jedes Vierteljahr",
  HALF_YEARLY: "Jedes halbe Jahr",
  YEARLY: "Jedes Jahr",
};

const MONTHS: Record<TaskRecurrenceKey, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
};

/**
 * Frist der nächsten Aufgabe einer Wiederholung (Kalendertag, UTC-Mitternacht). Gibt es den Tag im Zielmonat nicht
 * (31. → Februar), gilt der letzte Tag des Monats.
 */
export function nextDueDate(due: Date, recurrence: TaskRecurrenceKey): Date {
  const months = MONTHS[recurrence];
  const year = due.getUTCFullYear();
  const month = due.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(due.getUTCDate(), lastDay)));
}

/** Vorlagen für wiederkehrende Vereinspflichten – nur Titel und Vorschlag für die Wiederholung, keine Fristen. */
export const TASK_TEMPLATES: readonly { title: string; recurrence: TaskRecurrenceKey }[] = [
  { title: "Kassenprüfung vorbereiten", recurrence: "YEARLY" },
  { title: "Bestandsmeldung an den Verband", recurrence: "YEARLY" },
  { title: "Freistellungsbescheid prüfen", recurrence: "YEARLY" },
  { title: "Versicherungen prüfen", recurrence: "YEARLY" },
  { title: "Mitgliederversammlung einladen", recurrence: "YEARLY" },
  { title: "Vorstandsänderung beim Vereinsregister anmelden", recurrence: "YEARLY" },
];

const DAY = 86_400_000;

/** Tage von `today` bis `end` (beide Kalendertage); negativ = vorbei. */
export const daysUntil = (end: Date, today: Date): number =>
  Math.round((end.getTime() - today.getTime()) / DAY);

/** Endet die Amtszeit bald (innerhalb von {@link OFFICE_REMINDER_DAYS} Tagen, auch heute) oder ist sie schon abgelaufen? */
export function officeTermState(
  termEndsOn: Date | null,
  today: Date,
): "none" | "running" | "ending" | "ended" {
  if (!termEndsOn) return "none";
  const days = daysUntil(termEndsOn, today);
  if (days < 0) return "ended";
  return days <= OFFICE_REMINDER_DAYS ? "ending" : "running";
}
