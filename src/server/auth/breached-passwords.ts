import "server-only";
import { createHash } from "node:crypto";
import { getPasswordIssues, type PasswordContext } from "@/lib/password-policy";
import { env } from "@/server/env";

/**
 * Neue Passwörter gegen bekannte Datenlecks prüfen – über „Pwned Passwords“ von Have I Been Pwned
 * (https://haveibeenpwned.com/API/v3#PwnedPasswords, kostenlos, ohne Schlüssel).
 *
 * Datenschutz (k-Anonymität): Der Server bildet den SHA-1-Hash des Passworts und schickt nur dessen **erste 5 Zeichen**.
 * Die Antwort enthält alle bekannten Hashes mit diesem Anfang – aufgefüllt mit Scheineinträgen (`Add-Padding`), damit nicht
 * einmal die Größe der Antwort etwas verrät –, verglichen wird hier auf dem Server. Das Passwort, der vollständige Hash, die
 * E-Mail-Adresse und die IP-Adresse der Person verlassen den Server nie.
 *
 * Ist der Dienst gestört oder antwortet er nicht innerhalb von 3 Sekunden, wird das Passwort ohne diese Prüfung angenommen
 * (alle übrigen Regeln gelten weiter) und eine Warnung steht im Server-Protokoll: Niemand soll wegen eines fremden Dienstes
 * kein Passwort festlegen können. `PASSWORD_BREACH_CHECK=false` schaltet die Prüfung ab (die Tests tun das); eine eigene
 * Abfrage – etwa eine Attrappe in Tests – meldet `registerBreachedPasswordLookup(...)` an.
 */

export const BREACHED_PASSWORD_MESSAGE =
  "Dieses Passwort ist in bekannten Datenlecks aufgetaucht und gilt deshalb als unsicher. Bitte wähle ein anderes – am besten einen längeren Satz.";

const RANGE_URL = "https://api.pwnedpasswords.com/range/";
const TIMEOUT_MS = 3000;

/**
 * Wie oft ein Passwort in bekannten Datenlecks vorkommt – bekommt den SHA-1-Hash (40 Hex-Zeichen, Großbuchstaben), liefert
 * die Anzahl (0 = nicht bekannt) und wirft bei Störungen.
 */
export type BreachedPasswordLookup = (sha1Hex: string) => Promise<number>;

/** SHA-1 des Passworts als 40 Hex-Zeichen in Großbuchstaben – das Format von Pwned Passwords. */
export function passwordSha1(password: string): string {
  return createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
}

/** Abfrage bei Pwned Passwords; schickt nur die ersten 5 Zeichen des Hashs. */
export function createPwnedPasswordsLookup(
  fetchImpl: typeof fetch = fetch,
): BreachedPasswordLookup {
  return async (sha1Hex) => {
    const prefix = sha1Hex.slice(0, 5);
    const suffix = sha1Hex.slice(5);
    const response = await fetchImpl(RANGE_URL + prefix, {
      headers: { "Add-Padding": "true", "User-Agent": "VereinsFlow" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Pwned Passwords antwortete mit Status ${response.status}`);
    // Zeilen "SUFFIX:ANZAHL"; Scheineinträge der Auffüllung haben die Anzahl 0.
    for (const line of (await response.text()).split("\n")) {
      const [hashSuffix, count] = line.trim().split(":");
      if (hashSuffix?.toUpperCase() === suffix) return Number.parseInt(count ?? "", 10) || 0;
    }
    return 0;
  };
}

let lookup: BreachedPasswordLookup | null = null;
/** Ob `lookup` schon feststeht (von Hand angemeldet oder aus `PASSWORD_BREACH_CHECK` abgeleitet). */
let resolved = false;

/** Eigene Abfrage statt Pwned Passwords (bzw. `null`: keine Prüfung) – gilt bis zum nächsten Aufruf. */
export function registerBreachedPasswordLookup(next: BreachedPasswordLookup | null): void {
  lookup = next;
  resolved = true;
}

function activeLookup(): BreachedPasswordLookup | null {
  if (!resolved) {
    resolved = true;
    if (env.PASSWORD_BREACH_CHECK) lookup = createPwnedPasswordsLookup();
  }
  return lookup;
}

/** `true`: in Datenlecks bekannt · `false`: nicht bekannt · `null`: nicht geprüft (abgeschaltet oder Dienst gestört). */
export async function isBreachedPassword(password: string): Promise<boolean | null> {
  const active = activeLookup();
  if (!active) return null;
  try {
    return (await active(passwordSha1(password))) > 0;
  } catch (error) {
    // Ohne Passwort und ohne Hash im Protokoll – nur, dass und warum die Prüfung ausfiel.
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(
      `[auth] Prüfung gegen bekannte Datenlecks nicht möglich (${reason}) – das Passwort wurde ohne diese Prüfung angenommen.`,
    );
    return null;
  }
}

/**
 * Alle Regeln für ein neues Passwort: zuerst die aus `@/lib/password-policy` (Länge, leicht zu erraten, Name/E-Mail) und nur
 * wenn die erfüllt sind, die Prüfung gegen bekannte Datenlecks. Leer bedeutet: Passwort ist zulässig.
 */
export async function getNewPasswordIssues(
  password: string,
  context: PasswordContext = {},
): Promise<string[]> {
  const issues = getPasswordIssues(password, context);
  if (issues.length > 0) return issues;
  return (await isBreachedPassword(password)) ? [BREACHED_PASSWORD_MESSAGE] : [];
}
