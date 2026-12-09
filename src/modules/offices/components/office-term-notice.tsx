import Link from "next/link";
import { BadgeCheckIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatCalendarDate } from "@/lib/dates";
import type { OfficeDto } from "../service";

/** Hinweis im Dashboard (ADR-0027): Amtszeiten, die in 90 Tagen enden oder schon abgelaufen sind. */
export function OfficeTermNotice({ offices }: { offices: OfficeDto[] }) {
  if (offices.length === 0) return null;
  return (
    <Alert>
      <BadgeCheckIcon aria-hidden="true" />
      <AlertTitle>
        {offices.length === 1 ? "Eine Amtszeit endet" : `${offices.length} Amtszeiten enden`} – Wahl
        auf die nächste Mitgliederversammlung setzen
      </AlertTitle>
      <AlertDescription>
        <ul className="list-disc pl-5">
          {offices.map((office) => (
            <li key={office.id}>
              {office.title} ({office.member.name}):{" "}
              {office.state === "ended" ? "abgelaufen am" : "endet am"}{" "}
              {formatCalendarDate(office.termEndsOn)}
            </li>
          ))}
        </ul>
        <Link href="/mitglieder/aemter" className="underline underline-offset-4">
          Zu den Ämtern
        </Link>
      </AlertDescription>
    </Alert>
  );
}
