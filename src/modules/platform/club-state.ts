/**
 * Stand eines Vereins in der Systemadministration – reine Regeln ohne Datenbank, damit Server und Tests dieselben nutzen.
 *
 * Die Plattformverwaltung sieht nur Zähler und Vereinsstammdaten, keine Mitgliederdaten (siehe server/platform/clubs.ts).
 */
export type PlatformClubState =
  /** Eingerichtet und aktiv. */
  | "active"
  /** Der erste Administrator ist da, der Assistent „Verein einrichten“ ist noch nicht abgeschlossen. */
  | "setup"
  /** Noch niemand im Verein; die Einladung an den ersten Administrator gilt noch. */
  | "invitation-open"
  /** Noch niemand im Verein; die Einladung ist abgelaufen, ohne dass jemand zugesagt hat. */
  | "invitation-expired"
  /** Noch niemand im Verein und keine Einladung (z. B. zurückgezogen). */
  | "no-admin"
  /** Gesperrt für alle Mitglieder; die Daten bleiben erhalten. */
  | "deactivated";

export interface ClubStateFacts {
  active: boolean;
  setupCompletedAt: Date | null;
  /** Aktive Benutzer des Vereins. */
  userCount: number;
  /** Ablauf der letzten offenen (weder angenommenen noch zurückgezogenen) Einladung eines Administrators. */
  invitationExpiresAt: Date | null;
}

export function clubState(facts: ClubStateFacts, now: Date = new Date()): PlatformClubState {
  if (!facts.active) return "deactivated";
  if (facts.setupCompletedAt) return "active";
  if (facts.userCount > 0) return "setup";
  if (!facts.invitationExpiresAt) return "no-admin";
  return facts.invitationExpiresAt > now ? "invitation-open" : "invitation-expired";
}

/**
 * Darf die Plattformverwaltung den ersten Administrator (neu) einladen? Nur bei einem aktiven Verein, der noch nie jemanden
 * hatte: kein Benutzer (auch kein gesperrter oder ausgetretener), kein Mitgliedsdatensatz (auch kein archivierter oder
 * gelöschter) und keine abgeschlossene Einrichtung. Sonst könnte sie sich selbst zum Administrator eines Vereins mit
 * Mitgliederdaten machen – die sieht sie bewusst nicht.
 */
export function canInviteFirstAdmin(facts: {
  active: boolean;
  setupCompletedAt: Date | null;
  everHadMembership: boolean;
  everHadMember: boolean;
}): boolean {
  return (
    facts.active && !facts.setupCompletedAt && !facts.everHadMembership && !facts.everHadMember
  );
}

/** Reihenfolge in „Das steht an“: erst, was festhängt, dann, worauf man wartet. */
const TASK_ORDER: Partial<Record<PlatformClubState, number>> = {
  "invitation-expired": 0,
  "no-admin": 1,
  "invitation-open": 2,
};

/** Sortierschlüssel für „Das steht an“ (kleiner = weiter oben). */
export function attentionOrder(state: PlatformClubState): number {
  return TASK_ORDER[state] ?? Number.MAX_SAFE_INTEGER;
}
