import { describe, expect, it } from "vitest";
import { platformAccess, type PlatformAccessFacts } from "@/modules/platform/access";

/** Zugang zur Systemadministration: Plattform-Recht, aktives Konto – und die Zwei-Faktor-Anmeldung (Pflicht seit 05.12.2026). */
const admin: PlatformAccessFacts = {
  isPlatformAdmin: true,
  disabledAt: null,
  deletedAt: null,
  totpEnabledAt: new Date("2026-12-05T10:00:00Z"),
};

describe("platformAccess", () => {
  it("Plattform-Administrator mit Zwei-Faktor-Anmeldung: Zugang", () => {
    expect(platformAccess(admin)).toBe("granted");
  });

  it("ohne Zwei-Faktor-Anmeldung: noch kein Zugang – erst einrichten", () => {
    expect(platformAccess({ ...admin, totpEnabledAt: null })).toBe("two-factor-missing");
  });

  it("ohne Plattform-Recht, gesperrt, gelöscht oder unbekannt: kein Zugang – auch mit Zwei-Faktor-Anmeldung", () => {
    const when = new Date("2026-12-01T00:00:00Z");
    expect(platformAccess({ ...admin, isPlatformAdmin: false })).toBe("denied");
    expect(platformAccess({ ...admin, disabledAt: when })).toBe("denied");
    expect(platformAccess({ ...admin, deletedAt: when })).toBe("denied");
    expect(platformAccess(null)).toBe("denied");
  });

  it("ein gesperrtes Konto ohne Zwei-Faktor-Anmeldung bekommt keinen Hinweis aufs Einrichten", () => {
    const blocked = { ...admin, totpEnabledAt: null, disabledAt: new Date("2026-12-01T00:00:00Z") };
    expect(platformAccess(blocked)).toBe("denied");
    expect(platformAccess({ ...admin, totpEnabledAt: null, isPlatformAdmin: false })).toBe(
      "denied",
    );
  });
});
