import { PageHeaderSkeleton, PageLoading } from "@/components/shared/page-skeletons";
import {
  DevicesSkeleton,
  PasswordSkeleton,
  PersonalDataSkeleton,
  TwoFactorSkeleton,
} from "@/modules/profile/components/account-skeletons";

/**
 * Ladezustand von „Mein Konto“ (Systemadministration): Kopf mit „Zur Systemadministration“, darunter Zwei-Faktor-Anmeldung,
 * Passwort ändern, Angemeldete Geräte und Persönliche Angaben – sonst zeigte der Ladezustand der Vereinsliste.
 */
export default function PlatformAccountLoading() {
  return (
    <PageLoading label="Konto wird geladen …">
      <PageHeaderSkeleton actions={1} />
      <div className="grid max-w-4xl gap-6">
        <TwoFactorSkeleton />
        <PasswordSkeleton />
        <DevicesSkeleton />
        <PersonalDataSkeleton />
      </div>
    </PageLoading>
  );
}
