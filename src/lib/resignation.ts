import { todayCalendarDate } from "./dates";

/**
 * Austritt selbst erklären (ADR-0026): Einstellung des Vereins (in `Club.settings.resignation`) und das daraus berechnete
 * Austrittsdatum. Reine Funktionen, im Browser und auf dem Server nutzbar.
 *
 * Rechnung: frühester Tag = Tag der Erklärung (Berliner Kalendertag) plus Frist; Austrittsdatum = das nächste Ende des
 * gewählten Zeitraums ab diesem Tag (Monat, Quartal, Kalenderjahr) bzw. bei „sofort“ der früheste Tag selbst. Das
 * Austrittsdatum ist – wie `Member.leftAt` – der letzte Tag der Mitgliedschaft. Welche Frist gilt, legt die Satzung fest;
 * der Verein stellt sie hier ein.
 */

export const RESIGNATION_EFFECTIVE = ["YEAR_END", "QUARTER_END", "MONTH_END", "IMMEDIATE"] as const;
export type ResignationEffective = (typeof RESIGNATION_EFFECTIVE)[number];
export const RESIGNATION_EFFECTIVE_LABEL: Record<ResignationEffective, string> = {
  YEAR_END: "zum Ende des Kalenderjahres",
  QUARTER_END: "zum Ende des Quartals",
  MONTH_END: "zum Ende des Monats",
  IMMEDIATE: "sofort",
};

export const NOTICE_UNITS = ["WEEKS", "MONTHS"] as const;
export type NoticeUnit = (typeof NOTICE_UNITS)[number];
export const NOTICE_UNIT_LABEL: Record<NoticeUnit, string> = { WEEKS: "Wochen", MONTHS: "Monate" };

export interface ResignationSettings {
  /** Dürfen Mitglieder den Austritt in der App erklären? Standard: nein. */
  enabled: boolean;
  effective: ResignationEffective;
  /** Frist (0 = keine). */
  noticeAmount: number;
  noticeUnit: NoticeUnit;
  /** Hinweis des Vereins, z. B. Verweis auf die Satzung. */
  note: string | null;
}

export const DEFAULT_RESIGNATION: ResignationSettings = {
  enabled: false,
  effective: "YEAR_END",
  noticeAmount: 0,
  noticeUnit: "MONTHS",
  note: null,
};

export const RESIGNATION_NOTE_MAX = 1_000;
export const RESIGNATION_REASON_MAX = 500;
export const NOTICE_AMOUNT_MAX = 24;

/** Liest die Einstellung tolerant: Unbekanntes fällt auf die Vorgabe zurück, nie ein Fehler. */
export function readResignationSettings(settings: unknown): ResignationSettings {
  const raw =
    (settings as { resignation?: Record<string, unknown> } | null)?.resignation ??
    ({} as Record<string, unknown>);
  const amount = raw.noticeAmount;
  const note = typeof raw.note === "string" ? raw.note.trim().slice(0, RESIGNATION_NOTE_MAX) : "";
  return {
    enabled: raw.enabled === true,
    effective: RESIGNATION_EFFECTIVE.includes(raw.effective as ResignationEffective)
      ? (raw.effective as ResignationEffective)
      : DEFAULT_RESIGNATION.effective,
    noticeAmount:
      typeof amount === "number" && Number.isInteger(amount)
        ? Math.min(NOTICE_AMOUNT_MAX, Math.max(0, amount))
        : 0,
    noticeUnit: NOTICE_UNITS.includes(raw.noticeUnit as NoticeUnit)
      ? (raw.noticeUnit as NoticeUnit)
      : DEFAULT_RESIGNATION.noticeUnit,
    note: note || null,
  };
}

const utc = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day));

/** Monate addieren; gibt es den Tag im Zielmonat nicht (31. → Februar), gilt der letzte Tag des Monats. */
function addMonthsClamped(day: Date, months: number): Date {
  const target = utc(day.getUTCFullYear(), day.getUTCMonth() + months, 1);
  const lastDay = utc(target.getUTCFullYear(), target.getUTCMonth() + 1, 0).getUTCDate();
  return utc(target.getUTCFullYear(), target.getUTCMonth(), Math.min(day.getUTCDate(), lastDay));
}

/**
 * Austrittsdatum (UTC-Mitternacht des Kalendertags) für eine Erklärung zum Zeitpunkt `declaredAt`. Der Tag der Erklärung
 * ist der Berliner Kalendertag – eine Erklärung am 31.12. um 23:30 Uhr Berliner Zeit zählt noch zum alten Jahr.
 */
export function resignationEffectiveDate(
  declaredAt: Date,
  settings: Pick<ResignationSettings, "effective" | "noticeAmount" | "noticeUnit">,
): Date {
  const declared = todayCalendarDate(declaredAt);
  const earliest =
    settings.noticeUnit === "WEEKS"
      ? utc(
          declared.getUTCFullYear(),
          declared.getUTCMonth(),
          declared.getUTCDate() + 7 * settings.noticeAmount,
        )
      : addMonthsClamped(declared, settings.noticeAmount);
  const year = earliest.getUTCFullYear();
  const month = earliest.getUTCMonth();
  switch (settings.effective) {
    case "IMMEDIATE":
      return earliest;
    case "MONTH_END":
      return utc(year, month + 1, 0);
    case "QUARTER_END":
      return utc(year, Math.floor(month / 3) * 3 + 3, 0);
    case "YEAR_END":
      return utc(year, 12, 0);
  }
}

/** Die Regel in einem Satz, z. B. „zum Ende des Kalenderjahres mit einer Frist von 3 Monaten“. */
export function describeResignationRule(
  settings: Pick<ResignationSettings, "effective" | "noticeAmount" | "noticeUnit">,
): string {
  const base = RESIGNATION_EFFECTIVE_LABEL[settings.effective];
  if (settings.noticeAmount === 0) return `${base}, ohne Frist`;
  const unit =
    settings.noticeAmount === 1
      ? settings.noticeUnit === "WEEKS"
        ? "Woche"
        : "Monat"
      : settings.noticeUnit === "WEEKS"
        ? "Wochen"
        : "Monaten";
  return `${base} mit einer Frist von ${settings.noticeAmount} ${unit}`;
}
