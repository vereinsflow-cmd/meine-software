"use server";

import { revalidatePath } from "next/cache";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { requireTenantContext } from "@/server/tenancy/context";
import { trashItemSchema } from "./schemas";
import { purgeFromTrash, restoreFromTrash } from "./service";

const refresh = () => {
  revalidatePath("/papierkorb");
  revalidatePath("/dokumente");
  revalidatePath("/veranstaltungen");
  revalidatePath("/aufgaben");
};

export async function restoreTrashItemAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { kind, id } = parseInput(trashItemSchema, input);
    await restoreFromTrash(await requireTenantContext(), kind, id);
    refresh();
    return undefined;
  }, "trash-restore");
}

export async function purgeTrashItemAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { kind, id } = parseInput(trashItemSchema, input);
    await purgeFromTrash(await requireTenantContext(), kind, id);
    refresh();
    return undefined;
  }, "trash-purge");
}
