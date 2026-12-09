"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { idString } from "@/lib/id-schema";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { requireTenantContext } from "@/server/tenancy/context";
import { chatRulesSettingsSchema, reportMessageSchema } from "./report-schemas";
import { acceptChatRules, closeReport, reportMessage, updateChatRulesAddition } from "./reports";

export async function reportMessageAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = parseInput(reportMessageSchema, input);
    await reportMessage(await requireTenantContext(), data);
    revalidatePath("/nachrichten/meldungen");
    return undefined;
  }, "message-report");
}

export async function closeReportAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id, hide } = parseInput(z.object({ id: idString, hide: z.boolean() }), input);
    await closeReport(await requireTenantContext(), id, { hide });
    revalidatePath("/nachrichten/meldungen");
    revalidatePath("/nachrichten");
    return undefined;
  }, "message-report-close");
}

export async function acceptChatRulesAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { version } = parseInput(z.object({ version: z.string().min(1).max(64) }), input);
    await acceptChatRules(await requireTenantContext(), version);
    revalidatePath("/nachrichten");
    return undefined;
  }, "chat-rules-accept");
}

export async function updateChatRulesAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { addition } = parseInput(chatRulesSettingsSchema, input);
    await updateChatRulesAddition(await requireTenantContext(), addition);
    revalidatePath("/einstellungen");
    return undefined;
  }, "chat-rules-update");
}
