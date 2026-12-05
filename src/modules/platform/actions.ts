"use server";

import { revalidatePath } from "next/cache";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { createClubWithAdmin, reinviteClubAdmin, setClubActive } from "@/server/platform/clubs";
import { requirePlatformAdmin } from "@/server/tenancy/context";
import { clubStatusSchema, createClubSchema, reinviteClubAdminSchema } from "./schemas";

export async function createClubAction(input: unknown): Promise<ActionResult<{ clubId: string }>> {
  return runAction(async () => {
    const actor = await requirePlatformAdmin();
    const result = await createClubWithAdmin(actor, parseInput(createClubSchema, input));
    revalidatePath("/system");
    return result;
  }, "platform-club-create");
}

export async function setClubStatusAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requirePlatformAdmin();
    const { clubId, active } = parseInput(clubStatusSchema, input);
    await setClubActive(actor, clubId, active);
    revalidatePath("/system");
    return undefined;
  }, "platform-club-status");
}

/** Ersten Administrator neu einladen; liefert die Adresse für die Bestätigung („Einladung an … verschickt“). */
export async function reinviteClubAdminAction(
  input: unknown,
): Promise<ActionResult<{ email: string }>> {
  return runAction(async () => {
    const actor = await requirePlatformAdmin();
    const { email } = await reinviteClubAdmin(actor, parseInput(reinviteClubAdminSchema, input));
    revalidatePath("/system");
    return { email };
  }, "platform-admin-reinvite");
}
