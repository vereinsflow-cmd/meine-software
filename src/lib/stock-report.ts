import type { Gender } from "@/generated/prisma/enums";

/**
 * Bestandsmeldung an Landessportbund/Fachverband – reine Zähl-Logik (ADR-0028).
 *
 * Altersgruppen wie in den veröffentlichten Tabellen der Bestandserhebung (bis 6, 7–14, 15–18, 19–26, 27–40, 41–60,
 * über 60). Gemeldet wird nach Geburtsjahrgang: Alter = Jahr des Stichtags − Geburtsjahr (nicht das genaue Alter
 * am Stichtag). Quellen siehe ADR-0028. Jeder Landesverband regelt Einzelheiten selbst – im Einzelfall prüfen.
 */

export const STOCK_AGE_GROUPS = [
  { key: "0-6", label: "bis 6", min: 0, max: 6 },
  { key: "7-14", label: "7–14", min: 7, max: 14 },
  { key: "15-18", label: "15–18", min: 15, max: 18 },
  { key: "19-26", label: "19–26", min: 19, max: 26 },
  { key: "27-40", label: "27–40", min: 27, max: 40 },
  { key: "41-60", label: "41–60", min: 41, max: 60 },
  { key: "61+", label: "über 60", min: 61, max: Number.POSITIVE_INFINITY },
] as const;

export type StockAgeKey = (typeof STOCK_AGE_GROUPS)[number]["key"] | "unknown";
export const STOCK_AGE_KEYS: StockAgeKey[] = [...STOCK_AGE_GROUPS.map((g) => g.key), "unknown"];
export const STOCK_AGE_LABEL: Record<StockAgeKey, string> = {
  ...(Object.fromEntries(STOCK_AGE_GROUPS.map((g) => [g.key, g.label])) as Record<
    Exclude<StockAgeKey, "unknown">,
    string
  >),
  unknown: "ohne Geburtsdatum",
};

/** Spalten der Meldung: männlich, weiblich, divers, ohne Angabe (UNSPECIFIED und nicht erfasst zusammen). */
export type StockGenderKey = "m" | "w" | "d" | "x";
export const STOCK_GENDER_KEYS: StockGenderKey[] = ["m", "w", "d", "x"];
export const STOCK_GENDER_LABEL: Record<StockGenderKey, string> = {
  m: "männlich",
  w: "weiblich",
  d: "divers",
  x: "ohne Angabe",
};

export function genderKey(gender: Gender | null): StockGenderKey {
  switch (gender) {
    case "MALE":
      return "m";
    case "FEMALE":
      return "w";
    case "DIVERSE":
      return "d";
    default:
      return "x";
  }
}

/** Altersgruppe nach Geburtsjahrgang. Geburtsjahr nach dem Stichtagsjahr (Datenfehler) zählt als „ohne Geburtsdatum“. */
export function ageGroupKey(birthDate: Date | null, cutoff: Date): StockAgeKey {
  if (!birthDate) return "unknown";
  const age = cutoff.getUTCFullYear() - birthDate.getUTCFullYear();
  if (age < 0) return "unknown";
  return STOCK_AGE_GROUPS.find((g) => age >= g.min && age <= g.max)?.key ?? "unknown";
}

/** Gilt die Mitgliedschaft am Stichtag? Eintritt am oder vor dem Stichtag, kein Austritt vor dem Stichtag. */
export function isMemberOn(
  member: { joinedAt: Date | null; leftAt: Date | null },
  cutoff: Date,
): boolean {
  if (member.joinedAt && member.joinedAt > cutoff) return false;
  if (member.leftAt && member.leftAt < cutoff) return false;
  return true;
}

export type StockMatrix = Record<StockAgeKey, Record<StockGenderKey, number>>;

export function emptyMatrix(): StockMatrix {
  return Object.fromEntries(
    STOCK_AGE_KEYS.map((age) => [age, { m: 0, w: 0, d: 0, x: 0 }]),
  ) as StockMatrix;
}

export interface StockPerson {
  birthDate: Date | null;
  gender: Gender | null;
}

export function countInto(matrix: StockMatrix, person: StockPerson, cutoff: Date): void {
  matrix[ageGroupKey(person.birthDate, cutoff)][genderKey(person.gender)] += 1;
}

export function matrixTotal(matrix: StockMatrix): number {
  return STOCK_AGE_KEYS.reduce(
    (sum, age) => sum + STOCK_GENDER_KEYS.reduce((s, g) => s + matrix[age][g], 0),
    0,
  );
}

export function genderTotal(matrix: StockMatrix, gender: StockGenderKey): number {
  return STOCK_AGE_KEYS.reduce((sum, age) => sum + matrix[age][gender], 0);
}

export function ageTotal(matrix: StockMatrix, age: StockAgeKey): number {
  return STOCK_GENDER_KEYS.reduce((sum, g) => sum + matrix[age][g], 0);
}

/** Standard-Stichtag: 1. Januar des laufenden Jahres (als `@db.Date`-Wert). */
export function defaultCutoff(today: Date): Date {
  return new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
}
