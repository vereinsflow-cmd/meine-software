import type { Metadata } from "next";
import { headers } from "next/headers";
import { BuildingIcon } from "lucide-react";
import { AREA_ICON } from "@/components/shared/area-icons";
import { ClubLogo } from "@/components/shared/club-logo";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { ToneBadge } from "@/components/shared/status-badge";
import { isIosAppUserAgent } from "@/lib/app-mode";
import {
  AccountSection,
  DevicesSection,
  PasswordSection,
  PersonalDataSection,
  TwoFactorSection,
} from "@/modules/profile/components/account-sections";
import {
  EmailNotificationsSwitch,
  PushNotificationsSwitch,
} from "@/modules/profile/components/profile-forms";
import { getCurrentSession } from "@/server/auth/session";
import { getPublicPushKey } from "@/server/push/web-push";
import { getOwnAccount, listOwnSessions } from "@/server/auth/profile";
import { getTwoFactorOverview } from "@/server/auth/two-factor";
import { listUserClubs } from "@/server/tenancy/clubs";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Mein Profil" };

/** Eigenes Profil im Verein. Die Konto-Abschnitte teilt es mit „Mein Konto“ der Systemadministration (account-sections.tsx). */
export default async function ProfilePage() {
  const ctx = await requirePageContext();
  const session = await getCurrentSession();
  const inIosApp = isIosAppUserAgent((await headers()).get("user-agent"));
  const [account, sessions, clubs, twoFactor] = await Promise.all([
    getOwnAccount(ctx.userId),
    listOwnSessions(ctx.userId, session?.id ?? null),
    listUserClubs(ctx.userId),
    getTwoFactorOverview(ctx.userId),
  ]);

  return (
    <PageStack>
      <PageHeader
        title="Mein Profil"
        description="Deine Angaben, Benachrichtigungen, dein Passwort, die Zwei-Faktor-Anmeldung und die Geräte, auf denen du angemeldet bist."
      />
      <div className="grid max-w-4xl gap-6">
        <PersonalDataSection
          account={account}
          description="Diesen Namen sehen andere in der Anwendung, z. B. bei Nachrichten und im Änderungsprotokoll."
          note="Aus Sicherheitsgründen kannst du die E-Mail-Adresse nicht selbst ändern – wende dich dafür an die Vereinsadministration. Deine Mitgliedsdaten im Verein (Anschrift, Telefon …) pflegt der Vorstand; unter „Datenschutz“ siehst du, was gespeichert ist."
        />

        <AccountSection id="p-vereine" icon={<BuildingIcon />} title="Meine Vereine">
          <ul className="divide-y rounded-lg border">
            {clubs.map((club) => (
              <li
                key={club.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <ClubLogo name={club.name} logoUrl={club.logoUrl} size="sm" />
                  <span className="truncate font-medium">{club.name}</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="text-muted-foreground">{club.roleName}</span>
                  {club.id === ctx.clubId && <ToneBadge tone="info">Aktiv</ToneBadge>}
                </span>
              </li>
            ))}
          </ul>
        </AccountSection>

        <AccountSection
          id="p-benachrichtigungen"
          icon={<AREA_ICON.benachrichtigungen />}
          title="Benachrichtigungen"
        >
          <div className="grid gap-5">
            <EmailNotificationsSwitch enabled={account.emailNotifications} />
            {/* In der iPhone-App gibt es kein Web-Push (siehe `PushSupport` in lib/push-client.ts) – dort ohne Schalter. */}
            {!inIosApp && <PushNotificationsSwitch publicKey={getPublicPushKey()} />}
          </div>
        </AccountSection>

        <PasswordSection />
        <TwoFactorSection overview={twoFactor} />
        <DevicesSection sessions={sessions} />
      </div>
    </PageStack>
  );
}
