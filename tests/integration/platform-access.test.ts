import { beforeEach, describe, expect, it, vi } from "vitest";

// Seiten und Server Actions laufen hier ohne Next.js: Cookies der Anfrage kommen aus dem Test, `redirect()` und `notFound()`
// werfen wie in Next.js – hier mit Art und Ziel als Eigenschaften.
vi.mock("next/headers", async () => (await import("../helpers/next-request")).nextHeadersMock());
vi.mock("next/navigation", () => {
  class NavigationSignal extends Error {
    constructor(
      readonly kind: "redirect" | "not-found",
      readonly location: string | null,
    ) {
      super(`NEXT_${kind} ${location ?? ""}`);
    }
  }
  return {
    redirect: (location: string): never => {
      throw new NavigationSignal("redirect", location);
    },
    notFound: (): never => {
      throw new NavigationSignal("not-found", null);
    },
  };
});

import { PLATFORM_TWO_FACTOR_REQUIRED } from "@/modules/platform/access";
import { prisma } from "@/server/db/client";
import { getPlatformAccess } from "@/server/platform/access";
import { requirePlatformAdmin, requirePlatformAdminPage } from "@/server/tenancy/context";
import { addUserToClub, createClub, createPlatformAdmin, createUser } from "../helpers/factories";
import { loginAs, request } from "../helpers/next-request";

/**
 * Zwei-Faktor-Pflicht der Systemadministration (seit 05.12.2026): Ohne eingeschaltete Zwei-Faktor-Anmeldung leiten ihre Seiten
 * auf „Mein Konto“ um (dort wird sie eingerichtet), ihre Server Actions antworten mit FORBIDDEN. Die Konto-Seite und der Rahmen
 * prüfen ohne `twoFactorGate` – sonst käme niemand zum Einrichten.
 */
beforeEach(() => {
  request.token = null;
});

const toAccount = { kind: "redirect", location: "/system/konto" };

describe("Seiten der Systemadministration", () => {
  it("ohne Anmeldung zur Anmeldung, ohne Plattform-Recht „nicht gefunden“", async () => {
    await expect(requirePlatformAdminPage()).rejects.toMatchObject({
      kind: "redirect",
      location: "/anmelden",
    });

    const club = await createClub();
    const clubAdmin = await addUserToClub(club, "CLUB_ADMIN");
    await loginAs(clubAdmin.user.id, club.id);
    await expect(requirePlatformAdminPage()).rejects.toMatchObject({ kind: "not-found" });
    await expect(requirePlatformAdminPage({ twoFactorGate: false })).rejects.toMatchObject({
      kind: "not-found",
    });
  });

  it("ohne Zwei-Faktor-Anmeldung: weiter zu „Mein Konto“ – das selbst öffnet", async () => {
    const admin = await createUser({ isPlatformAdmin: true });
    await loginAs(admin.id);

    await expect(requirePlatformAdminPage()).rejects.toMatchObject(toAccount);
    await expect(requirePlatformAdminPage({ twoFactorGate: false })).resolves.toMatchObject({
      id: admin.id,
    });
  });

  it("mit Zwei-Faktor-Anmeldung offen; ausgeschaltet gilt sofort wieder die Umleitung (bestehende Sitzung)", async () => {
    const admin = await createPlatformAdmin();
    await loginAs(admin.id);
    await expect(requirePlatformAdminPage()).resolves.toMatchObject({ id: admin.id });

    await prisma.user.update({ where: { id: admin.id }, data: { totpEnabledAt: null } });
    await expect(requirePlatformAdminPage()).rejects.toMatchObject(toAccount);
  });
});

describe("Server Actions der Systemadministration", () => {
  it("ohne Zwei-Faktor-Anmeldung FORBIDDEN mit Hinweis, mit ihr der Benutzer", async () => {
    const admin = await createUser({ isPlatformAdmin: true });
    await loginAs(admin.id);
    await expect(requirePlatformAdmin()).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: PLATFORM_TWO_FACTOR_REQUIRED,
    });

    await prisma.user.update({ where: { id: admin.id }, data: { totpEnabledAt: new Date() } });
    await expect(requirePlatformAdmin()).resolves.toMatchObject({ id: admin.id });
  });

  it("ohne Plattform-Recht FORBIDDEN ohne Hinweis auf die Zwei-Faktor-Anmeldung", async () => {
    const user = await createUser();
    await loginAs(user.id);
    const error = await requirePlatformAdmin().catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "FORBIDDEN" });
    expect(error).not.toMatchObject({ message: PLATFORM_TWO_FACTOR_REQUIRED });
  });
});

describe("getPlatformAccess", () => {
  it("liest den Stand frisch aus der Datenbank", async () => {
    const admin = await createPlatformAdmin();
    expect(await getPlatformAccess(admin.id)).toBe("granted");
    await prisma.user.update({ where: { id: admin.id }, data: { totpEnabledAt: null } });
    expect(await getPlatformAccess(admin.id)).toBe("two-factor-missing");
    await prisma.user.update({ where: { id: admin.id }, data: { disabledAt: new Date() } });
    expect(await getPlatformAccess(admin.id)).toBe("denied");
    expect(await getPlatformAccess("gibt-es-nicht")).toBe("denied");
  });
});
