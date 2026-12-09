"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { setCircularEmailAction } from "../actions";

/**
 * Rundschreiben per E-Mail für ein Mitglied ohne Konto erlauben oder abbestellen (ADR-0031). Abbestellt: Rundschreiben
 * kommen als Brief.
 */
export function CircularEmailToggle({ memberId, allowed }: { memberId: string; allowed: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await setCircularEmailAction({ id: memberId, allowed: !allowed });
          if (!result.ok) {
            toast.error(result.error.message);
            return;
          }
          toast.success(
            allowed
              ? "Rundschreiben kommen jetzt per Brief."
              : "Rundschreiben kommen wieder per E-Mail.",
          );
          router.refresh();
        })
      }
    >
      {allowed ? "Abbestellen" : "Wieder per E-Mail"}
    </Button>
  );
}
