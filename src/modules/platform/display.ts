import { formatDate } from "@/lib/dates";
import type { PlatformClubState } from "./club-state";

/**
 * Texte der Systemadministration – ganze Sätze statt Kacheln und Abzeichen (Entwurf „Ruhige Liste“, 05.12.2026). Reine
 * Funktionen, damit Einzahl/Mehrzahl und Datumsangaben getestet sind (tests/unit/platform-display.test.ts).
 */

/** Zahl mit passendem Wort: „1 Mitglied“, „1.234 Mitglieder“. */
export function countLabel(count: number, one: string, many: string): string {
  return `${count.toLocaleString("de-DE")} ${count === 1 ? one : many}`;
}

export const PRIVACY_NOTE =
  "Mitgliederdaten siehst du hier nicht – nur Zahlen und den Stand jedes Vereins.";

/** Satz unter dem Titel: Vereine, Mitglieder und Benutzerkonten der ganzen Plattform. */
export function platformSummary(stats: {
  clubs: { active: number; deactivated: number };
  members: number;
  users: number;
}): string {
  const total = stats.clubs.active + stats.clubs.deactivated;
  if (total === 0) {
    return `Hier legst du Vereine an und lädst ihren ersten Administrator ein. ${PRIVACY_NOTE}`;
  }
  const deactivated =
    stats.clubs.deactivated > 0 ? `, davon ${stats.clubs.deactivated} deaktiviert` : "";
  return [
    `${countLabel(total, "Verein", "Vereine")} auf der Plattform${deactivated}.`,
    `Insgesamt ${countLabel(stats.members, "Mitglied", "Mitglieder")} und ${countLabel(stats.users, "Benutzerkonto", "Benutzerkonten")}.`,
    PRIVACY_NOTE,
  ].join(" ");
}

/** Kleine Zeile unter der Liste: wer gerade angemeldet ist und was ansteht. */
export function platformFootnote(stats: { signedIn: number; upcomingEvents: number }): string {
  const signedIn =
    stats.signedIn === 0 ? "niemand" : countLabel(stats.signedIn, "Person", "Personen");
  return `Gerade angemeldet: ${signedIn} · ${countLabel(stats.upcomingEvents, "kommende Veranstaltung", "kommende Veranstaltungen")} in allen Vereinen`;
}

/** Farbe des Punkts vor dem Stand – nur Orientierung, das Wort daneben sagt es immer auch. */
export type StateTone = "green" | "blue" | "amber" | "grey";

/** Was die Zeile eines Vereins braucht. */
export interface ClubLineInput {
  state: PlatformClubState;
  createdAt: Date;
  deactivatedAt: Date | null;
  memberCount: number;
  userCount: number;
  eventCount: number;
  adminInvitation: { email: string; sentAt: Date; expiresAt: Date } | null;
  adminJoinedAt: Date | null;
}

export interface ClubLine {
  /** Der Stand in einem Wort oder kurzen Ausdruck („Aktiv“, „Einladung offen“). */
  label: string;
  tone: StateTone;
  /** Weitere Angaben, mit „·“ dahinter. */
  details: string[];
}

/** Zweite Zeile eines Vereins in „Alle Vereine“: Stand und das Wichtigste dazu. */
export function clubLine(club: ClubLineInput): ClubLine {
  const members = countLabel(club.memberCount, "Mitglied", "Mitglieder");
  const users = countLabel(club.userCount, "Benutzer", "Benutzer");
  const events = countLabel(club.eventCount, "Veranstaltung", "Veranstaltungen");
  const created = `angelegt am ${formatDate(club.createdAt)}`;
  const invitation = club.adminInvitation;
  switch (club.state) {
    case "active":
      return { label: "Aktiv", tone: "green", details: [members, users, events, created] };
    case "setup":
      return {
        label: "Einrichtung läuft",
        tone: "blue",
        details: [
          club.adminJoinedAt
            ? `der Administrator hat am ${formatDate(club.adminJoinedAt)} zugesagt`
            : "der Administrator hat zugesagt",
          users,
          ...(club.memberCount > 0 ? [members] : []),
        ],
      };
    case "invitation-open":
      return {
        label: "Einladung offen",
        tone: "blue",
        details: invitation
          ? [
              `verschickt am ${formatDate(invitation.sentAt)} an ${invitation.email}`,
              `gültig bis ${formatDate(invitation.expiresAt)}`,
            ]
          : [created],
      };
    case "invitation-expired":
      return {
        label: "Einladung abgelaufen",
        tone: "amber",
        details: [created, "noch kein Administrator"],
      };
    case "no-admin":
      return { label: "Noch kein Administrator", tone: "amber", details: [created] };
    case "deactivated":
      return {
        label: club.deactivatedAt
          ? `Deaktiviert seit ${formatDate(club.deactivatedAt)}`
          : "Deaktiviert",
        tone: "grey",
        details: [members, users, "die Daten bleiben erhalten"],
      };
  }
}

/** Eintrag unter „Das steht an“: was los ist und wie der Knopf heißt. */
export interface ClubTask {
  tone: StateTone;
  text: string;
  /** Beschriftung des Knopfs (und Titel des Fensters dahinter). */
  actionLabel: string;
}

const NO_START = "Ohne Administrator kann der Verein nicht starten.";

/** Nur für Vereine, bei denen die Plattformverwaltung den ersten Administrator (neu) einladen kann – sonst `null`. */
export function clubTask(club: {
  state: PlatformClubState;
  adminInvitation: ClubLineInput["adminInvitation"];
}): ClubTask | null {
  const invitation = club.adminInvitation;
  switch (club.state) {
    case "invitation-expired":
      return {
        tone: "amber",
        text: invitation
          ? `Die Einladung an ${invitation.email} ist am ${formatDate(invitation.expiresAt)} abgelaufen. ${NO_START}`
          : `Die Einladung ist abgelaufen. ${NO_START}`,
        actionLabel: "Neu einladen",
      };
    case "no-admin":
      return {
        tone: "amber",
        text: `Es ist noch kein Administrator eingeladen. ${NO_START}`,
        actionLabel: "Administrator einladen",
      };
    case "invitation-open":
      return {
        tone: "blue",
        text: invitation
          ? `Die Einladung vom ${formatDate(invitation.sentAt)} an ${invitation.email} ist noch nicht angenommen. Sie gilt bis ${formatDate(invitation.expiresAt)}.`
          : "Die Einladung ist noch nicht angenommen.",
        actionLabel: "Erneut senden",
      };
    default:
      return null;
  }
}
