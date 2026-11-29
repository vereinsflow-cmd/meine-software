"use server";

import { revalidatePath } from "next/cache";
import { parseInput } from "@/server/action";
import { runActionAndRefresh } from "@/server/action-refresh";
import { requireTenantContext } from "@/server/tenancy/context";
import { mandateCreateSchema, mandateRevokeSchema, sepaSettingsSchema } from "./schemas";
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
