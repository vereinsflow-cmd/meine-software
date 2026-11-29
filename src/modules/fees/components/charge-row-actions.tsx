"use client";

import { BanknoteIcon, EllipsisIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMoreActions } from "@/components/shared/more-actions";
import { PaymentDialog } from "./payment-dialogs";
import { VoidChargeDialog } from "./run-actions";

/**
 * Menü „⋯“ eines offenen Beitrags in der Liste: „Zahlung erfassen“ und – solange nichts bezahlt ist – „Streichen“.
 */
export function ChargeRowActions({
  id,
  number,
  debtorName,
  unpaid,
}: {
  id: string;
  number: string;
  debtorName: string;
  /** Noch nichts bezahlt – dann lässt er sich streichen. */
  unpaid: boolean;
}) {
  const { triggerRef, show, dialog } = useMoreActions<"payment" | "void">();
  const payment = dialog("payment");
  const voiding = dialog("void");
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon-sm"
            aria-label={`Aktionen für Beitrag ${number} (${debtorName})`}
          >
            <EllipsisIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          collisionPadding={16}
          className="min-w-52 [&>[data-slot=dropdown-menu-item]]:gap-2 [&>[data-slot=dropdown-menu-item]]:py-2"
        >
          <DropdownMenuItem onSelect={() => show("payment")}>
            <BanknoteIcon /> Zahlung erfassen
          </DropdownMenuItem>
          {unpaid && (
            <DropdownMenuItem onSelect={() => show("void")}>
              <XIcon /> Streichen
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <PaymentDialog target={{ chargeId: id }} {...payment} />
      {unpaid && <VoidChargeDialog id={id} number={number} {...voiding} />}
    </>
  );
}
