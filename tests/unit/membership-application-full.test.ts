import { describe, expect, it } from "vitest";
import {
  applicationMandateText,
  readApplicationCustomValues,
  readGuardians,
  readJoinFormSettings,
  safeHttpUrl,
} from "@/lib/membership-application";
import {
  buildApplicationFormSchema,
  isMinorApplicant,
  joinFormSettingsSchema,
} from "@/modules/membership-applications/schemas";

const base = {
  token: "x".repeat(20),
  firstName: "Kim",
  lastName: "Kind",
  email: "kim@example.test",
  consent: true,
};

describe("Vereinseinstellung Beitrittsantrag", () => {
  it("Standard: Anschrift Pflicht, Lastschrift aus, kein Hinweis, keine Satzung", () => {
    expect(readJoinFormSettings({})).toEqual({
      addressRequired: true,
      offerDirectDebit: false,
      notice: null,
      bylawsUrl: null,
    });
    expect(readJoinFormSettings(null).addressRequired).toBe(true);
  });

  it("liest gespeicherte Werte und verwirft unsichere Links", () => {
    expect(
      readJoinFormSettings({
        joinForm: {
          addressRequired: false,
          offerDirectDebit: true,
          notice: "  Beitragsordnung beachten ",
          bylawsUrl: "javascript:alert(1)",
        },
      }),
    ).toEqual({
      addressRequired: false,
      offerDirectDebit: true,
      notice: "Beitragsordnung beachten",
      bylawsUrl: null,
    });
    expect(safeHttpUrl("https://example.test/satzung.pdf")).toBe(
      "https://example.test/satzung.pdf",
    );
    expect(safeHttpUrl("ftp://example.test")).toBeNull();
    expect(safeHttpUrl("kein link")).toBeNull();
    expect(
      joinFormSettingsSchema.safeParse({
        addressRequired: true,
        offerDirectDebit: false,
        bylawsUrl: "javascript:x",
      }).success,
    ).toBe(false);
  });
});

describe("Antragsformular", () => {
  const today = new Date(Date.UTC(2026, 11, 6));

  it("Minderjährig bis zum Tag vor dem 18. Geburtstag; ohne Datum nicht", () => {
    expect(isMinorApplicant("2008-12-07", today)).toBe(true);
    expect(isMinorApplicant("2008-12-06", today)).toBe(false);
    expect(isMinorApplicant(undefined, today)).toBe(false);
    expect(isMinorApplicant("2030-01-01", today)).toBe(false);
  });

  it("Anschrift und Satzung je nach Einstellung Pflicht", () => {
    const strict = buildApplicationFormSchema({ addressRequired: true, bylawsRequired: true });
    const result = strict.safeParse(base);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path[0]).sort()).toEqual([
      "bylawsConfirmed",
      "city",
      "postalCode",
      "street",
    ]);
    expect(buildApplicationFormSchema().safeParse(base).success).toBe(true);
  });

  it("Lastschrift verlangt Kontoinhaber, gültige IBAN und Zustimmung", () => {
    const schema = buildApplicationFormSchema();
    const bad = schema.safeParse({ ...base, paymentMethod: "DIRECT_DEBIT", iban: "DE00 1234" });
    expect(bad.error?.issues.map((i) => i.path[0]).sort()).toEqual([
      "accountHolder",
      "iban",
      "mandateConsent",
    ]);
    const ok = schema.safeParse({
      ...base,
      paymentMethod: "DIRECT_DEBIT",
      accountHolder: "Kim Kind",
      iban: "DE89 3704 0044 0532 0130 00",
      mandateConsent: true,
    });
    expect(ok.success).toBe(true);
  });

  it("zweite erziehungsberechtigte Person nur mit Namen", () => {
    const schema = buildApplicationFormSchema();
    const birthDate = `${new Date().getUTCFullYear() - 8}-03-01`;
    const result = schema.safeParse({
      ...base,
      birthDate,
      guardian1Name: "Petra",
      guardian1Email: "petra@example.test",
      guardian1Phone: "0170 1",
      guardian2Phone: "0170 2",
      guardianConsent: true,
    });
    expect(result.error?.issues.map((i) => i.path[0])).toEqual(["guardian2Name"]);
  });
});

describe("Gespeicherte Werte", () => {
  it("liest Erziehungsberechtigte und eigene Felder robust", () => {
    expect(readGuardians([{ name: " Petra ", email: "" }, { name: "" }, "x", null])).toEqual([
      { name: "Petra", email: null, phone: null },
    ]);
    expect(readGuardians(null)).toEqual([]);
    expect(readApplicationCustomValues({ a: "1", b: 2, c: "" })).toEqual({ a: "1" });
    expect(readApplicationCustomValues([1])).toEqual({});
  });

  it("Mandatstext nennt Gläubiger und ID", () => {
    const text = applicationMandateText({ creditorName: "TSV", creditorId: "DE98ZZZ09999999999" });
    expect(text).toContain(
      "Ich ermächtige TSV (Gläubiger-Identifikationsnummer DE98ZZZ09999999999)",
    );
  });
});
