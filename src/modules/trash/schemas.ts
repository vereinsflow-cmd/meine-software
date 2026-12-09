import { z } from "zod";
import { idString } from "@/lib/id-schema";

export const TRASH_KINDS = ["document", "event", "task"] as const;

export const trashItemSchema = z.object({
  kind: z.enum(TRASH_KINDS),
  id: idString,
});
