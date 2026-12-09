"use server";

import { revalidatePath } from "next/cache";
import { idSchema } from "@/lib/id-schema";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { requireTenantContext } from "@/server/tenancy/context";
import { pollFormSchema, voteSchema } from "./schemas";
import { closePoll, createPoll, deletePoll, vote } from "./service";

const refresh = (id?: string) => {
  revalidatePath("/umfragen");
  if (id) revalidatePath(`/umfragen/${id}`);
  revalidatePath("/dashboard");
};

export async function createPollAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const data = parseInput(pollFormSchema, input);
    const result = await createPoll(await requireTenantContext(), data);
    refresh();
    return result;
  }, "poll-create");
}

export async function votePollAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const data = parseInput(voteSchema, input);
    await vote(await requireTenantContext(), data);
    refresh(data.pollId);
    return undefined;
  }, "poll-vote");
}

export async function closePollAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id } = parseInput(idSchema, input);
    await closePoll(await requireTenantContext(), id);
    refresh(id);
    return undefined;
  }, "poll-close");
}

export async function deletePollAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id } = parseInput(idSchema, input);
    await deletePoll(await requireTenantContext(), id);
    refresh();
    return undefined;
  }, "poll-delete");
}
