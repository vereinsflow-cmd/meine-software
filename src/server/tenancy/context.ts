import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { SESSION_COOKIE_NAME } from "@/lib/session-cookie";
import { PLATFORM_ACCOUNT_PATH } from "@/modules/platform/access";
import { getCurrentSession } from "@/server/auth/session";
import { setSessionActiveClub, type SessionUser } from "@/server/auth/session-core";
import { forbidden, unauthenticated } from "@/server/errors";
import { assertPlatformAccess, getPlatformAccess } from "@/server/platform/access";
import { getRequestMeta } from "@/server/security/request";
import { loadTenantContext, type TenantContext } from "./context-core";
import { enforceSetupGate } from "./setup-gate";

export type { TenantContext } from "./context-core";
export { auditActor } from "./context-core";

/**
 * Kontext der laufenden Anfrage (pro Anfrage nur einmal aufgebaut).
 * `null`, wenn nicht angemeldet oder in keinem aktiven Verein.
 */
export const getTenantContext = cache(async (): Promise<TenantContext | null> => {
  const session = await getCurrentSession();
  if (!session) return null;

  const meta = await getRequestMeta();
  const loaded = await loadTenantContext(session.user, session.activeClubId, {
    ipPrefix: meta.ipPrefix,
  });
  if (!loaded) return null;

  if (loaded.clubId !== session.activeClubId) {
    await setSessionActiveClub(session.id, loaded.clubId);
  }
  return loaded.context;
});

/**
 * Für Server Actions und Route Handler: wirft `UNAUTHENTICATED` (401), wenn kein gültiger
 * Kontext besteht. Die Berechtigungsprüfung folgt danach in der jeweiligen Fachfunktion.
 */
export async function requireTenantContext(): Promise<TenantContext> {
  const ctx = await getTenantContext();
  if (!ctx) throw unauthenticated();
  return ctx;
}

/**
 * Für Seiten und Layouts: leitet auf die Anmeldung bzw. eine Hinweisseite um – und während der Einrichtung eines neuen
 * Vereins auf den Assistenten (`setup-gate.ts`). Das Layout übergibt `setupGate: false`: Eine Weiterleitung aus dem
 * gemeinsamen Layout heraus hinterlässt beim Wechsel innerhalb der App eine leere Seite; die Seite selbst leitet sauber um
 * (und wird anders als das Layout bei jedem Wechsel neu berechnet).
 */
export async function requirePageContext({ setupGate = true } = {}): Promise<TenantContext> {
  const session = await getCurrentSession();
  if (!session) {
    // Cookie vorhanden, Sitzung aber ungültig → abgelaufen/inaktiv: mit Hinweis zur Anmeldung.
    const hadCookie = (await cookies()).has(SESSION_COOKIE_NAME);
    redirect(hadCookie ? "/anmelden?expired=1" : "/anmelden");
  }

  const ctx = await getTenantContext();
  if (!ctx) redirect(session.user.isPlatformAdmin ? "/system" : "/kein-verein");

  if (setupGate) await enforceSetupGate(ctx);
  return ctx;
}

/** Angemeldeter Benutzer ohne Vereinsbezug (z. B. Profil, Systemadministration). */
export async function requireUser(): Promise<SessionUser> {
  const session = await getCurrentSession();
  if (!session) throw unauthenticated();
  return session.user;
}

export async function requirePageUser(): Promise<SessionUser> {
  const session = await getCurrentSession();
  if (!session) redirect("/anmelden");
  return session.user;
}

/**
 * Nur für Superadministratoren. Für alle anderen wirkt die Seite, als gäbe es sie nicht. Ohne Zwei-Faktor-Anmeldung (Pflicht,
 * siehe server/platform/access.ts) geht es weiter zur Konto-Seite, um sie einzurichten.
 *
 * `twoFactorGate: false` nur für den Rahmen und die Konto-Seite selbst: Das Layout umschließt auch die Konto-Seite und leitet
 * deshalb nicht um (wie beim `setupGate` oben) – jede andere Seite der Systemadministration ruft diese Prüfung selbst auf.
 */
export async function requirePlatformAdminPage({
  twoFactorGate = true,
} = {}): Promise<SessionUser> {
  const user = await requirePageUser();
  if (!user.isPlatformAdmin) notFound();
  if (twoFactorGate) {
    const access = await getPlatformAccess(user.id);
    if (access === "denied") notFound();
    if (access === "two-factor-missing") redirect(PLATFORM_ACCOUNT_PATH);
  }
  return user;
}

/** Für Server Actions der Systemadministration: Recht frisch geprüft, Zwei-Faktor-Anmeldung Pflicht – sonst `FORBIDDEN`. */
export async function requirePlatformAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (!user.isPlatformAdmin) throw forbidden();
  await assertPlatformAccess(user.id);
  return user;
}
