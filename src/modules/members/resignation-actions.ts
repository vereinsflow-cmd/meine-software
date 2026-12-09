"use server";

import { revalidatePath } from "next/cache";
import { idSchema } from "@/lib/id-schema";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { requireTenantContext } from "@/server/tenancy/context";
import { resignationSettingsSchema } from "./resignation-schemas";
import {
  confirmResignation,
  declareResignation,
  updateResignationSettings,
  withdrawResignation,
} from "./resignation";

/** Server Actions „Austritt selbst erklären“ (ADR-0026). Die Rechte prüft der Dienst. */

export async function updateResignationSettingsAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await updateResignationSettings(
      await requireTenantContext(),
      parseInput(resignationSettingsSchema, input),
    );
    revalidatePath("/einstellungen");
    return undefined;
  }, "resignation-settings");
}

export async function declareResignationAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    await declareResignation(await requireTenantContext(), input);
    revalidatePath("/profil");
    revalidatePath("/profil/austritt");
    return undefined;
  }, "resignation-declare");
}

export async function withdrawResignationAction(): Promise<ActionResult> {
  return runAction(async () => {
    await withdrawResignation(await requireTenantContext());
    revalidatePath("/profil");
    revalidatePath("/profil/austritt");
    return undefined;
  }, "resignation-withdraw");
}

export async function confirmResignationAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id } = parseInput(idSchema, input);
    await confirmResignation(await requireTenantContext(), id);
    revalidatePath("/mitglieder", "layout");
    return undefined;
  }, "resignation-confirm");
}
