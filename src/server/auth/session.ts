import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { SESSION_COOKIE_NAME } from "@/lib/session-cookie";
import { env } from "@/server/env";
import { getRequestMeta } from "@/server/security/request";
import {
  createSessionRecord,
  deleteSessionByToken,
  validateSessionToken,
  type ValidSession,
} from "./session-core";

/**
 * Cookie-Anbindung der Sitzung (Next.js-spezifisch).
 *
 * Cookie-Eigenschaften:
 *   HttpOnly  – JavaScript im Browser kann das Token nicht lesen (Schutz vor XSS-Diebstahl)
 *   Secure    – nur über HTTPS (in Produktion)
 *   SameSite=Lax – Cookie wird bei fremden Seiten-Anfragen nicht mitgesendet (CSRF-Schutz)
 *   Präfix `__Host-` in Produktion – erzwingt Secure, Path=/ und verbietet Domain-Attribute
 */
export function sessionCookieName(): string {
  return SESSION_COOKIE_NAME;
}

/** Erzeugt eine neue Sitzung für den Benutzer und setzt das Cookie. Nur in Server Actions/Route Handlers aufrufen. */
export async function startSession(userId: string, activeClubId: string | null): Promise<void> {
  const meta = await getRequestMeta();
  const { token, expiresAt } = await createSessionRecord({
    userId,
    activeClubId,
    userAgent: meta.userAgent,
    ipPrefix: meta.ipPrefix,
  });

  const store = await cookies();
  store.set(sessionCookieName(), token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

/**
 * Stellt Next.js die Seite gerade im Anschluss an eine Server Action neu dar? Ändert eine Action Cookies (z. B. `startSession`),
 * rendert Next die aktuelle Seite im selben Request noch einmal – mit der neuen Sitzung. Jede Action-Anfrage trägt den Kopf
 * `next-action` (die Kennung der Action).
 *
 * Gebraucht von den Anmeldeseiten: Sie leiten Angemeldete sofort weiter. Direkt nach der eigenen Anmeldung soll das aber erst
 * der Browser tun, wenn das Schloss aufgesprungen ist (`useUnlock`) – sonst begänne der Seitenwechsel schon mitten im Effekt.
 */
export async function isRenderAfterAction(): Promise<boolean> {
  return (await headers()).has("next-action");
}

/** Beendet die aktuelle Sitzung (Datenbank + Cookie). */
export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(sessionCookieName())?.value;
  if (token) {
    await deleteSessionByToken(token);
  }
  // Mit denselben Eigenschaften wie beim Setzen: Ein `__Host-`-Cookie ohne `Secure` und `Path=/` verwirft der Browser –
  // auch die Anweisung, es zu löschen.
  store.delete({
    name: sessionCookieName(),
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

/** Aktuelle Sitzung der laufenden Anfrage (pro Anfrage nur einmal aus der Datenbank geladen). */
export const getCurrentSession = cache(async (): Promise<ValidSession | null> => {
  const store = await cookies();
  const token = store.get(sessionCookieName())?.value;
  if (!token) return null;
  return validateSessionToken(token);
});

/** Wie `getCurrentSession`, zählt aber nicht als Aktivität: verlängert die Sitzung nicht (nur nachfragen). */
export async function peekCurrentSession(): Promise<ValidSession | null> {
  const store = await cookies();
  const token = store.get(sessionCookieName())?.value;
  if (!token) return null;
  return validateSessionToken(token, new Date(), { touch: false });
}
