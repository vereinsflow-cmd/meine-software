"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  CheckboxField,
  FormError,
  SelectField,
  SubmitButton,
  TextField,
} from "@/components/shared/form-fields";
import type { SelectOption } from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { centsToInput } from "@/lib/money";
import { budgetSchema, type BudgetInput } from "../budget-status";
import { removeBudgetAction, setBudgetAction } from "../ledger-actions";

/**
 * „Topf festlegen“ (Etappe 19): Betrag, ob Einnahmen den Topf auffüllen, Notiz. Für eine Abteilung gilt der Topf im gewählten
 * Jahr, für eine Veranstaltung einmal. Ein vorhandener Topf lässt sich hier auch entfernen.
 */

function BudgetFields({
  form,
  pickEvent,
}: {
  form: ReturnType<typeof useActionForm<typeof budgetSchema>>["form"];
  pickEvent?: readonly SelectOption[];
}) {
  return (
    <>
      {pickEvent && (
        <SelectField
          form={form}
          name="target"
          label="Veranstaltung"
          options={pickEvent}
          placeholder="Bitte wählen"
        />
      )}
      <TextField
        form={form}
        name="amount"
        label="Topf in €"
        inputMode="decimal"
        required
        inputClassName="sm:max-w-48"
      />
      <CheckboxField
        form={form}
        name="includeIncome"
        label="Einnahmen füllen den Topf auf"
        hint="Zum Beispiel Startgelder oder ein Zuschuss für genau diesen Zweck."
      />
      <TextField form={form} name="note" label="Notiz" placeholder="z. B. Beschluss vom 12.01." />
    </>
  );
}

export function BudgetDialog({
  target,
  name,
  year,
  budget,
}: {
  target: string;
  name: string;
  year: number;
  budget: { id: string; amountCents: number; includeIncome: boolean; note: string | null } | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [removing, startRemove] = useTransition();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: budgetSchema,
    defaultValues: {
      target,
      year: String(year),
      amount: budget ? centsToInput(budget.amountCents) : "",
      includeIncome: budget?.includeIncome ?? false,
      note: budget?.note ?? "",
    } satisfies BudgetInput,
    action: setBudgetAction,
    successMessage: `Topf ${name} gespeichert.`,
    onSuccess: () => setOpen(false),
  });
  const busy = isPending || removing;
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
      <DialogTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          // Der sichtbare Text steht vorn im Namen (WCAG 2.5.3 „Label in Name“).
          aria-label={budget ? `Topf ${name} ändern` : `Topf festlegen: ${name}`}
        >
          {budget ? "Ändern" : "Topf festlegen"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Topf {name}</DialogTitle>
          <DialogDescription>
            {target.startsWith("a:")
              ? `Wie viel die Abteilung ${year} ausgeben soll. Buchungen mit der Abteilung zählen dagegen.`
              : "Wie viel die Veranstaltung kosten darf. Buchungen mit der Veranstaltung zählen dagegen."}{" "}
            Ein Topf ist ein Plan – gesperrt wird nichts.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <BudgetFields form={form} />
          <FormError message={formError} />
          <div className="flex flex-wrap gap-2">
            <SubmitButton pending={busy}>Speichern</SubmitButton>
            {budget && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  startRemove(async () => {
                    const result = await removeBudgetAction({ id: budget.id });
                    if (!result.ok) {
                      toast.error(result.error.message);
                      return;
                    }
                    toast.success(`Topf ${name} entfernt.`);
                    setOpen(false);
                    router.refresh();
                  })
                }
              >
                {removing ? "Einen Moment …" : "Topf entfernen"}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EventBudgetDialog({
  options,
  year,
}: {
  options: readonly SelectOption[];
  year: number;
}) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: budgetSchema,
    defaultValues: {
      target: "",
      year: String(year),
      amount: "",
      includeIncome: false,
      note: "",
    } satisfies BudgetInput,
    action: setBudgetAction,
    successMessage: "Topf gespeichert.",
    onSuccess: () => {
      setOpen(false);
      form.reset();
    },
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline">Topf für eine Veranstaltung</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Topf für eine Veranstaltung</DialogTitle>
          <DialogDescription>
            Wie viel die Veranstaltung kosten darf. Buchungen mit ihr zählen dagegen – auch vor und
            nach dem Tag.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <BudgetFields form={form} pickEvent={options} />
          <FormError message={formError} />
          <SubmitButton pending={isPending} className="justify-self-start">
            Speichern
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
