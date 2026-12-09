import Link from "next/link";
import { UserPenIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/** Hinweis im Dashboard (ADR-0029): offene Änderungsanträge, die man selbst entscheiden darf. */
export function ChangeRequestNotice({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <Alert>
      <UserPenIcon aria-hidden="true" />
      <AlertTitle>
        {count === 1
          ? "Ein Mitglied hat eine Änderung seiner Daten beantragt"
          : `${count} offene Änderungsanträge von Mitgliedern`}
      </AlertTitle>
      <AlertDescription>
        <p>Bitte prüfen und übernehmen oder ablehnen.</p>
        <Link href="/mitglieder/aenderungen" className="underline underline-offset-4">
          Zu den Änderungsanträgen
        </Link>
      </AlertDescription>
    </Alert>
  );
}
