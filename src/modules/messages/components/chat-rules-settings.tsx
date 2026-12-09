"use client";

import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormError, SubmitButton, TextareaField } from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { CHAT_RULES } from "@/lib/chat-rules";
import { updateChatRulesAction } from "../report-actions";
import { chatRulesSettingsSchema } from "../report-schemas";

/** Vereinseinstellung: eigener Zusatz zu den Nutzungsregeln des Chats (ADR-0027). */
export function ChatRulesSettingsForm({ addition }: { addition: string | null }) {
  const router = useRouter();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: chatRulesSettingsSchema,
    defaultValues: { addition: addition ?? "" },
    action: updateChatRulesAction,
    successMessage: "Zusatz zu den Regeln gespeichert.",
    onSuccess: () => router.refresh(),
  });
  return (
    <form method="post" onSubmit={onSubmit} noValidate aria-labelledby="chat-regeln-einstellung">
      <Card>
        <CardHeader>
          <CardTitle id="chat-regeln-einstellung" role="heading" aria-level={2}>
            Nachrichten: Regeln im Chat
          </CardTitle>
          <CardDescription>
            Vor dem ersten Schreiben bestätigt jede Person diese Regeln. Ändert ihr den Zusatz, wird
            noch einmal gefragt.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <FormError message={formError} />
          <ul className="list-disc pl-5 text-sm text-muted-foreground">
            {CHAT_RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
          <TextareaField
            form={form}
            name="addition"
            label="Ergänzung eures Vereins (freiwillig)"
            rows={3}
          />
          <div>
            <SubmitButton pending={isPending}>Speichern</SubmitButton>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
