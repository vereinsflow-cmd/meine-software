/**
 * Bankarbeitstage im SEPA-Zahlungsverkehr (TARGET2): Montag bis Freitag ohne Neujahr, Karfreitag, Ostermontag, 1. Mai,
 * 25. und 26. Dezember. Kalendertage als UTC-Mitternacht (`@db.Date`). Reine Funktionen.
 */

const DAY_MS = 86_400_000;

/** Ostersonntag (Gaußsche Osterformel, Anonymus-Algorithmus). */
export function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

export function isBusinessDay(date: Date): boolean {
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  if ((month === 0 && day === 1) || (month === 4 && day === 1)) return false;
  if (month === 11 && (day === 25 || day === 26)) return false;
  const easter = easterSunday(date.getUTCFullYear()).getTime();
  const time = date.getTime();
  return time !== easter - 2 * DAY_MS && time !== easter + DAY_MS;
}

/** Der Tag selbst, wenn er ein Bankarbeitstag ist, sonst der nächste. */
export function nextBusinessDay(date: Date): Date {
  let day = new Date(date.getTime());
  while (!isBusinessDay(day)) day = new Date(day.getTime() + DAY_MS);
  return day;
}

/** `days` Kalendertage später, dann auf den nächsten Bankarbeitstag. */
export function earliestCollection(today: Date, days: number): Date {
  return nextBusinessDay(new Date(today.getTime() + days * DAY_MS));
}
