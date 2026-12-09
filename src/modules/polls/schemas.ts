import { z } from "zod";
import { idString } from "@/lib/id-schema";

/** Umfragen und Terminfindung (ADR-0032): Eingaben für Formular und Server Actions. */

export const POLL_KINDS = ["CHOICE", "SCHEDULING"] as const;
export type PollKind = (typeof POLL_KINDS)[number];

export const POLL_AUDIENCES = ["ALL_MEMBERS", "DEPARTMENT", "EVENT_PARTICIPANTS"] as const;
export type PollAudience = (typeof POLL_AUDIENCES)[number];

export const POLL_RESULT_VISIBILITIES = [
  "ALWAYS",
  "AFTER_VOTE",
  "AFTER_CLOSE",
  "CREATOR_ONLY",
] as const;
export type PollResultVisibility = (typeof POLL_RESULT_VISIBILITIES)[number];

export const POLL_ANSWERS = ["YES", "MAYBE", "NO"] as const;
export type PollAnswer = (typeof POLL_ANSWERS)[number];

export const POLL_KIND_LABEL: Record<PollKind, string> = {
  CHOICE: "Umfrage",
  SCHEDULING: "Terminfindung",
};

export const POLL_AUDIENCE_LABEL: Record<PollAudience, string> = {
  ALL_MEMBERS: "Alle Mitglieder",
  DEPARTMENT: "Eine Abteilung",
  EVENT_PARTICIPANTS: "Teilnehmer einer Veranstaltung",
};

export const POLL_RESULT_LABEL: Record<PollResultVisibility, string> = {
  ALWAYS: "Sofort für alle",
  AFTER_VOTE: "Nach der eigenen Abstimmung",
  AFTER_CLOSE: "Erst nach dem Ende",
  CREATOR_ONLY: "Nur für mich (Ersteller)",
};

export const POLL_ANSWER_LABEL: Record<PollAnswer, string> = {
  YES: "Ja",
  MAYBE: "Vielleicht",
  NO: "Nein",
};

/** Beendete Umfragen werden so viele Monate nach dem Ende von selbst gelöscht (Job „retention“, ADR-0032). */
export const POLL_RETENTION_MONTHS = 12;

/** Mindestens 2, höchstens so viele Antwortmöglichkeiten. */
export const POLL_MAX_OPTIONS = 20;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const optionSchema = z.object({
  label: z.string().trim().max(200, "Höchstens 200 Zeichen."),
  date: z.string().trim(),
  time: z.string().trim(),
});

export const pollFormSchema = z
  .object({
    kind: z.enum(POLL_KINDS),
    title: z
      .string()
      .trim()
      .min(1, "Bitte gib eine Frage ein.")
      .max(200, "Die Frage ist zu lang (höchstens 200 Zeichen)."),
    description: z
      .string()
      .trim()
      .max(2000, "Höchstens 2000 Zeichen.")
      .optional()
      .transform((v) => v || undefined),
    audience: z.enum(POLL_AUDIENCES),
    departmentId: z
      .string()
      .max(64)
      .optional()
      .transform((v) => v || undefined),
    eventId: z
      .string()
      .max(64)
      .optional()
      .transform((v) => v || undefined),
    multipleChoice: z.boolean(),
    anonymous: z.boolean(),
    resultVisibility: z.enum(POLL_RESULT_VISIBILITIES),
    closesDate: z.string().trim().regex(DATE_RE, "Bitte gib ein Datum ein."),
    closesTime: z.string().trim().regex(TIME_RE, "Bitte gib eine Uhrzeit ein."),
    options: z.array(optionSchema).max(POLL_MAX_OPTIONS, `Höchstens ${POLL_MAX_OPTIONS} Optionen.`),
  })
  .superRefine((v, ctx) => {
    if (v.audience === "DEPARTMENT" && !v.departmentId)
      ctx.addIssue({
        code: "custom",
        path: ["departmentId"],
        message: "Bitte wähle eine Abteilung.",
      });
    if (v.audience === "EVENT_PARTICIPANTS" && !v.eventId)
      ctx.addIssue({
        code: "custom",
        path: ["eventId"],
        message: "Bitte wähle eine Veranstaltung.",
      });
    let filled = 0;
    v.options.forEach((option, index) => {
      if (v.kind === "CHOICE") {
        if (option.label) filled += 1;
        return;
      }
      if (!option.date && !option.time) return;
      if (!DATE_RE.test(option.date))
        ctx.addIssue({
          code: "custom",
          path: ["options", index, "date"],
          message: "Bitte gib ein Datum ein.",
        });
      else if (!TIME_RE.test(option.time))
        ctx.addIssue({
          code: "custom",
          path: ["options", index, "time"],
          message: "Bitte gib eine Uhrzeit ein.",
        });
      else filled += 1;
    });
    if (filled < 2)
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message:
          v.kind === "CHOICE"
            ? "Bitte gib mindestens zwei Antworten ein."
            : "Bitte gib mindestens zwei Termine ein.",
      });
  });
export type PollFormInput = z.input<typeof pollFormSchema>;
export type PollInput = z.output<typeof pollFormSchema>;

const emptyOption = () => ({ label: "", date: "", time: "" });

/** Leeres Formular; `closesDate` = Vorschlag für das Ende (bewusst hier, Server-Seiten rufen es auf). */
export function emptyPoll(closesDate: string, kind: PollKind = "CHOICE"): PollFormInput {
  return {
    kind,
    title: "",
    description: "",
    audience: "ALL_MEMBERS",
    departmentId: "",
    eventId: "",
    multipleChoice: false,
    anonymous: false,
    resultVisibility: "ALWAYS",
    closesDate,
    closesTime: "18:00",
    options: [emptyOption(), emptyOption(), emptyOption()],
  };
}

/** Abstimmen: bei der Umfrage die gewählten Optionen (YES), bei der Terminfindung je Option eine Antwort. */
export const voteSchema = z.object({
  pollId: idString,
  answers: z
    .array(z.object({ optionId: idString, answer: z.enum(POLL_ANSWERS) }))
    .max(POLL_MAX_OPTIONS),
});
export type VoteInput = z.infer<typeof voteSchema>;
