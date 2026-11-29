"use client";

import { useMemo, useState, useTransition } from "react";
import { useWatch } from "react-hook-form";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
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
import { useActionForm } from "@/hooks/use-action-form";
import { formatCalendarDate, formatEuroFromCents, parseCalendarDate } from "@/lib/dates";
import { centsToInput, parseEuroToCents } from "@/lib/money";
import {
  DialogLoadError,
  DialogLoading,
  useDialogData,
} from "@/modules/donations/components/form-parts";
import {
  applyCreditAction,
  assignEntryPaymentAction,
  recordPaymentAction,
  releaseAllocationAction,
} from "../actions";
import { loadEntryPaymentDialogAction, loadPaymentDialogAction } from "../dialog-actions";
import { planPayment } from "../payment-plan";
import type { EntryPaymentDialogData, PaymentDialogData, RecordedPayment } from "../payments";
import {
  allocationReleaseSchema,
  entryPaymentSchema,
  paymentRecordSchema,
  type PaymentRecordInput,
} from "../schemas";

/**
 * Fenster rund um Zahlungen auf Beiträge (Etappe 8): „Zahlung erfassen“ (mit Vorschau, was damit bezahlt wird),
 * „Zahlung lösen“, „Guthaben verrechnen“ und – im Kassenbuch – „Beiträgen zuordnen“. Die Fenster holen ihre Daten erst beim
 * Öffnen; der Server rechnet beim Speichern dieselbe Verteilung noch einmal (`planPayment`).
 */

export type PaymentTarget = { chargeId: string } | { payerMemberId: string };

/** Meldung nach dem Speichern: Buchungsnummer, was bezahlt ist, was Guthaben wurde. */
function paymentToast(result: RecordedPayment) {
  const details = [
    result.paidNumbers.length > 0
      ? `${result.paidNumbers.length === 1 ? "Bezahlt" : "Bezahlt sind"}: ${result.paidNumbers.join(", ")}`
      : null,
    result.partNumbers.length > 0 ? `Teilweise bezahlt: ${result.partNumbers.join(", ")}` : null,
    result.creditUsedCents > 0
      ? `Guthaben verrechnet: ${formatEuroFromCents(result.creditUsedCents)}`
      : null,
    result.restCents > 0 ? `Neues Guthaben: ${formatEuroFromCents(result.restCents)}` : null,
  ].filter(Boolean);
  toast.success(`Zahlung gebucht (Nr. ${result.entryLabel}).`, {
    description: details.join(" · ") || undefined,
  });
}

/** Knopf „Zahlung erfassen“ mit eigenem Fenster (Seite eines Beitrags, Karte „Beitrag“ eines Mitglieds). */
export function PaymentButton({
  target,
  label = "Zahlung erfassen",
  variant = "default",
  size = "default",
}: {
  target: PaymentTarget;
  label?: string;
  variant?: "default" | "outline" | "ghost";
  size?: "default" | "sm";
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant={variant} size={size}>
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        {open && <PaymentBody target={target} onBusy={setBusy} onDone={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

/** Dasselbe Fenster, von außen geöffnet (Menü „⋯“ einer Zeile). */
export function PaymentDialog({
  target,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  target: PaymentTarget;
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
        {open && (
          <PaymentBody target={target} onBusy={setBusy} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function PaymentBody({
  target,
  onBusy,
  onDone,
}: {
  target: PaymentTarget;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const { state, retry } = useDialogData(() => loadPaymentDialogAction(target));
  return (
    <>
      <DialogHeader>
        <DialogTitle>Zahlung erfassen</DialogTitle>
        <DialogDescription>
          {state.status === "ready" && state.data
            ? `Geld von ${state.data.payer.name} ist angekommen: Es kommt als Einnahme ins Kassenbuch, und die Beiträge gelten als bezahlt.`
            : "Die offenen Beiträge werden geladen."}
        </DialogDescription>
      </DialogHeader>
      {state.status === "loading" && <DialogLoading />}
      {state.status === "error" && <DialogLoadError message={state.message} onRetry={retry} />}
      {state.status === "ready" &&
        (state.data ? (
          <PaymentForm data={state.data} target={target} onBusy={onBusy} onDone={onDone} />
        ) : (
          <p className="text-sm">
            Zuerst das Kassenbuch einrichten – dorthin kommt die Einnahme. Das geht unter
            „Kassenbuch“.
          </p>
        ))}
    </>
  );
}

function PaymentForm({
  data,
  target,
  onBusy,
  onDone,
}: {
  data: PaymentDialogData;
  target: PaymentTarget;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const initial: PaymentRecordInput = {
    payerMemberId: data.payer.id,
    chargeId: "chargeId" in target ? target.chargeId : "",
    amount: data.suggestedCents > 0 ? centsToInput(data.suggestedCents) : "",
    bookingDate: data.today,
    accountId: data.defaultAccountId,
    useCredit: data.creditCents > 0,
  };
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: paymentRecordSchema,
    defaultValues: initial,
    onBusy,
    action: recordPaymentAction,
    onSuccess: (result) => {
      paymentToast(result);
      onDone();
    },
  });
  const [amount, useCredit, bookingDate] = useWatch({
    control: form.control,
    name: ["amount", "useCredit", "bookingDate"],
  });
  const cents = parseEuroToCents(amount ?? "") ?? 0;
  const plan = useMemo(
    () =>
      planPayment({
        charges: data.charges.map((c) => ({ id: c.id, openCents: c.openCents })),
        credits: data.credits,
        useCredit: Boolean(useCredit),
        amountCents: cents,
      }),
    [data, useCredit, cents],
  );
  const day = parseCalendarDate(bookingDate ?? "");
  const dateHint =
    day && bookingDate! < data.minDate
      ? `Frühestens am ${formatCalendarDate(data.minDate)} – davor ist das Kassenbuch abgeschlossen bzw. beginnt erst.`
      : day && bookingDate! > data.today
        ? "Das Geld muss schon angekommen sein – ein Tag in der Zukunft geht nicht."
        : "Der Tag, an dem das Geld ankam (Kontoauszug bzw. Übergabe).";

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          form={form}
          name="amount"
          label="Betrag in €"
          inputMode="decimal"
          placeholder="z. B. 36,00"
          required
          inputClassName="sm:max-w-48"
        />
        <TextField
          form={form}
          name="bookingDate"
          label="Eingegangen am"
          type="date"
          required
          hint={dateHint}
          inputClassName="sm:max-w-48"
        />
        <SelectField
          form={form}
          name="accountId"
          label="Konto"
          options={data.accounts}
          required
          className="sm:col-span-2"
        />
      </div>
      {data.creditCents > 0 && (
        <CheckboxField
          form={form}
          name="useCredit"
          label={`Guthaben von ${formatEuroFromCents(data.creditCents)} zuerst verrechnen`}
          hint="Aus früheren Zahlungen, die mehr waren als offen war."
        />
      )}
      <PaymentPreview data={data} plan={plan} amountCents={cents} />
      <FormError message={formError} />
      <SubmitButton pending={isPending} className="w-full sm:w-auto sm:justify-self-end">
        Zahlung buchen
      </SubmitButton>
    </form>
  );
}

/** Was mit dem Betrag geschieht – live beim Tippen. */
function PaymentPreview({
  data,
  plan,
  amountCents,
}: {
  data: PaymentDialogData;
  plan: ReturnType<typeof planPayment>;
  amountCents: number;
}) {
  const covered = new Map<string, number>();
  for (const part of [...plan.fromCredit, ...plan.fromPayment])
    covered.set(part.chargeId, (covered.get(part.chargeId) ?? 0) + part.cents);
  const rows = data.charges.filter((c) => covered.has(c.id));
  const untouched = data.charges.length - rows.length;
  return (
    <section
      aria-label="Vorschau"
      aria-live="polite"
      className="grid gap-2 rounded-xl border bg-muted/40 p-3 text-sm sm:p-4"
    >
      <h3 className="font-medium">Damit bezahlt</h3>
      {data.charges.length === 0 ? (
        <p className="text-muted-foreground">
          {data.payer.name} hat keine offenen Beiträge – der ganze Betrag wird Guthaben und mit dem
          nächsten Beitrag verrechnet.
        </p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground">
          {amountCents > 0 ? "Noch nichts." : "Bitte den Betrag eingeben."}
        </p>
      ) : (
        <ul className="grid gap-1.5">
          {rows.map((charge) => {
            const cents = covered.get(charge.id)!;
            const full = cents === charge.openCents;
            return (
              <li key={charge.id} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block font-medium tabular-nums">{charge.number}</span>
                  <span className="block text-muted-foreground">
                    {charge.title}
                    {charge.debtorName !== data.payer.name ? ` · ${charge.debtorName}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  {formatEuroFromCents(cents)}
                  <span className="block text-muted-foreground">
                    {full
                      ? "ganz bezahlt"
                      : `noch ${formatEuroFromCents(charge.openCents - cents)} offen`}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {plan.creditUsedCents > 0 && (
        <p>
          Davon aus Guthaben:{" "}
          <span className="tabular-nums">{formatEuroFromCents(plan.creditUsedCents)}</span>
        </p>
      )}
      {plan.restCents > 0 && data.charges.length > 0 && (
        <p>
          Neues Guthaben:{" "}
          <span className="font-medium tabular-nums">{formatEuroFromCents(plan.restCents)}</span>{" "}
          <span className="text-muted-foreground">– wird mit dem nächsten Beitrag verrechnet.</span>
        </p>
      )}
      {untouched > 0 && rows.length > 0 && (
        <p className="text-muted-foreground">
          {untouched === 1
            ? "1 weiterer Beitrag bleibt offen."
            : `${untouched} weitere Beiträge bleiben offen.`}
        </p>
      )}
    </section>
  );
}

/** „Lösen“ einer Zahlung vom Beitrag (mit Grund): Der Beitrag ist wieder offen, das Geld wird Guthaben des Zahlers. */
export function ReleaseAllocationButton({
  id,
  amountText,
  chargeNumber,
  payerName,
}: {
  id: string;
  amountText: string;
  chargeNumber: string;
  payerName: string;
}) {
  const [open, setOpen] = useState(false);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: allocationReleaseSchema,
    defaultValues: { id, reason: "" },
    action: releaseAllocationAction,
    successMessage: `Zahlung gelöst – ${amountText} sind jetzt Guthaben von ${payerName}.`,
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Zahlung über ${amountText} vom Beitrag ${chargeNumber} lösen`}
        >
          Lösen
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Zahlung vom Beitrag lösen?</DialogTitle>
          <DialogDescription>
            Die {amountText} gelten dann nicht mehr für {chargeNumber} – der Beitrag ist wieder
            offen. Das Geld bleibt im Kassenbuch und wird Guthaben von {payerName}; es lässt sich
            mit einem anderen Beitrag verrechnen. War das Geld gar nicht für den Verein, storniere
            die Buchung im Kassenbuch.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <TextField
            form={form}
            name="reason"
            label="Grund"
            required
            placeholder="z. B. war für den Beitrag der Tochter"
          />
          <FormError message={formError} />
          <SubmitButton pending={isPending} className="justify-self-start">
            Zahlung lösen
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * „Guthaben verrechnen“: für einen Zahler (`payerMemberId`) oder alle. Rückfrage mit dem Betrag; gebucht wird nichts –
 * das Geld steht schon im Kassenbuch.
 */
export function ApplyCreditButton({
  payerMemberId,
  centsText,
  who,
  variant = "outline",
}: {
  payerMemberId?: string;
  /** „42,00 €“ – was sich verrechnen lässt. */
  centsText: string;
  /** „Anna Test“ bzw. „3 Zahler“. */
  who: string;
  variant?: "default" | "outline";
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger asChild>
        <Button variant={variant}>Guthaben verrechnen</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Guthaben verrechnen?</AlertDialogTitle>
          <AlertDialogDescription>
            {centsText} Guthaben von {who} gehen an die offenen Beiträge – die ältesten zuerst. Es
            entsteht keine neue Buchung: Das Geld steht schon im Kassenbuch.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          <Button
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await applyCreditAction({ payerMemberId });
                setOpen(false);
                if (!result.ok) {
                  toast.error(result.error.message);
                  return;
                }
                toast.success(
                  `${formatEuroFromCents(result.data.cents)} Guthaben verrechnet${result.data.payers > 1 ? ` (${result.data.payers} Zahler)` : ""}.`,
                );
              })
            }
          >
            {pending ? "Einen Moment …" : "Verrechnen"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------------------------------------------------------------------------------------------
// Kassenbuch: schon gebuchte Einnahme Beiträgen zuordnen
// ---------------------------------------------------------------------------------------------

/** Kassenbuch „⋯“ → „Beiträgen zuordnen“: Wer hat gezahlt? Der Beitragsteil bezahlt dessen offene Beiträge. */
export function EntryPaymentDialog({
  entryId,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  entryId: string;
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
        {open && (
          <EntryPaymentBody entryId={entryId} onBusy={setBusy} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EntryPaymentBody({
  entryId,
  onBusy,
  onDone,
}: {
  entryId: string;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const { state, retry } = useDialogData(() => loadEntryPaymentDialogAction({ entryId }));
  return (
    <>
      <DialogHeader>
        <DialogTitle>Beiträgen zuordnen</DialogTitle>
        <DialogDescription>
          {state.status === "ready"
            ? `„${state.data.entry.description}“ – wähle, wer gezahlt hat. Dann gelten seine offenen Beiträge als bezahlt; gebucht wird nichts Neues.`
            : "Die Buchung wird geladen."}
        </DialogDescription>
      </DialogHeader>
      {state.status === "loading" && <DialogLoading />}
      {state.status === "error" && <DialogLoadError message={state.message} onRetry={retry} />}
      {state.status === "ready" && (
        <EntryPaymentForm data={state.data} onBusy={onBusy} onDone={onDone} />
      )}
    </>
  );
}

function EntryPaymentForm({
  data,
  onBusy,
  onDone,
}: {
  data: EntryPaymentDialogData;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const { entry } = data;
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: entryPaymentSchema,
    defaultValues: { entryId: entry.id, payerMemberId: data.suggestedPayerId ?? "" },
    onBusy,
    action: assignEntryPaymentAction,
    onSuccess: (result) => {
      toast.success(`Buchung ${entry.label} ist jetzt eine Zahlung auf Beiträge.`, {
        description:
          [
            result.paidNumbers.length > 0 ? `Bezahlt: ${result.paidNumbers.join(", ")}` : null,
            result.restCents > 0 ? `Guthaben: ${formatEuroFromCents(result.restCents)}` : null,
          ]
            .filter(Boolean)
            .join(" · ") || undefined,
      });
      onDone();
    },
  });
  const payerId = useWatch({ control: form.control, name: "payerMemberId" });
  const payer = data.payers.find((p) => p.value === payerId);
  // Mit offenen Beiträgen zuerst, damit man den Zahler schnell findet.
  const options = useMemo(
    () =>
      [...data.payers]
        .sort((a, b) => Number(b.openCount > 0) - Number(a.openCount > 0))
        .map((p) => ({
          value: p.value,
          label:
            p.openCount > 0 ? `${p.label} – offen ${formatEuroFromCents(p.openCents)}` : p.label,
        })),
    [data.payers],
  );
  const paid = payer ? Math.min(payer.openCents, entry.feeCents) : 0;
  const rest = entry.feeCents - paid;
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-5">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Betrag</dt>
          <dd className="font-medium tabular-nums">{formatEuroFromCents(entry.amountCents)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Tag</dt>
          <dd className="tabular-nums">{formatCalendarDate(entry.bookingDate)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Konto</dt>
          <dd>{entry.accountName}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Buchung</dt>
          <dd className="tabular-nums">Nr. {entry.label}</dd>
        </div>
      </dl>
      {entry.feeCents < entry.amountCents && (
        <p className="text-sm text-muted-foreground">
          Beitragsgeld darin: {formatEuroFromCents(entry.feeCents)} (die Zeilen der Kategorie
          „Mitgliedsbeiträge“ und der Beitragsarten) – nur das wird zugeordnet.
        </p>
      )}
      {entry.counterpartyName && (
        <p className="text-sm wrap-anywhere text-muted-foreground">
          Von wem laut Buchung: {entry.counterpartyName}
        </p>
      )}
      <SelectField
        form={form}
        name="payerMemberId"
        label="Wer hat gezahlt?"
        placeholder="Bitte wählen"
        options={options}
        required
      />
      {payer && (
        <p aria-live="polite" className="rounded-xl border bg-muted/40 p-3 text-sm">
          {payer.openCount === 0
            ? `${payer.label} hat keine offenen Beiträge – ${formatEuroFromCents(entry.feeCents)} werden Guthaben.`
            : `Damit bezahlt: ${formatEuroFromCents(paid)} offene Beiträge von ${payer.label}${rest > 0 ? `; ${formatEuroFromCents(rest)} werden Guthaben` : ""}.`}
        </p>
      )}
      <FormError message={formError} />
      <SubmitButton pending={isPending} className="w-full sm:w-auto sm:justify-self-end">
        Zuordnen
      </SubmitButton>
    </form>
  );
}
