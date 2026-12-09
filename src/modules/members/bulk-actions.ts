"use server";

import { revalidatePath } from "next/cache";
import { runAction, type ActionResult } from "@/server/action";
import { requireTenantContext } from "@/server/tenancy/context";
import type { BulkPreview, BulkReport } from "./bulk-schemas";
import { previewBulk, runBulk } from "./bulk";

/** Server Actions der Sammelbearbeitung (ADR-0029). Rechte, Obergrenze und Prüfung je Mitglied macht der Dienst. */

export async function previewBulkAction(input: unknown): Promise<ActionResult<BulkPreview>> {
  return runAction(
    async () => previewBulk(await requireTenantContext(), input),
    "members-bulk-preview",
  );
}

export async function runBulkAction(input: unknown): Promise<ActionResult<BulkReport>> {
  return runAction(async () => {
    const report = await runBulk(await requireTenantContext(), input);
    revalidatePath("/mitglieder", "layout");
    return report;
  }, "members-bulk-run");
}
