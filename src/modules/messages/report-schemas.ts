import { z } from "zod";
import { CHAT_RULES_ADDITION_MAX, REPORT_REASONS } from "@/lib/chat-rules";
import { idString } from "@/lib/id-schema";

export const reportMessageSchema = z.object({
  messageId: idString,
  reason: z.enum(REPORT_REASONS, { message: "Bitte wähle einen Grund." }),
  note: z
    .string()
    .trim()
    .max(500, "Der Text ist zu lang (höchstens 500 Zeichen).")
    .optional()
    .transform((value) => (value ? value : undefined)),
});
export type ReportMessageFormInput = z.input<typeof reportMessageSchema>;
export type ReportMessageInput = z.output<typeof reportMessageSchema>;

export const chatRulesSettingsSchema = z.object({
  addition: z
    .string()
    .trim()
    .max(
      CHAT_RULES_ADDITION_MAX,
      `Der Zusatz ist zu lang (höchstens ${CHAT_RULES_ADDITION_MAX} Zeichen).`,
    )
    .optional()
    .transform((value) => (value ? value : undefined)),
});
export type ChatRulesSettingsFormInput = z.input<typeof chatRulesSettingsSchema>;
