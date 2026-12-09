"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { idSchema, idString } from "@/lib/id-schema";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { requireTenantContext } from "@/server/tenancy/context";
import {
  customFieldFormSchema,
  customFieldMoveSchema,
  customFieldUpdateSchema,
} from "./custom-field-schemas";
import {
  archiveCustomField,
  createCustomField,
  deleteCustomField,
  moveCustomField,
  updateCustomField,
} from "./custom-fields";

/** Server Actions für die eigenen Mitgliederfelder (ADR-0028). Rechte prüft der Dienst. */
const refresh = () => {
  revalidatePath("/einstellungen");
  revalidatePath("/mitglieder");
};

export async function createCustomFieldAction(
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const data = parseInput(customFieldFormSchema, input);
    const result = await createCustomField(await requireTenantContext(), data);
    refresh();
    return result;
  }, "member-field-create");
}

export async function updateCustomFieldAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id, values } = parseInput(customFieldUpdateSchema, input);
    await updateCustomField(await requireTenantContext(), id, values);
    refresh();
    return undefined;
  }, "member-field-update");
}

export async function moveCustomFieldAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id, direction } = parseInput(customFieldMoveSchema, input);
    await moveCustomField(await requireTenantContext(), id, direction);
    refresh();
    return undefined;
  }, "member-field-move");
}

const archiveSchema = z.object({ id: idString, archived: z.boolean() });

export async function archiveCustomFieldAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id, archived } = parseInput(archiveSchema, input);
    await archiveCustomField(await requireTenantContext(), id, archived);
    refresh();
    return undefined;
  }, "member-field-archive");
}

export async function deleteCustomFieldAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id } = parseInput(idSchema, input);
    await deleteCustomField(await requireTenantContext(), id);
    refresh();
    return undefined;
  }, "member-field-delete");
}
