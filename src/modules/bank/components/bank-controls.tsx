"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { EllipsisIcon, EyeOffIcon, LinkIcon, PencilIcon, TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FormError, SubmitButton, TextField } from "@/components/shared/form-fields";
import { useMoreActions } from "@/components/shared/more-actions";
import { useActionForm } from "@/hooks/use-action-form";
import { formatCalendarDate, formatEuroFromCents } from "@/lib/dates";
import {
  bookBankTransactionAction,
  bookSureSuggestionsAction,
  ignoreBankTransactionAction,
  reopenBankTransactionAction,
  undoBankImportAction,
} from "../actions";
import type { Suggestion } from "../match";
import { bankIgnoreSchema } from "../schemas";
import type { ImportSummary } from "../service";
import { BankBookDialog } from "./bank-book-dialog";

/**
 * Bedienelemente der Seite „Bank“ (Etappe 9–10): Kontoauszug einlesen (erst prüfen, dann einlesen), sichere Vorschläge auf
 * einmal buchen, je Umsatz buchen/ignorieren/wieder öffnen und einen Auszug zurücknehmen.
 */

type UploadResult =
  { ok: true; data: ImportSummary & { importId?: string | null } } | { ok: false; message: string };

async function sendFiles(
  accountId: string,
  files: File[],
  step: "vorschau" | "einlesen",
): Promise<UploadResult> {
  const body = new FormData();
  body.set("accountId", accountId);
  body.set("step", step);
  for (const file of files) body.append("file", file);
  try {
    const response = await fetch("/api/finanzen/bank", { method: "POST", body });
    const json = (await response.json().catch(() => null)) as {
      ok: boolean;
      data?: ImportSummary & { importId?: string | null };
      error?: { message: string; fieldErrors?: Record<string, string[]> };
    } | null;
    if (response.ok && json?.ok && json.data) return { ok: true, data: json.data };
    return {
      ok: false,
      message:
        json?.error?.fieldErrors?.file?.join(" ") ??
        json?.error?.fieldErrors?.accountId?.join(" ") ??
        json?.error?.message ??
        "Der Kontoauszug ließ sich nicht lesen. Bitte versuche es erneut.",
    };
  } catch {
    return { ok: false, message: "Die Verbindung wurde unterbrochen. Bitte versuche es erneut." };
  }
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Karte „Kontoauszug einlesen“: Konto, Datei(en), prüfen – Vorschau – einlesen. */
export function BankUpload({
  accounts,
  defaultAccountId,
  maxMb,
}: {
  accounts: { id: string; name: string }[];
  defaultAccountId: string;
  maxMb: number;
}) {
  const router = useRouter();
  const [accountId, setAccountId] = useState(defaultAccountId);
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  function reset() {
    setFiles([]);
    setPreview(null);
    setError(null);
    if (input.current) input.current.value = "";
  }

  function check(account = accountId) {
    if (files.length === 0) {
      setError("Bitte wähle die Datei deines Kontoauszugs aus.");
      return;
    }
    const size = files.reduce((sum, file) => sum + file.size, 0);
    if (size > maxMb * 1024 * 1024) {
      setError(`Die Dateien sind zu groß (höchstens ${maxMb} MB).`);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await sendFiles(account, files, "vorschau");
      if (!result.ok) {
        setPreview(null);
        setError(result.message);
        return;
      }
      setPreview(result.data);
    });
  }

  function load() {
    startTransition(async () => {
      const result = await sendFiles(accountId, files, "einlesen");
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success(
        result.data.newCount > 0
          ? `${count(result.data.newCount, "Umsatz", "Umsätze")} eingelesen – jetzt prüfen und buchen.`
          : "Nichts Neues – alle Umsätze waren schon eingelesen.",
      );
      reset();
      router.refresh();
    });
  }

  const errorId = "kontoauszug-fehler";
  return (
    <section
      aria-labelledby="kontoauszug-einlesen"
      className="grid gap-4 rounded-xl border bg-card p-4 sm:p-5"
    >
      <div className="grid gap-1">
        <h2 id="kontoauszug-einlesen" className="font-semibold">
          Kontoauszug einlesen
        </h2>
        <p className="text-sm text-muted-foreground">
          Im Online-Banking die Umsätze exportieren – als camt.053 (XML, auch als ZIP) oder als CSV
          (bei der Sparkasse „CSV-CAMT“). Schon eingelesene Umsätze erkennt VereinsFlow und nimmt
          sie nicht doppelt.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {accounts.length > 1 && (
          <div className="grid content-start gap-1.5">
            <Label htmlFor="kontoauszug-konto">Konto</Label>
            <NativeSelect
              id="kontoauszug-konto"
              value={accountId}
              onChange={(event) => {
                setAccountId(event.target.value);
                setPreview(null);
              }}
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </NativeSelect>
          </div>
        )}
        <div className="grid content-start gap-1.5">
          <Label htmlFor="kontoauszug-datei">Datei</Label>
          <input
            ref={input}
            id="kontoauszug-datei"
            type="file"
            multiple
            accept=".xml,.zip,.csv,.txt,application/xml,text/xml,text/csv,application/zip"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-1.5 file:text-sm file:font-medium"
            onChange={(event) => {
              setFiles([...(event.target.files ?? [])]);
              setPreview(null);
              setError(null);
            }}
          />
        </div>
      </div>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {preview ? (
        <div className="grid gap-3" aria-live="polite">
          <ImportPreview preview={preview} />
          {preview.mismatch ? (
            <div className="flex flex-wrap gap-2">
              {preview.suggestedAccountId && (
                <Button
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setAccountId(preview.suggestedAccountId!);
                    check(preview.suggestedAccountId!);
                  }}
                >
                  Zum passenden Konto wechseln
                </Button>
              )}
              <Button type="button" variant="outline" onClick={reset} disabled={pending}>
                Andere Datei
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={load} disabled={pending || preview.newCount === 0}>
                {pending
                  ? "Wird eingelesen …"
                  : preview.newCount === 0
                    ? "Nichts Neues"
                    : `${count(preview.newCount, "Umsatz", "Umsätze")} einlesen`}
              </Button>
              <Button type="button" variant="outline" onClick={reset} disabled={pending}>
                Abbrechen
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div>
          <Button type="button" onClick={() => check()} disabled={pending}>
            {pending ? "Wird geprüft …" : "Datei prüfen"}
          </Button>
        </div>
      )}
    </section>
  );
}

function ImportPreview({ preview }: { preview: ImportSummary }) {
  return (
    <div className="grid gap-2 rounded-xl border bg-muted/40 p-3 text-sm sm:p-4">
      <p className="font-medium">
        {preview.format === "CAMT053" ? "camt.053" : "CSV"} für {preview.accountName}
        {preview.ibanMasked && ` (${preview.ibanMasked})`}
        {preview.fromDate &&
          `: ${formatCalendarDate(preview.fromDate)} bis ${formatCalendarDate(preview.toDate!)}`}
      </p>
      <ul className="grid gap-0.5">
        <li>
          <span className="font-medium tabular-nums">{preview.newCount}</span> neu
          {preview.duplicateCount > 0 && ` · ${preview.duplicateCount} schon eingelesen`}
          {preview.skippedCount > 0 && ` · ${preview.skippedCount} übersprungen`}
        </li>
        {preview.balance && (
          <li>
            Kontostand laut Bank am {formatCalendarDate(preview.balance.date)}:{" "}
            <span className="tabular-nums">{formatEuroFromCents(preview.balance.cents)}</span>
          </li>
        )}
      </ul>
      {preview.warnings.map((warning) => (
        <p key={warning} className="text-muted-foreground">
          {warning}
        </p>
      ))}
      {preview.mismatch && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertDescription>{preview.mismatch}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}

/** „N sichere Vorschläge buchen“ – mit Rückfrage; jeder Umsatz für sich (ein Fehler hält die übrigen nicht auf). */
export function BulkBookButton({ sureCount }: { sureCount: number }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const label = `${count(sureCount, "sicheren Vorschlag", "sichere Vorschläge")} buchen`;
  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger asChild>
        <Button>{label}</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{label}?</AlertDialogTitle>
          <AlertDialogDescription>
            Sicher sind Zahlungen, deren Betrag genau zu den offenen Beiträgen passt (mit
            Beitragsnummer, bekannter IBAN oder dem Namen des Zahlers), und Umsätze, die schon im
            Kassenbuch stehen. Alles andere bleibt zum Prüfen stehen.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          <Button
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await bookSureSuggestionsAction();
                setOpen(false);
                if (!result.ok) {
                  toast.error(result.error.message);
                  return;
                }
                const { booked, failed } = result.data;
                if (booked > 0) toast.success(`${count(booked, "Umsatz", "Umsätze")} gebucht.`);
                for (const failure of failed.slice(0, 3))
                  toast.error(
                    `${formatCalendarDate(failure.date)}, ${formatEuroFromCents(failure.amountCents)}: ${failure.message}`,
                  );
                if (booked === 0 && failed.length === 0) toast.info("Nichts mehr zu buchen.");
              })
            }
          >
            {pending ? "Wird gebucht …" : "Buchen"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Eingabe für einen sicheren Vorschlag – ohne Fenster buchen. */
function directInput(id: string, suggestion: Suggestion) {
  if (!suggestion.sure) return null;
  if (suggestion.kind === "entry")
    return { id, mode: "link" as const, entryId: suggestion.entryId };
  if (suggestion.kind === "debit")
    return { id, mode: "debit" as const, batchId: suggestion.batchId };
  if (suggestion.kind === "return")
    return { id, mode: "return" as const, itemId: suggestion.itemId, passOnFee: false };
  if (suggestion.kind === "fees")
    return { id, mode: "fees" as const, payerMemberId: suggestion.payerMemberId, useCredit: false };
  return null;
}

/** Aktionen eines Umsatzes: buchen (sicher: direkt), anders buchen, ignorieren; gebucht: lösen; ignoriert: wieder prüfen. */
export function BankRowActions({
  row,
  align = "end",
}: {
  row: {
    id: string;
    label: string;
    status: "OPEN" | "BOOKED" | "IGNORED";
    suggestion: Suggestion | null;
  };
  /** Am Handy unter dem Umsatz links, sonst in der eigenen Spalte rechts. */
  align?: "start" | "end";
}) {
  const { triggerRef, show, dialog } = useMoreActions<"book" | "ignore" | "unlink">();
  const [pending, startTransition] = useTransition();
  const book = dialog("book");
  const ignore = dialog("ignore");
  const unlink = dialog("unlink");
  const direct = row.suggestion ? directInput(row.id, row.suggestion) : null;

  if (row.status === "IGNORED")
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        aria-label={`Umsatz ${row.label} wieder prüfen`}
        onClick={() =>
          startTransition(async () => {
            const result = await reopenBankTransactionAction({ id: row.id });
            if (!result.ok) toast.error(result.error.message);
          })
        }
      >
        Wieder prüfen
      </Button>
    );

  return (
    <div
      className={
        align === "end" ? "flex items-center justify-end gap-1" : "flex items-center gap-1"
      }
    >
      {row.status === "OPEN" &&
        (direct ? (
          <Button
            size="sm"
            disabled={pending}
            aria-label={`Umsatz ${row.label} wie vorgeschlagen buchen`}
            onClick={() =>
              startTransition(async () => {
                const result = await bookBankTransactionAction(direct);
                if (!result.ok) toast.error(result.error.message);
                else toast.success(`Gebucht (Nr. ${result.data.label}).`);
              })
            }
          >
            {pending ? "…" : "Buchen"}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            aria-label={`Umsatz ${row.label} buchen`}
            onClick={() => show("book")}
          >
            Buchen …
          </Button>
        ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon-sm"
            aria-label={`Weitere Aktionen für Umsatz ${row.label}`}
          >
            <EllipsisIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          collisionPadding={16}
          className="min-w-52 [&>[data-slot=dropdown-menu-item]]:gap-2 [&>[data-slot=dropdown-menu-item]]:py-2"
        >
          {row.status === "OPEN" && (
            <>
              {direct && (
                <DropdownMenuItem onSelect={() => show("book")}>
                  <PencilIcon /> Anders buchen …
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => show("ignore")}>
                <EyeOffIcon /> Ignorieren …
              </DropdownMenuItem>
            </>
          )}
          {row.status === "BOOKED" && (
            <DropdownMenuItem onSelect={() => show("unlink")}>
              <LinkIcon /> Verknüpfung lösen …
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {row.status === "OPEN" && <BankBookDialog id={row.id} {...book} />}
      {row.status === "OPEN" && <IgnoreDialog id={row.id} label={row.label} {...ignore} />}
      {row.status === "BOOKED" && <UnlinkDialog id={row.id} label={row.label} {...unlink} />}
    </div>
  );
}

function IgnoreDialog({
  id,
  label,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  id: string;
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: bankIgnoreSchema,
    defaultValues: { id, reason: "" },
    action: ignoreBankTransactionAction,
    successMessage: "Umsatz ignoriert.",
    onSuccess: () => onOpenChange(false),
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Umsatz {label} ignorieren?</DialogTitle>
          <DialogDescription>
            Er kommt nicht ins Kassenbuch und steht unter „Ignoriert“ – mit deinem Grund. Das lässt
            sich jederzeit zurücknehmen.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <TextField
            form={form}
            name="reason"
            label="Grund"
            required
            placeholder="z. B. schon von Hand gebucht"
          />
          <FormError message={formError} />
          <SubmitButton pending={isPending} className="justify-self-start">
            Ignorieren
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UnlinkDialog({
  id,
  label,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  id: string;
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Verknüpfung von {label} lösen?</AlertDialogTitle>
          <AlertDialogDescription>
            Die Buchung bleibt im Kassenbuch; der Umsatz ist wieder zu prüfen. Soll die Buchung
            selbst weg, storniere sie im Kassenbuch – das öffnet den Umsatz ebenfalls.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          <Button
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await reopenBankTransactionAction({ id });
                onOpenChange(false);
                if (!result.ok) toast.error(result.error.message);
                else toast.success("Verknüpfung gelöst – der Umsatz ist wieder zu prüfen.");
              })
            }
          >
            {pending ? "Einen Moment …" : "Lösen"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Eingelesenen Auszug zurücknehmen (nur ohne Gebuchtes). */
export function UndoImportButton({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  return (
    <AlertDialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Kontoauszug „${name}“ zurücknehmen`}>
          Zurücknehmen
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Kontoauszug zurücknehmen?</AlertDialogTitle>
          <AlertDialogDescription>
            „{name}“ und seine noch nicht gebuchten Umsätze werden entfernt – etwa, wenn er zum
            falschen Konto gehörte. Danach lässt er sich neu einlesen.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Abbrechen</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await undoBankImportAction({ importId: id });
                setOpen(false);
                if (!result.ok) toast.error(result.error.message);
                else toast.success("Kontoauszug zurückgenommen.");
              })
            }
          >
            {pending ? "Einen Moment …" : "Zurücknehmen"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
