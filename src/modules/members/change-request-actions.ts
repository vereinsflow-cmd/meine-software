"use server";

import { revalidatePath } from "next/cache";
import { idSchema } from "@/lib/id-schema";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { requireTenantContext } from "@/server/tenancy/context";
import { selfServiceSettingsSchema } from "./change-request-schemas";
import {
  approveChangeRequest,
  rejectChangeRequest,
  requestBankChange,
  requestContactChange,
  updateSelfServiceSettings,
  withdrawChangeRequest,
  type ContactRequestResult,
} from "./change-requests";

/** Server Actions „Selbstpflege mit Freigabe“ (ADR-0029). Rechte und Prüfungen macht der Dienst. */

const refreshMember = () => {
  revalidatePath("/profil");
  revalidatePath("/profil/daten");
};

export async function requestContactChangeAction(
  input: unknown,
): Promise<ActionResult<ContactRequestResult>> {
  return runAction(async () => {
    const result = await requestContactChange(await requireTenantContext(), input);
    refreshMember();
    return result;
  }, "change-request-contact");
}

export async function requestBankChangeAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await requestBankChange(await requireTenantContext(), input);
    refreshMember();
    return undefined;
  }, "change-request-bank");
}

export async function withdrawChangeRequestAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id } = parseInput(idSchema, input);
    await withdrawChangeRequest(await requireTenantContext(), id);
    refreshMember();
    return undefined;
  }, "change-request-withdraw");
}

export async function approveChangeRequestAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id } = parseInput(idSchema, input);
    await approveChangeRequest(await requireTenantContext(), id);
    revalidatePath("/mitglieder", "layout");
    return undefined;
  }, "change-request-approve");
}

export async function rejectChangeRequestAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await rejectChangeRequest(await requireTenantContext(), input);
    revalidatePath("/mitglieder", "layout");
    return undefined;
  }, "change-request-reject");
}

export async function updateSelfServiceSettingsAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await updateSelfServiceSettings(
      await requireTenantContext(),
      parseInput(selfServiceSettingsSchema, input),
    );
    revalidatePath("/einstellungen");
    return undefined;
  }, "self-service-settings");
}
