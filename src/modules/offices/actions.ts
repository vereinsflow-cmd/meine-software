"use server";

import { revalidatePath } from "next/cache";
import { idSchema } from "@/lib/id-schema";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { requireTenantContext } from "@/server/tenancy/context";
import { officeFormSchema, officeUpdateSchema } from "./schemas";
import { createOffice, deleteOffice, updateOffice } from "./service";

const refresh = () => {
  revalidatePath("/mitglieder/aemter");
  revalidatePath("/dashboard");
};

export async function createOfficeAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const data = parseInput(officeFormSchema, input);
    const result = await createOffice(await requireTenantContext(), data);
    refresh();
    return result;
  }, "office-create");
}

export async function updateOfficeAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id, values } = parseInput(officeUpdateSchema, input);
    await updateOffice(await requireTenantContext(), id, values);
    refresh();
    return undefined;
  }, "office-update");
}

export async function deleteOfficeAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id } = parseInput(idSchema, input);
    await deleteOffice(await requireTenantContext(), id);
    refresh();
    return undefined;
  }, "office-delete");
}
