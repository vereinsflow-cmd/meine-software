"use server";

import { revalidatePath } from "next/cache";
import type { OfflineReach } from "@/lib/message-offline";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { requireTenantContext } from "@/server/tenancy/context";
import { addChatMembers } from "./chat-members";
import { assertChatRulesAccepted } from "./reports";
import { addChatMembersSchema, audienceSchema, idSchema, messageFormSchema } from "./schemas";
import { deleteMessage, discardDraft, previewRecipients, saveDraft, sendDraft } from "./service";

const refresh = () => {
  revalidatePath("/nachrichten");
  revalidatePath("/dashboard");
};

/** Speichert einen Entwurf (neu oder bestehend). */
export async function saveDraftAction(
  id: string | null,
  input: unknown,
): Promise<ActionResult<{ id: string }>> {
  return runAction(async () => {
    const data = parseInput(messageFormSchema, input);
    const result = await saveDraft(
      await requireTenantContext(),
      data,
      id ? parseInput(idSchema, { id }).id : undefined,
    );
    refresh();
    return result;
  }, "message-draft");
}

/**
 * Speichert (falls nötig) und sendet in einem Schritt. Scheitert der Versand, bleibt ein schon vorhandener Entwurf
 * erhalten; ein eben erst dafür angelegter wird verworfen (der Text steht ja noch im Chat bzw. Formular) – sonst läge
 * bei jedem Versuch ein weiterer Entwurf herum.
 */
export async function sendMessageAction(
  id: string | null,
  input: unknown,
): Promise<
  ActionResult<{
    id: string;
    recipients: number;
    unreachable: number;
    email: number;
    letters: number;
  }>
> {
  return runAction(async () => {
    const data = parseInput(messageFormSchema, input);
    const ctx = await requireTenantContext();
    // Vor dem ersten Schreiben die Nutzungsregeln bestätigen (ADR-0027).
    await assertChatRulesAccepted(ctx);
    const draftId = id ? parseInput(idSchema, { id }).id : undefined;
    const saved = await saveDraft(ctx, data, draftId);
    const sent = await sendDraft(ctx, saved.id).catch(async (error: unknown) => {
      if (!draftId) await discardDraft(ctx, saved.id);
      throw error;
    });
    refresh();
    return { id: saved.id, ...sent };
  }, "message-send");
}

export async function deleteMessageAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { id } = parseInput(idSchema, input);
    await deleteMessage(await requireTenantContext(), id);
    refresh();
    return undefined;
  }, "message-delete");
}

/**
 * Zählt die erreichbaren Empfänger, ohne etwas zu senden (Vorschau im Formular) – samt Kontaktwegen der Mitglieder ohne
 * Konto (ADR-0031; nur für Verein/Leitung, sonst `null`).
 */
export async function previewRecipientsAction(
  input: unknown,
): Promise<ActionResult<{ reachable: number; unreachable: number; offline: OfflineReach | null }>> {
  return runAction(async () => {
    const data = parseInput(audienceSchema, input);
    const preview = await previewRecipients(await requireTenantContext(), data, { offline: true });
    return { ...preview, offline: preview.offline ?? null };
  }, "message-preview");
}

/**
 * Fügt der Gruppe eines Chats Mitglieder hinzu (Abteilung bzw. zugesagte Teilnehmer) – Rechte prüft der Dienst. Auch die
 * Seiten der Abteilung bzw. Veranstaltung zeigen danach die neuen Mitglieder.
 */
export async function addChatMembersAction(
  input: unknown,
): Promise<ActionResult<{ added: number; messageId: string }>> {
  return runAction(async () => {
    const data = parseInput(addChatMembersSchema, input);
    const result = await addChatMembers(await requireTenantContext(), data);
    refresh();
    revalidatePath("/abteilungen", "layout");
    revalidatePath("/veranstaltungen", "layout");
    return result;
  }, "message-add-members");
}
