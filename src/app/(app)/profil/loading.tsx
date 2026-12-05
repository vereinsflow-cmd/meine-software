import {
  FormCardSkeleton,
  PageHeaderSkeleton,
  PageLoading,
} from "@/components/shared/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DevicesSkeleton,
  PasswordSkeleton,
  PersonalDataSkeleton,
  RowsSkeleton,
  TwoFactorSkeleton,
} from "@/modules/profile/components/account-skeletons";

/**
 * Ladezustand von „Mein Profil“: Kopf, darunter (höchstens 56 rem breit) die Abschnitte Persönliche Angaben, Meine
 * Vereine, Benachrichtigungen, Passwort ändern, Zwei-Faktor-Anmeldung und Angemeldete Geräte.
 */
export default function ProfileLoading() {
  return (
    <PageLoading label="Profil wird geladen …">
      <PageHeaderSkeleton actions={0} />
      <div className="grid max-w-4xl gap-6">
        <PersonalDataSkeleton />
        <FormCardSkeleton icon titleWidth="w-44">
          <RowsSkeleton rows={1} />
        </FormCardSkeleton>
        <FormCardSkeleton icon titleWidth="w-44">
          <div className="flex items-start gap-3">
            <Skeleton className="h-4.5 w-8 shrink-0 rounded-full" />
            <div className="grid flex-1 gap-1.5">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-4 w-4/5" />
            </div>
          </div>
        </FormCardSkeleton>
        <PasswordSkeleton />
        <TwoFactorSkeleton />
        <DevicesSkeleton />
      </div>
    </PageLoading>
  );
}
