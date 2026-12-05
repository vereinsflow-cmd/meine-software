import "server-only";
import {
  PLATFORM_TWO_FACTOR_REQUIRED,
  platformAccess,
  type PlatformAccess,
} from "@/modules/platform/access";
import { prisma } from "@/server/db/client";
import { forbidden } from "@/server/errors";

/**
 * Zugang zur Systemadministration (Regel: modules/platform/access.ts) – immer frisch aus der Datenbank, nicht aus dem
 * Sitzungsobjekt: Ein entzogenes Recht und eine ausgeschaltete Zwei-Faktor-Anmeldung gelten sofort, auch in einer bestehenden
 * Sitzung.
 *
 * Eine eingeschaltete Zwei-Faktor-Anmeldung genügt auch für die laufende Sitzung: Eingeschaltet wird nur mit Passwort und Code,
 * dabei enden alle anderen Sitzungen (two-factor.ts) – jede neue verlangt bei der Anmeldung den Code.
 */
export async function getPlatformAccess(userId: string): Promise<PlatformAccess> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isPlatformAdmin: true, disabledAt: true, deletedAt: true, totpEnabledAt: true },
  });
  return platformAccess(user);
}

/** Für Server Actions und Fachfunktionen der Plattform: ohne Zugang `FORBIDDEN` – ohne Zwei-Faktor mit Hinweis darauf. */
export async function assertPlatformAccess(userId: string): Promise<void> {
  const access = await getPlatformAccess(userId);
  if (access === "denied") throw forbidden();
  if (access === "two-factor-missing") throw forbidden(PLATFORM_TWO_FACTOR_REQUIRED);
}
