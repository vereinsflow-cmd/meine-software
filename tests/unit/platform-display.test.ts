import { describe, expect, it } from "vitest";
import {
  PRIVACY_NOTE,
  clubLine,
  clubTask,
  countLabel,
  platformFootnote,
  platformSummary,
  type ClubLineInput,
} from "@/modules/platform/display";

const created = new Date("2026-11-02T10:00:00Z");
const sent = new Date("2026-12-01T09:30:00Z");
const expires = new Date("2026-12-08T09:30:00Z");

function club(overrides: Partial<ClubLineInput>): ClubLineInput {
  return {
    state: "active",
    createdAt: created,
    deactivatedAt: null,
    memberCount: 0,
    userCount: 0,
    eventCount: 0,
    adminInvitation: null,
    adminJoinedAt: null,
    ...overrides,
  };
}

describe("Systemadministration: Zahlen in Worten", () => {
  it("Einzahl bei genau 1, sonst Mehrzahl mit deutschem Tausenderpunkt", () => {
    expect(countLabel(0, "Mitglied", "Mitglieder")).toBe("0 Mitglieder");
    expect(countLabel(1, "Mitglied", "Mitglieder")).toBe("1 Mitglied");
    expect(countLabel(2, "Mitglied", "Mitglieder")).toBe("2 Mitglieder");
    expect(countLabel(1234, "Mitglied", "Mitglieder")).toBe("1.234 Mitglieder");
  });
});

describe("Systemadministration: Satz unter dem Titel", () => {
  it("ohne Vereine: sagt, was man hier tut – und dass Mitgliederdaten nicht zu sehen sind", () => {
    const text = platformSummary({ clubs: { active: 0, deactivated: 0 }, members: 0, users: 0 });
    expect(text).toBe(
      `Hier legst du Vereine an und lädst ihren ersten Administrator ein. ${PRIVACY_NOTE}`,
    );
  });

  it("zählt aktive und deaktivierte Vereine zusammen und nennt die deaktivierten extra", () => {
    expect(platformSummary({ clubs: { active: 5, deactivated: 1 }, members: 474, users: 51 })).toBe(
      `6 Vereine auf der Plattform, davon 1 deaktiviert. Insgesamt 474 Mitglieder und 51 Benutzerkonten. ${PRIVACY_NOTE}`,
    );
  });

  it("Einzahl und ohne „davon … deaktiviert“, wenn keiner deaktiviert ist", () => {
    expect(platformSummary({ clubs: { active: 1, deactivated: 0 }, members: 1, users: 1 })).toBe(
      `1 Verein auf der Plattform. Insgesamt 1 Mitglied und 1 Benutzerkonto. ${PRIVACY_NOTE}`,
    );
  });

  it("der Hinweis auf den Datenschutz steht immer im Satz", () => {
    expect(PRIVACY_NOTE).toContain("Mitgliederdaten siehst du hier nicht");
  });
});

describe("Systemadministration: Zeile unter der Liste", () => {
  it("nennt die Angemeldeten und die kommenden Veranstaltungen", () => {
    expect(platformFootnote({ signedIn: 7, upcomingEvents: 14 })).toBe(
      "Gerade angemeldet: 7 Personen · 14 kommende Veranstaltungen in allen Vereinen",
    );
    expect(platformFootnote({ signedIn: 1, upcomingEvents: 1 })).toBe(
      "Gerade angemeldet: 1 Person · 1 kommende Veranstaltung in allen Vereinen",
    );
  });

  it("„niemand“ statt „0 Personen“", () => {
    expect(platformFootnote({ signedIn: 0, upcomingEvents: 0 })).toBe(
      "Gerade angemeldet: niemand · 0 kommende Veranstaltungen in allen Vereinen",
    );
  });
});

describe("Systemadministration: Stand eines Vereins in der Liste", () => {
  it("aktiv: grün, mit Mitgliedern, Benutzern, Veranstaltungen und Anlagedatum", () => {
    expect(clubLine(club({ memberCount: 128, userCount: 14, eventCount: 1 }))).toEqual({
      label: "Aktiv",
      tone: "green",
      details: ["128 Mitglieder", "14 Benutzer", "1 Veranstaltung", "angelegt am 02.11.2026"],
    });
  });

  it("Einrichtung läuft: blau, mit dem Tag der Zusage – Mitglieder nur, wenn es schon welche gibt", () => {
    expect(
      clubLine(
        club({ state: "setup", userCount: 1, adminJoinedAt: new Date("2026-11-20T08:00:00Z") }),
      ),
    ).toEqual({
      label: "Einrichtung läuft",
      tone: "blue",
      details: ["der Administrator hat am 20.11.2026 zugesagt", "1 Benutzer"],
    });
    expect(clubLine(club({ state: "setup", userCount: 2, memberCount: 3 })).details).toEqual([
      "der Administrator hat zugesagt",
      "2 Benutzer",
      "3 Mitglieder",
    ]);
  });

  it("Einladung offen: blau, mit Versanddatum, Adresse und Ablauf", () => {
    expect(
      clubLine(
        club({
          state: "invitation-open",
          adminInvitation: { email: "chef@example.test", sentAt: sent, expiresAt: expires },
        }),
      ),
    ).toEqual({
      label: "Einladung offen",
      tone: "blue",
      details: ["verschickt am 01.12.2026 an chef@example.test", "gültig bis 08.12.2026"],
    });
    // Ohne Angaben zur Einladung bleibt es beim Anlagedatum (keine leeren Stellen).
    expect(clubLine(club({ state: "invitation-open" })).details).toEqual([
      "angelegt am 02.11.2026",
    ]);
  });

  it("Einladung abgelaufen und noch kein Administrator: bernsteinfarben", () => {
    expect(clubLine(club({ state: "invitation-expired" }))).toEqual({
      label: "Einladung abgelaufen",
      tone: "amber",
      details: ["angelegt am 02.11.2026", "noch kein Administrator"],
    });
    expect(clubLine(club({ state: "no-admin" }))).toEqual({
      label: "Noch kein Administrator",
      tone: "amber",
      details: ["angelegt am 02.11.2026"],
    });
  });

  it("deaktiviert: grau, seit wann – und dass die Daten erhalten bleiben", () => {
    expect(
      clubLine(
        club({
          state: "deactivated",
          deactivatedAt: new Date("2026-10-14T12:00:00Z"),
          memberCount: 1,
          userCount: 1,
        }),
      ),
    ).toEqual({
      label: "Deaktiviert seit 14.10.2026",
      tone: "grey",
      details: ["1 Mitglied", "1 Benutzer", "die Daten bleiben erhalten"],
    });
    expect(clubLine(club({ state: "deactivated" })).label).toBe("Deaktiviert");
  });
});

describe("Systemadministration: „Das steht an“", () => {
  const invitation = { email: "chef@example.test", sentAt: sent, expiresAt: expires };

  it("abgelaufene Einladung: sagt, an wen und seit wann – Knopf „Neu einladen“", () => {
    expect(clubTask({ state: "invitation-expired", adminInvitation: invitation })).toEqual({
      tone: "amber",
      text: "Die Einladung an chef@example.test ist am 08.12.2026 abgelaufen. Ohne Administrator kann der Verein nicht starten.",
      actionLabel: "Neu einladen",
    });
  });

  it("noch niemand eingeladen: Knopf „Administrator einladen“", () => {
    expect(clubTask({ state: "no-admin", adminInvitation: null })).toEqual({
      tone: "amber",
      text: "Es ist noch kein Administrator eingeladen. Ohne Administrator kann der Verein nicht starten.",
      actionLabel: "Administrator einladen",
    });
  });

  it("offene Einladung: bis wann sie gilt – Knopf „Erneut senden“", () => {
    expect(clubTask({ state: "invitation-open", adminInvitation: invitation })).toEqual({
      tone: "blue",
      text: "Die Einladung vom 01.12.2026 an chef@example.test ist noch nicht angenommen. Sie gilt bis 08.12.2026.",
      actionLabel: "Erneut senden",
    });
  });

  it("ohne Adresse ein Satz ohne Lücke", () => {
    expect(clubTask({ state: "invitation-expired", adminInvitation: null })?.text).toBe(
      "Die Einladung ist abgelaufen. Ohne Administrator kann der Verein nicht starten.",
    );
    expect(clubTask({ state: "invitation-open", adminInvitation: null })?.text).toBe(
      "Die Einladung ist noch nicht angenommen.",
    );
  });

  it("aktive, sich einrichtende und deaktivierte Vereine stehen nicht an", () => {
    for (const state of ["active", "setup", "deactivated"] as const) {
      expect(clubTask({ state, adminInvitation: null }), state).toBeNull();
    }
  });
});
