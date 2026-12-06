import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BREACHED_PASSWORD_MESSAGE,
  createPwnedPasswordsLookup,
  getNewPasswordIssues,
  isBreachedPassword,
  passwordSha1,
  registerBreachedPasswordLookup,
} from "@/server/auth/breached-passwords";

// SHA-1 von "password" – das bekannteste Beispiel aus der Dokumentation von Pwned Passwords.
const PASSWORD_SHA1 = "5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8";
const LONG_UNREMARKABLE = "Der-Verein-trifft-sich-am-Dienstag!";

function fakeFetch(body: string, status = 200) {
  return vi.fn<typeof fetch>(async () => new Response(body, { status }));
}

afterEach(() => {
  registerBreachedPasswordLookup(null);
  vi.restoreAllMocks();
});

describe("Pwned Passwords: Abfrage", () => {
  it("bildet den SHA-1-Hash in Großbuchstaben", () => {
    expect(passwordSha1("password")).toBe(PASSWORD_SHA1);
  });

  it("schickt nur die ersten 5 Zeichen des Hashs – mit Auffüllung, ohne Passwort", async () => {
    const fetchImpl = fakeFetch("");
    await createPwnedPasswordsLookup(fetchImpl)(PASSWORD_SHA1);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe("https://api.pwnedpasswords.com/range/5BAA6");
    expect(String(url)).not.toContain(PASSWORD_SHA1.slice(5));
    expect(new Headers(init?.headers).get("Add-Padding")).toBe("true");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("liest die Anzahl zum passenden Rest des Hashs und übergeht Scheineinträge", async () => {
    const body = [
      "003D68EB55068C33ACE09247EE4C639306B:3",
      "1E4C9B93F3F0682250B6CF8331B7EE68FD8:9659365",
      "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:0",
    ].join("\r\n");
    expect(await createPwnedPasswordsLookup(fakeFetch(body))(PASSWORD_SHA1)).toBe(9659365);
  });

  it("meldet 0, wenn der Hash nicht vorkommt oder nur als Scheineintrag", async () => {
    const lookup = createPwnedPasswordsLookup(
      fakeFetch("1E4C9B93F3F0682250B6CF8331B7EE68FD8:0\r\nAAAA:2"),
    );
    expect(await lookup(PASSWORD_SHA1)).toBe(0);
    expect(await createPwnedPasswordsLookup(fakeFetch(""))(PASSWORD_SHA1)).toBe(0);
  });

  it("wirft, wenn der Dienst mit einem Fehler antwortet", async () => {
    await expect(createPwnedPasswordsLookup(fakeFetch("", 503))(PASSWORD_SHA1)).rejects.toThrow(
      "503",
    );
  });
});

describe("Pwned Passwords: Entscheidung", () => {
  it("prüft nicht, wenn keine Abfrage eingerichtet ist (Tests: PASSWORD_BREACH_CHECK=false)", async () => {
    expect(await isBreachedPassword(LONG_UNREMARKABLE)).toBeNull();
    expect(await getNewPasswordIssues(LONG_UNREMARKABLE)).toEqual([]);
  });

  it("lehnt ein Passwort aus bekannten Datenlecks mit einer verständlichen Meldung ab", async () => {
    const lookup = vi.fn(async (hash: string) =>
      hash === passwordSha1(LONG_UNREMARKABLE) ? 12 : 0,
    );
    registerBreachedPasswordLookup(lookup);

    expect(await isBreachedPassword(LONG_UNREMARKABLE)).toBe(true);
    expect(await getNewPasswordIssues(LONG_UNREMARKABLE)).toEqual([BREACHED_PASSWORD_MESSAGE]);
    expect(await getNewPasswordIssues("Ein-ganz-anderer-langer-Satz-42")).toEqual([]);
  });

  it("fragt erst, wenn die übrigen Regeln erfüllt sind", async () => {
    const lookup = vi.fn(async () => 1);
    registerBreachedPasswordLookup(lookup);

    const issues = await getNewPasswordIssues("kurz");
    expect(issues).toHaveLength(1);
    expect(issues[0]).not.toBe(BREACHED_PASSWORD_MESSAGE);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("nimmt das Passwort an, wenn der Dienst gestört ist – und protokolliert ohne Passwort und Hash", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    registerBreachedPasswordLookup(async () => {
      throw new Error("Zeitüberschreitung");
    });

    expect(await isBreachedPassword(LONG_UNREMARKABLE)).toBeNull();
    expect(await getNewPasswordIssues(LONG_UNREMARKABLE)).toEqual([]);
    expect(warn).toHaveBeenCalled();
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain("Zeitüberschreitung");
    expect(logged).not.toContain(LONG_UNREMARKABLE);
    expect(logged).not.toContain(passwordSha1(LONG_UNREMARKABLE).slice(0, 5));
  });
});
