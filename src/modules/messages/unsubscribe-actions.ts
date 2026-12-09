"use server";

import { z } from "zod";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { notFound } from "@/server/errors";
import { unsubscribeCircularEmail } from "@/server/messages/circular-unsubscribe";

const tokenSchema = z.object({ token: z.string().min(20).max(100) });

/**
 * Rundschreiben per E-Mail abbestellen – über den Link aus der Mail, ohne Anmeldung (ADR-0031). Das Token (256 Bit, nur
 * als Hash gespeichert) ist der Nachweis. Ein Knopfdruck statt eines bloßen Aufrufs: Virenscanner, die Links vorab
 * öffnen, bestellen so nichts ab.
 */
export async function unsubscribeCircularAction(input: unknown): Promise<ActionResult> {
  return runAction(async () => {
    const { token } = parseInput(tokenSchema, input);
    if (!(await unsubscribeCircularEmail(token))) throw notFound("Der Abmeldelink");
    return undefined;
  }, "circular-unsubscribe");
}
