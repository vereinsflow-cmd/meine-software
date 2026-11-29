"use server";

import { revalidatePath } from "next/cache";
import { parseInput } from "@/server/action";
import { runActionAndRefresh } from "@/server/action-refresh";
import { requireTenantContext } from "@/server/tenancy/context";
import { mandateCreateSchema, mandateRevokeSchema, sepaSettingsSchema } from "./schemas";
import {
  bookDebitCredit,
  bookDebitReturn,
  cancelDebitBatch,
  createDebitBatch,
  sendPrenotifications,
  submitDebitBatch,
} from "./debits";
import { createMandate, revokeMandate, updateSepaSettings } from "./service";

/** Lastschrift ändert die Finanzseiten und die Karten „Beitrag“ der Mitglieder. */
function refresh() {
  revalidatePath("/finanzen", "layout");
  revalidatePath("/mitglieder", "layout");
}

export async function updateSepaSettingsAction(input: unknown) {
  return runActionAndRefresh("sepa-settings", refresh, async () =>
    updateSepaSettings(await requireTenantContext(), parseInput(sepaSettingsSchema, input)),
  );
}

export async function createMandateAction(input: unknown) {
  return runActionAndRefresh("mandate-create", refresh, async () =>
    createMandate(await requireTenantContext(), parseInput(mandateCreateSchema, input)),
  );
}

export async function revokeMandateAction(input: unknown) {
  return runActionAndRefresh("mandate-revoke", refresh, async () =>
    revokeMandate(await requireTenantContext(), parseInput(mandateRevokeSchema, input)),
  );
}

export async function createDebitBatchAction(input: unknown) {
  return runActionAndRefresh("debit-create", refresh, async () =>
    createDebitBatch(await requireTenantContext(), input),
  );
}

export async function sendPrenotificationsAction(input: unknown) {
  return runActionAndRefresh("debit-prenotify", refresh, async () =>
    sendPrenotifications(await requireTenantContext(), input),
  );
}

export async function submitDebitBatchAction(input: unknown) {
  return runActionAndRefresh("debit-submit", refresh, async () =>
    submitDebitBatch(await requireTenantContext(), input),
  );
}

export async function cancelDebitBatchAction(input: unknown) {
  return runActionAndRefresh("debit-cancel", refresh, async () =>
    cancelDebitBatch(await requireTenantContext(), input),
  );
}

export async function bookDebitCreditAction(input: unknown) {
  return runActionAndRefresh("debit-credit", refresh, async () =>
    bookDebitCredit(await requireTenantContext(), input),
  );
}

export async function bookDebitReturnAction(input: unknown) {
  return runActionAndRefresh("debit-return", refresh, async () =>
    bookDebitReturn(await requireTenantContext(), input),
  );
}
