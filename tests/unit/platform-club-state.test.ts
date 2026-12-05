import { describe, expect, it } from "vitest";
import {
  attentionOrder,
  canInviteFirstAdmin,
  clubState,
  type ClubStateFacts,
  type PlatformClubState,
} from "@/modules/platform/club-state";
import { createClubSchema } from "@/modules/platform/schemas";
import { suggestSlug } from "@/modules/platform/slug";

const now = new Date("2026-12-05T12:00:00Z");
const later = new Date("2026-12-06T12:00:00Z");
const earlier = new Date("2026-12-04T12:00:00Z");

const facts = (overrides: Partial<ClubStateFacts>): ClubStateFacts => ({
  active: true,
  setupCompletedAt: null,
  userCount: 0,
  invitationExpiresAt: null,
  ...overrides,
});

describe("Systemadministration: Stand eines Vereins", () => {
  it("deaktiviert geht vor allem anderen", () => {
    expect(clubState(facts({ active: false, setupCompletedAt: earlier, userCount: 5 }), now)).toBe(
      "deactivated",
    );
  });

  it("aktiv, sobald die Einrichtung abgeschlossen ist", () => {
    expect(clubState(facts({ setupCompletedAt: earlier, userCount: 3 }), now)).toBe("active");
  });

  it("Einrichtung läuft, wenn jemand zugesagt hat, aber noch nicht fertig eingerichtet ist", () => {
    expect(clubState(facts({ userCount: 1, invitationExpiresAt: later }), now)).toBe("setup");
  });

  it("ohne Benutzer: Einladung offen, abgelaufen oder gar keine", () => {
    expect(clubState(facts({ invitationExpiresAt: later }), now)).toBe("invitation-open");
    expect(clubState(facts({ invitationExpiresAt: earlier }), now)).toBe("invitation-expired");
    expect(clubState(facts({ invitationExpiresAt: now }), now)).toBe("invitation-expired");
    expect(clubState(facts({}), now)).toBe("no-admin");
  });
});

describe("Systemadministration: ersten Administrator neu einladen", () => {
  const fresh = {
    active: true,
    setupCompletedAt: null,
    everHadMembership: false,
    everHadMember: false,
  };

  it("nur bei aktiven Vereinen, die noch nie jemanden hatten", () => {
    expect(canInviteFirstAdmin(fresh)).toBe(true);
  });

  it("nie, sobald es Benutzer, Mitglieder oder eine Einrichtung gibt oder gab – so bleiben Mitgliederdaten außer Reichweite", () => {
    expect(canInviteFirstAdmin({ ...fresh, active: false })).toBe(false);
    expect(canInviteFirstAdmin({ ...fresh, setupCompletedAt: earlier })).toBe(false);
    expect(canInviteFirstAdmin({ ...fresh, everHadMembership: true })).toBe(false);
    expect(canInviteFirstAdmin({ ...fresh, everHadMember: true })).toBe(false);
  });
});

describe("Systemadministration: Reihenfolge unter „Das steht an“", () => {
  it("abgelaufene Einladungen zuerst, dann Vereine ohne Einladung, dann offene Einladungen", () => {
    const states: PlatformClubState[] = [
      "invitation-open",
      "active",
      "no-admin",
      "invitation-expired",
      "deactivated",
      "setup",
    ];
    const sorted = [...states].sort((a, b) => attentionOrder(a) - attentionOrder(b));
    expect(sorted.slice(0, 3)).toEqual(["invitation-expired", "no-admin", "invitation-open"]);
  });
});

describe("Systemadministration: Kürzel aus dem Vereinsnamen", () => {
  it.each([
    ["TSV Musterstadt 1898 e.V.", "tsv-musterstadt-1898"],
    ["SV Blau-Weiß Lindenau e. V.", "sv-blau-weiss-lindenau"],
    ["Fußballclub Über-Öhringen", "fussballclub-ueber-oehringen"],
    ["Café Crème Club", "cafe-creme-club"],
    ["  Turnverein   von 1860  ", "turnverein-von-1860"],
    ["Schützenverein „Gut Schuss“ e.V.", "schuetzenverein-gut-schuss"],
    ["Verein für Leibesübungen e.V. 1900", "verein-fuer-leibesuebungen-e-v-1900"],
    ["Club Eve", "club-eve"],
  ])("„%s“ → „%s“", (name, slug) => {
    expect(suggestSlug(name)).toBe(slug);
  });

  it("leer bei leerem Namen oder nur Sonderzeichen", () => {
    expect(suggestSlug("")).toBe("");
    expect(suggestSlug("!!! ???")).toBe("");
  });

  it("höchstens 50 Zeichen, an einem Bindestrich gekürzt", () => {
    const slug = suggestSlug(
      "Turn- und Sportgemeinschaft Musterstadt-Lindenau und Umgebung von 1898 e.V.",
    );
    expect(slug).toBe("turn-und-sportgemeinschaft-musterstadt-lindenau");
    expect(slug.length).toBeLessThanOrEqual(50);
    expect(suggestSlug("a".repeat(70))).toBe("a".repeat(50));
  });

  it("jeder Vorschlag ab 3 Zeichen passt zum Muster beim Anlegen", () => {
    for (const name of [
      "TSV Musterstadt 1898 e.V.",
      "SV Blau-Weiß Lindenau e. V.",
      "Café Crème Club",
      "Turn- und Sportgemeinschaft Musterstadt-Lindenau und Umgebung von 1898 e.V.",
      "--- Tennis --- Club ---",
      "1. FC Beispiel",
    ]) {
      const slug = suggestSlug(name);
      expect(createClubSchema.shape.slug.safeParse(slug).success, `${name} → ${slug}`).toBe(true);
    }
  });
});
