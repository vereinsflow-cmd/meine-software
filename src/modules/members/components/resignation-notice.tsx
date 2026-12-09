import Link from "next/link";
import { LogOutIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { formatCalendarDate, formatDateTime } from "@/lib/dates";
import type { PendingResignation, ResignationView } from "../resignation";
import { ConfirmResignationButton } from "./resignation-forms";

/** Am Mitglied: offene oder bestätigte Austrittserklärung, offene mit „Austritt bestätigen“. */
export function MemberResignationNotice({
  resignation,
  memberName,
}: {
  resignation: ResignationView | null;
  memberName: string;
}) {
  if (!resignation) return null;
  const effective = formatCalendarDate(resignation.effectiveOn);
  return (
    <Alert variant="warning" aria-label="Austrittserklärung">
      <LogOutIcon aria-hidden="true" />
      <AlertTitle>
        {resignation.status === "PENDING"
          ? `Austritt erklärt zum ${effective} – noch nicht bestätigt`
          : `Austritt zum ${effective} bestätigt`}
      </AlertTitle>
      <AlertDescription className="grid gap-2">
        <p>
          Erklärt in der App am {formatDateTime(resignation.declaredAt)} Uhr (Austritt{" "}
          {resignation.rule}).
          {resignation.reason && <> Grund: „{resignation.reason}“</>}
        </p>
        {resignation.status === "PENDING" && (
          <div>
            <ConfirmResignationButton
              id={resignation.id}
              memberName={memberName}
              effectiveLabel={effective}
            />
          </div>
        )}
      </AlertDescription>
    </Alert>
  );
}

/** In der Mitgliederliste: offene Austrittserklärungen mit Verweis auf das Mitglied. */
export function PendingResignationsNotice({ items }: { items: PendingResignation[] }) {
  if (items.length === 0) return null;
  return (
    <Alert variant="warning" aria-label="Offene Austrittserklärungen">
      <LogOutIcon aria-hidden="true" />
      <AlertTitle>
        {items.length === 1
          ? "1 offene Austrittserklärung"
          : `${items.length} offene Austrittserklärungen`}
      </AlertTitle>
      <AlertDescription>
        <ul className="grid gap-1">
          {items.map((item) => (
            <li key={item.id}>
              <Link
                href={`/mitglieder/${item.memberId}`}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {item.memberName}
              </Link>{" "}
              – zum {formatCalendarDate(item.effectiveOn)}, erklärt am{" "}
              {formatCalendarDate(item.declaredAt)}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
