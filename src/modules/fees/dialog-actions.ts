"use server";

import { z } from "zod";
import { trimmedIdString, trimmedOptionalIdString } from "@/lib/id-schema";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { requireTenantContext } from "@/server/tenancy/context";
import {
  getEntryPaymentDialogData,
  getPaymentDialogData,
  type EntryPaymentDialogData,
  type PaymentDialogData,
} from "./payments";

/**
 * Lesende Server Actions für die Fenster „Zahlung erfassen“ und „Beiträgen zuordnen“: Sie holen ihre Daten erst beim
 * Öffnen (eine Liste mit vielen Beiträgen lädt so nicht für jede Zeile alles vorab). Rechte prüft der Dienst
 * (`finance:manage`).
 */

export async function loadPaymentDialogAction(
  input: unknown,
): Promise<ActionResult<PaymentDialogData | null>> {
  return runAction(async () => {
    const target = parseInput(
      z.object({ chargeId: trimmedOptionalIdString, payerMemberId: trimmedOptionalIdString }),
      input,
    );
    return getPaymentDialogData(await requireTenantContext(), target);
  }, "payment-dialog-load");
}

export async function loadEntryPaymentDialogAction(
  input: unknown,
): Promise<ActionResult<EntryPaymentDialogData>> {
  return runAction(async () => {
    const { entryId } = parseInput(z.object({ entryId: trimmedIdString }), input);
    return getEntryPaymentDialogData(await requireTenantContext(), entryId);
  }, "entry-payment-dialog-load");
}
