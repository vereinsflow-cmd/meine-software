"use client";

import { useState } from "react";
import { useWatch } from "react-hook-form";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CheckboxField,
  FormError,
  SelectField,
  SubmitButton,
  TextField,
} from "@/components/shared/form-fields";
import { useActionForm } from "@/hooks/use-action-form";
import { formatCalendarDate, formatEuroFromCents } from "@/lib/dates";
import {
  ChoiceField,
  DialogLoadError,
  DialogLoading,
  useDialogData,
  type Choice,
} from "@/modules/donations/components/form-parts";
import { bookBankTransactionAction, loadBankBookDialogAction } from "../actions";
import { suggestionText } from "../match";
import { bankBookSchema, type BankBookInput } from "../schemas";
import type { BankBookDialogData } from "../service";

/**
 * „Umsatz buchen“: Was ist dieser Umsatz? Eingang: Zahlung auf Beiträge, andere Einnahme oder schon im Kassenbuch. Ausgang:
 * bezahlte Rechnung, andere Ausgabe oder schon im Kassenbuch. Vorausgefüllt mit dem Vorschlag; Betrag, Tag und Konto
 * kommen aus dem Kontoauszug.
 */
export function BankBookDialog({
  id,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {open && <Body id={id} onBusy={setBusy} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function Body({
  id,
  onBusy,
  onDone,
}: {
  id: string;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const { state, retry } = useDialogData(() => loadBankBookDialogAction({ id }));
  return (
    <>
      <DialogHeader>
        <DialogTitle>Umsatz buchen</DialogTitle>
        <DialogDescription>
          {state.status === "ready"
            ? "Was ist dieser Umsatz? Betrag, Tag und Konto kommen aus dem Kontoauszug."
            : "Der Umsatz wird geladen."}
        </DialogDescription>
      </DialogHeader>
      {state.status === "loading" && <DialogLoading />}
      {state.status === "error" && <DialogLoadError message={state.message} onRetry={retry} />}
      {state.status === "ready" && <BookForm data={state.data} onBusy={onBusy} onDone={onDone} />}
    </>
  );
}

function initialValues(data: BankBookDialogData): BankBookInput {
  const { suggestion, transaction } = data;
  const income = transaction.amountCents > 0;
  const base: BankBookInput = {
    id: transaction.id,
    mode: "entry",
    payerMemberId: "",
    useCredit: true,
    categoryId: "",
    target: "",
    description: data.defaultDescription,
    invoiceId: "",
    entryId: data.entries[0]?.value ?? "",
    batchId: "",
    itemId: "",
    passOnFee: false,
  };
  if (!suggestion) return base;
  switch (suggestion.kind) {
    case "return":
      return { ...base, mode: "return", itemId: suggestion.itemId };
    case "debit":
      return { ...base, mode: "debit", batchId: suggestion.batchId };
    case "fees":
      return income ? { ...base, mode: "fees", payerMemberId: suggestion.payerMemberId } : base;
    case "entry":
      return { ...base, mode: "link", entryId: suggestion.entryId };
    case "invoice":
      return { ...base, mode: "invoice", invoiceId: suggestion.invoiceId };
    case "category":
      return { ...base, categoryId: suggestion.categoryId, target: suggestion.target ?? "" };
  }
}

function BookForm({
  data,
  onBusy,
  onDone,
}: {
  data: BankBookDialogData;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const { transaction } = data;
  const income = transaction.amountCents > 0;
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: bankBookSchema,
    defaultValues: initialValues(data),
    onBusy,
    action: bookBankTransactionAction,
    onSuccess: (result) => {
      toast.success(`Gebucht (Nr. ${result.label}).`);
      onDone();
    },
  });
  const [mode, payerId] = useWatch({ control: form.control, name: ["mode", "payerMemberId"] });
  const payer = data.payers.find((p) => p.value === payerId);
  const debit = data.suggestion?.kind === "debit" ? data.suggestion : null;
  const returned = data.suggestion?.kind === "return" ? data.suggestion : null;
  const choices: Choice[] = income
    ? [
        ...(debit
          ? [{ value: "debit", label: "Lastschrift-Einzug", description: debit.label }]
          : []),
        { value: "fees", label: "Beitragszahlung", description: "eines Mitglieds" },
        { value: "entry", label: "Andere Einnahme", description: "mit Kategorie" },
        { value: "link", label: "Schon gebucht", description: "im Kassenbuch" },
      ]
    : [
        ...(returned
          ? [{ value: "return", label: "Rücklastschrift", description: returned.number }]
          : []),
        ...(data.invoices.length > 0
          ? [{ value: "invoice", label: "Rechnung", description: "bezahlt" }]
          : []),
        { value: "entry", label: "Andere Ausgabe", description: "mit Kategorie" },
        { value: "link", label: "Schon gebucht", description: "im Kassenbuch" },
      ];
  const targetOptions = data.targets.map((t) => ({
    value: t.value,
    label: `${t.group}: ${t.label}`,
  }));
  const amount = Math.abs(transaction.amountCents);
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-5">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-muted-foreground">Betrag</dt>
          <dd
            className={
              income
                ? "font-medium text-emerald-700 tabular-nums dark:text-emerald-400"
                : "font-medium tabular-nums"
            }
          >
            {income ? "+" : "−"}
            {formatEuroFromCents(amount)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Tag</dt>
          <dd className="tabular-nums">{formatCalendarDate(transaction.bookingDate)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Konto</dt>
          <dd>{transaction.accountName}</dd>
        </div>
        <div className="col-span-2 sm:col-span-3">
          <dt className="text-muted-foreground">{income ? "Von" : "An"}</dt>
          <dd className="wrap-anywhere">
            {transaction.counterpartyName ?? "–"}
            {transaction.ibanMasked && (
              <span className="text-muted-foreground"> · {transaction.ibanMasked}</span>
            )}
          </dd>
        </div>
        {(transaction.purpose || transaction.bankText) && (
          <div className="col-span-2 sm:col-span-3">
            <dt className="text-muted-foreground">Verwendungszweck</dt>
            <dd className="wrap-anywhere">
              {transaction.purpose ?? transaction.bankText}
              {transaction.purpose && transaction.bankText && (
                <span className="text-muted-foreground"> · {transaction.bankText}</span>
              )}
            </dd>
          </div>
        )}
        {transaction.returnReason && (
          <div className="col-span-2 sm:col-span-3">
            <dt className="text-muted-foreground">Rückbuchung</dt>
            <dd>{transaction.returnReason}</dd>
          </div>
        )}
      </dl>
      {data.suggestion && (
        <p className="rounded-xl border bg-muted/40 p-3 text-sm">
          <span className="font-medium">Vorschlag: {suggestionText(data.suggestion).title}</span>
          <span className="block text-muted-foreground">
            {suggestionText(data.suggestion).detail}
          </span>
        </p>
      )}

      <ChoiceField form={form} name="mode" legend="Was ist das?" choices={choices} />

      {mode === "fees" && (
        <div className="grid gap-3">
          <SelectField
            form={form}
            name="payerMemberId"
            label="Wer hat gezahlt?"
            placeholder="Bitte wählen"
            options={data.payers.map((p) => ({
              value: p.value,
              label:
                p.openCents > 0
                  ? `${p.label} – offen ${formatEuroFromCents(p.openCents)}`
                  : p.label,
            }))}
            required
          />
          {payer && payer.creditCents > 0 && (
            <CheckboxField
              form={form}
              name="useCredit"
              label={`Guthaben von ${formatEuroFromCents(payer.creditCents)} zuerst verrechnen`}
            />
          )}
          {payer && (
            <p aria-live="polite" className="rounded-xl border bg-muted/40 p-3 text-sm">
              {payer.openCents === 0
                ? `${payer.label} hat keine offenen Beiträge – ${formatEuroFromCents(amount)} werden Guthaben.`
                : `Damit bezahlt: ${formatEuroFromCents(Math.min(amount, payer.openCents))} offene Beiträge${amount > payer.openCents ? `; ${formatEuroFromCents(amount - payer.openCents)} werden Guthaben` : ""}.`}
            </p>
          )}
        </div>
      )}

      {(mode === "entry" || mode === "invoice") && (
        <div className="grid gap-4 sm:grid-cols-2">
          {mode === "invoice" && (
            <SelectField
              form={form}
              name="invoiceId"
              label="Welche Rechnung?"
              placeholder="Bitte wählen"
              options={data.invoices}
              required
              className="sm:col-span-2"
            />
          )}
          <SelectField
            form={form}
            name="categoryId"
            label="Kategorie"
            placeholder="Bitte wählen"
            options={data.categories}
            required
          />
          <SelectField
            form={form}
            name="target"
            label="Abteilung oder Veranstaltung"
            placeholder="Keine"
            options={targetOptions}
          />
          {mode === "entry" && (
            <TextField
              form={form}
              name="description"
              label="Beschreibung"
              required
              className="sm:col-span-2"
            />
          )}
        </div>
      )}

      {mode === "return" && returned && (
        <div className="grid gap-2 rounded-xl border bg-muted/40 p-3 text-sm">
          <p>
            Die Lastschrift {returned.number} von {returned.payerName} kam zurück: Der Beitrag ist
            danach wieder offen und wird nicht von selbst neu eingezogen.
            {returned.feeCents > 0 &&
              ` Die Gebühr der Bank (${formatEuroFromCents(returned.feeCents)}) geht an „Bankgebühren“.`}
          </p>
          {returned.feeCents > 0 && (
            <CheckboxField
              form={form}
              name="passOnFee"
              label={`Gebühr von ${formatEuroFromCents(returned.feeCents)} ${returned.payerName} berechnen`}
            />
          )}
        </div>
      )}

      {mode === "debit" && debit && (
        <p className="rounded-xl border bg-muted/40 p-3 text-sm">
          Gutschrift zum Einzug {debit.label}: Jede der {debit.count} Lastschriften wird als Zahlung
          ihres Beitrags gebucht – in einer Einnahme.
        </p>
      )}

      {mode === "link" &&
        (data.entries.length > 0 ? (
          <SelectField
            form={form}
            name="entryId"
            label="Welche Buchung?"
            options={data.entries}
            required
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Im Kassenbuch steht keine passende Buchung (gleiches Konto, gleicher Betrag, bis 30 Tage
            daneben). Steht sie dort mit anderem Betrag, storniere sie und buche den Umsatz hier.
          </p>
        ))}

      <FormError message={formError} />
      <SubmitButton pending={isPending} className="w-full sm:w-auto sm:justify-self-end">
        {mode === "link" ? "Verknüpfen" : "Buchen"}
      </SubmitButton>
    </form>
  );
}
