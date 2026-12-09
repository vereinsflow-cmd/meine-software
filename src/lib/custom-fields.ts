import type { CustomFieldType, CustomFieldVisibility } from "@/generated/prisma/enums";
import { formatCalendarDate, parseCalendarDate } from "@/lib/dates";

/**
 * Vereinseigene Mitgliederfelder – reine Logik (ohne Datenbank), gemeinsam für Formular, Dienst, Import und Export.
 *
 * Werte werden als Text gespeichert und vorher nach Typ normalisiert:
 *  - TEXT: getrimmt, höchstens 200 Zeichen
 *  - NUMBER: Dezimalzahl mit Punkt („12.5“); Eingabe mit Komma wird akzeptiert
 *  - DATE: „JJJJ-MM-TT“; Eingabe auch als „TT.MM.JJJJ“
 *  - BOOLEAN: „true“ / „false“; Eingabe auch „ja“/„nein“, „x“, „1“/„0“
 *  - SELECT: genau eine der gepflegten Optionen
 * Leer bedeutet „kein Wert“ (die Zeile wird gelöscht).
 */

export const CUSTOM_FIELD_TYPE_LABEL: Record<CustomFieldType, string> = {
  TEXT: "Text (einzeilig)",
  NUMBER: "Zahl",
  DATE: "Datum",
  BOOLEAN: "Ja/Nein",
  SELECT: "Auswahl",
};

export const CUSTOM_FIELD_VISIBILITY_LABEL: Record<CustomFieldVisibility, string> = {
  ADMIN_ONLY: "Nur Verwaltung",
  MEMBER_VISIBLE: "Mitglied sieht es",
  MEMBER_EDITABLE: "Mitglied darf es ändern (mit Freigabe)",
};

export const CUSTOM_FIELD_TEXT_MAX = 200;
export const CUSTOM_FIELD_MAX_PER_CLUB = 50;

export interface CustomFieldShape {
  type: CustomFieldType;
  options: readonly string[];
}

export type NormalizeResult = { ok: true; value: string | null } | { ok: false; error: string };

const pad = (n: number) => String(n).padStart(2, "0");

/** Prüft und normalisiert einen Eingabewert. `value: null` = leer (kein Wert). */
export function normalizeCustomValue(field: CustomFieldShape, raw: unknown): NormalizeResult {
  const text = raw == null ? "" : typeof raw === "string" ? raw.trim() : String(raw).trim();
  if (text === "") return { ok: true, value: null };
  switch (field.type) {
    case "TEXT":
      if (text.length > CUSTOM_FIELD_TEXT_MAX)
        return { ok: false, error: `Höchstens ${CUSTOM_FIELD_TEXT_MAX} Zeichen.` };
      return { ok: true, value: text };
    case "NUMBER": {
      const normalized = text.replace(/\s/g, "").replace(",", ".");
      if (!/^-?\d{1,12}(\.\d{1,4})?$/.test(normalized))
        return { ok: false, error: "Bitte gib eine Zahl ein (z. B. 12 oder 12,5)." };
      return { ok: true, value: String(Number(normalized)) };
    }
    case "DATE": {
      const german = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(text);
      const iso = german
        ? `${german[3]}-${pad(Number(german[2]))}-${pad(Number(german[1]))}`
        : text;
      const date = parseCalendarDate(iso);
      if (!date || date.getUTCFullYear() < 1900 || date.getUTCFullYear() > 2200)
        return { ok: false, error: "Bitte gib ein gültiges Datum ein." };
      return { ok: true, value: iso };
    }
    case "BOOLEAN": {
      const lower = text.toLowerCase();
      if (["true", "ja", "j", "x", "1", "yes"].includes(lower)) return { ok: true, value: "true" };
      if (["false", "nein", "n", "0", "no"].includes(lower)) return { ok: true, value: "false" };
      return { ok: false, error: "Bitte „Ja“ oder „Nein“ wählen." };
    }
    case "SELECT": {
      const match = field.options.find((option) => option.toLowerCase() === text.toLowerCase());
      if (!match) return { ok: false, error: "Bitte wähle einen Wert aus der Liste." };
      return { ok: true, value: match };
    }
  }
}

/** Anzeige eines gespeicherten Werts (Detail, CSV, Auskunft). */
export function formatCustomValue(type: CustomFieldType, value: string | null | undefined): string {
  if (value == null || value === "") return "";
  switch (type) {
    case "BOOLEAN":
      return value === "true" ? "Ja" : "Nein";
    case "DATE": {
      const date = parseCalendarDate(value);
      return date ? formatCalendarDate(date) : value;
    }
    case "NUMBER":
      return value.replace(".", ",");
    default:
      return value;
  }
}

/** Bereinigt die Optionsliste eines Auswahlfelds: getrimmt, ohne Leere, ohne Doppelte (Groß/klein egal). */
export function cleanOptions(options: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of options) {
    const option = raw.trim();
    if (!option || seen.has(option.toLowerCase())) continue;
    seen.add(option.toLowerCase());
    result.push(option);
  }
  return result;
}
