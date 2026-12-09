import Link from "next/link";
import { VoteIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/** Hinweis im Dashboard (ADR-0032): offene Umfragen, bei denen man noch nicht abgestimmt hat. */
export function OpenPollsNotice({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <Alert>
      <VoteIcon aria-hidden="true" />
      <AlertTitle>
        {count === 1
          ? "Eine offene Umfrage wartet auf deine Stimme"
          : `${count} offene Umfragen warten auf deine Stimme`}
      </AlertTitle>
      <AlertDescription>
        <Link href="/umfragen" className="underline underline-offset-4">
          Zu den Umfragen
        </Link>
      </AlertDescription>
    </Alert>
  );
}
