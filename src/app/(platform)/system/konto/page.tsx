import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlertIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DevicesSection,
  PasswordSection,
  PersonalDataSection,
  TwoFactorSection,
} from "@/modules/profile/components/account-sections";
import { getOwnAccount, listOwnSessions } from "@/server/auth/profile";
import { getCurrentSession } from "@/server/auth/session";
import { getTwoFactorOverview } from "@/server/auth/two-factor";
import { requirePlatformAdminPage } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Mein Konto" };

/**
 * „Mein Konto“ der Systemadministration – für Plattform-Administratoren auch ohne Verein („Mein Profil“ im Vereinsbereich
 * braucht einen Verein). Dieselben Abschnitte wie dort (account-sections.tsx), ohne Vereine und Benachrichtigungen.
 *
 * Die Zwei-Faktor-Anmeldung steht zuerst: Sie ist hier Pflicht (server/platform/access.ts). Bis sie eingeschaltet ist, leitet
 * jede andere Seite der Systemadministration hierher um – diese Seite selbst prüft deshalb ohne `twoFactorGate`.
 */
export default async function PlatformAccountPage() {
  const user = await requirePlatformAdminPage({ twoFactorGate: false });
  const session = await getCurrentSession();
  const [account, sessions, twoFactor] = await Promise.all([
    getOwnAccount(user.id),
    listOwnSessions(user.id, session?.id ?? null),
    getTwoFactorOverview(user.id),
  ]);
  const secured = twoFactor.enabledAt !== null;

  return (
    <PageStack>
      <PageHeader
        title="Mein Konto"
        description="Zwei-Faktor-Anmeldung, Passwort, angemeldete Geräte und dein Name."
        actions={
          secured && (
            <Button asChild variant="outline">
              <Link href="/system">Zur Systemadministration</Link>
            </Button>
          )
        }
      />
      <div className="grid max-w-4xl gap-6">
        {!secured && (
          <Alert variant="warning">
            <ShieldAlertIcon />
            <AlertDescription>
              Die Zwei-Faktor-Anmeldung ist für die Systemadministration Pflicht. Richte sie hier
              ein, dann geht es weiter.
            </AlertDescription>
          </Alert>
        )}
        <TwoFactorSection overview={twoFactor} />
        <PasswordSection />
        <DevicesSection sessions={sessions} />
        <PersonalDataSection
          account={account}
          description="Diesen Namen sehen andere, z. B. im Änderungsprotokoll."
          note="Die E-Mail-Adresse ist dein Anmeldename. Du kannst sie hier nicht ändern."
        />
      </div>
    </PageStack>
  );
}
