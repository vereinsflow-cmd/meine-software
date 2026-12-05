import {
  KeyRoundIcon,
  MonitorSmartphoneIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { AREA_ICON } from "@/components/shared/area-icons";
import { DescriptionList } from "@/components/shared/description-list";
import { QrCode } from "@/components/shared/qr-code";
import { ToneBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate, formatDateTime } from "@/lib/dates";
import type { OwnAccount, SessionInfo } from "@/server/auth/profile";
import { formatTotpSecret } from "@/server/auth/totp";
import type { TwoFactorOverview } from "@/server/auth/two-factor";
import { ChangePasswordForm, ProfileNameForm, SessionList } from "./profile-forms";
import {
  DisableTwoFactorDialog,
  ManualKey,
  RenewRecoveryCodesDialog,
  StartTwoFactorButton,
  TwoFactorSetup,
} from "./two-factor";

/**
 * Abschnitte der eigenen Kontoseite – gemeinsam für „Mein Profil“ im Verein (`/profil`) und „Mein Konto“ der
 * Systemadministration (`/system/konto`, auch für Plattform-Administratoren ohne Verein). Serverkomponenten; die Formulare darin
 * (profile-forms.tsx, two-factor.tsx) wirken nur auf das eigene Konto und brauchen keinen Verein.
 */

export function AccountSection({
  id,
  icon,
  title,
  description,
  children,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <Card>
        <CardHeader>
          <CardTitle
            id={id}
            role="heading"
            aria-level={2}
            className="flex items-center gap-2 text-base [&_svg]:size-4"
          >
            <span aria-hidden="true">{icon}</span> {title}
          </CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </section>
  );
}

/** Name ändern, dazu Anmeldename, Erstellungsdatum und letzte Anmeldung. `note` erklärt, wer die E-Mail-Adresse ändert. */
export function PersonalDataSection({
  account,
  description,
  note,
}: {
  account: OwnAccount;
  description: string;
  note: React.ReactNode;
}) {
  return (
    <AccountSection
      id="p-angaben"
      icon={<AREA_ICON.profil />}
      title="Persönliche Angaben"
      description={description}
    >
      <div className="grid gap-6">
        <ProfileNameForm firstName={account.firstName} lastName={account.lastName} />
        <DescriptionList
          items={[
            { label: "E-Mail-Adresse (Anmeldename)", value: account.email },
            { label: "Konto erstellt", value: formatDate(account.createdAt) },
            {
              label: "Letzte Anmeldung",
              value: account.lastLoginAt ? `${formatDateTime(account.lastLoginAt)} Uhr` : null,
            },
          ]}
        />
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
    </AccountSection>
  );
}

export function PasswordSection() {
  return (
    <AccountSection
      id="p-passwort"
      icon={<KeyRoundIcon />}
      title="Passwort ändern"
      description="Nach der Änderung werden alle anderen Geräte abgemeldet."
    >
      <ChangePasswordForm />
    </AccountSection>
  );
}

/** Inhalt des Abschnitts „Zwei-Faktor-Anmeldung“ je nach Stand: aus, angefangen, eingeschaltet. */
function TwoFactorStatus({ overview }: { overview: TwoFactorOverview }) {
  if (overview.enabledAt) {
    const left = overview.recoveryCodesLeft;
    return (
      <div className="grid gap-4">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <ToneBadge tone="success">Eingeschaltet</ToneBadge>
          <span>seit {formatDateTime(overview.enabledAt)} Uhr</span>
        </p>
        {left === 0 ? (
          // Keine Codes mehr: Wer jetzt das Handy verliert, kommt nicht mehr ins Konto – deutlicher als „bald“.
          <Alert variant="warning">
            <TriangleAlertIcon />
            <AlertDescription>
              Du hast keine Wiederherstellungscodes mehr. Erstelle jetzt neue, damit du auch ohne
              Handy in dein Konto kommst.
            </AlertDescription>
          </Alert>
        ) : (
          <p className="text-sm">
            {left === 1
              ? "Du hast noch 1 Wiederherstellungscode."
              : `Du hast noch ${left} Wiederherstellungscodes.`}{" "}
            {left <= 3 && (
              <span className="text-amber-700 dark:text-amber-300">
                Erstelle bald neue, damit du auch ohne Handy in dein Konto kommst.
              </span>
            )}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <RenewRecoveryCodesDialog />
          <DisableTwoFactorDialog />
        </div>
      </div>
    );
  }

  if (overview.pending) {
    // Schritt 1 (QR-Code, Schlüssel) entsteht auf dem Server; `TwoFactorSetup` blendet ihn aus, sobald die Codes dastehen.
    return (
      <TwoFactorSetup
        scan={
          <>
            <p className="text-sm text-muted-foreground">
              Öffne eine Authenticator-App (zum Beispiel Google Authenticator, Microsoft
              Authenticator oder 2FAS), wähle „Konto hinzufügen“ und scanne den Code.
            </p>
            <div className="grid gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
              <QrCode
                value={overview.pending.otpauthUrl}
                label="QR-Code für die Authenticator-App"
                className="size-44 rounded-lg ring-1 ring-foreground/10"
              />
              <ManualKey
                secret={overview.pending.secret}
                formatted={formatTotpSecret(overview.pending.secret)}
              />
            </div>
          </>
        }
      />
    );
  }

  return (
    <div className="grid gap-4">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <ToneBadge tone="neutral">Nicht eingerichtet</ToneBadge>
        <span className="text-muted-foreground">
          Du brauchst dafür eine Authenticator-App auf dem Handy. Das Einrichten dauert etwa zwei
          Minuten.
        </span>
      </p>
      <div>
        <StartTwoFactorButton />
      </div>
    </div>
  );
}

export function TwoFactorSection({ overview }: { overview: TwoFactorOverview }) {
  return (
    <AccountSection
      id="p-2fa"
      icon={<ShieldCheckIcon />}
      title="Zwei-Faktor-Anmeldung"
      description="Bei der Anmeldung fragt VereinsFlow zusätzlich zum Passwort nach einem Code aus einer App auf deinem Handy. So bleibt dein Konto geschützt, auch wenn jemand dein Passwort kennt."
    >
      <TwoFactorStatus overview={overview} />
    </AccountSection>
  );
}

export function DevicesSection({ sessions }: { sessions: SessionInfo[] }) {
  return (
    <AccountSection
      id="p-geraete"
      icon={<MonitorSmartphoneIcon />}
      title="Angemeldete Geräte"
      description="Erkennst du ein Gerät nicht wieder, melde es ab und ändere dein Passwort."
    >
      <SessionList
        sessions={sessions.map((s) => ({
          id: s.id,
          current: s.current,
          device: s.device,
          ipPrefix: s.ipPrefix,
          createdAt: s.createdAt.toISOString(),
          lastSeenAt: s.lastSeenAt.toISOString(),
        }))}
      />
    </AccountSection>
  );
}
