"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useWatch } from "react-hook-form";
import { toast } from "sonner";
import { EllipsisIcon, MailIcon, PlusIcon, PowerOffIcon } from "lucide-react";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ConfirmAction } from "@/components/shared/confirm-dialog";
import { FormError, SubmitButton, TextField } from "@/components/shared/form-fields";
import { useMoreActions } from "@/components/shared/more-actions";
import { useActionForm } from "@/hooks/use-action-form";
import { createClubAction, reinviteClubAdminAction, setClubStatusAction } from "../actions";
import { createClubSchema, reinviteClubAdminSchema } from "../schemas";
import { suggestSlug } from "../slug";

/** „Gültig 7 Tage“ – die Dauer kommt vom Server (INVITATION_TTL_DAYS), damit Text und Einladung zusammenpassen. */
const validFor = (days: number) => `Sie gilt ${days === 1 ? "1 Tag" : `${days} Tage`}.`;

/**
 * „Verein anlegen“: Name, Kürzel (wird aus dem Namen vorgeschlagen, solange man es nicht selbst ändert) und die Adresse
 * des ersten Administrators, der die Einladung bekommt. `trigger` ersetzt den Knopf (z. B. „Ersten Verein anlegen“).
 */
export function CreateClubDialog({
  validDays,
  trigger,
}: {
  validDays: number;
  trigger?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: createClubSchema,
    defaultValues: { name: "", slug: "", adminEmail: "" },
    action: createClubAction,
    onBusy: setBusy,
    onSuccess: (_data, { getValues, reset }) => {
      // Adresse vor dem Leeren lesen (`resetOnSuccess` leerte das Formular schon vor diesem Aufruf).
      const email = getValues("adminEmail");
      reset();
      toast.success(`Verein angelegt. Die Einladung an ${email} ist unterwegs.`);
      setOpen(false);
      router.refresh();
    },
  });

  // Kürzel aus dem Namen vorschlagen, solange es leer ist oder noch dem letzten Vorschlag entspricht – wer es selbst
  // ändert, behält seine Eingabe. (Bewusst ohne „isDirty“: Das rechnet React Hook Form beim Leeren des Namens neu aus und
  // hielte dann auch einen Vorschlag für eine eigene Eingabe.) Steht schon ein Fehler am Feld, wird gleich neu geprüft.
  const name = useWatch({ control: form.control, name: "name" });
  const suggested = useRef("");
  useEffect(() => {
    const current = form.getValues("slug");
    if (current !== "" && current !== suggested.current) return;
    suggested.current = suggestSlug(name ?? "");
    form.setValue("slug", suggested.current, {
      shouldValidate: form.getFieldState("slug").invalid,
    });
  }, [form, name]);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <PlusIcon /> Verein anlegen
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Neuen Verein anlegen</DialogTitle>
          <DialogDescription>
            Der erste Administrator bekommt eine Einladung per E-Mail. {validFor(validDays)} Danach
            richtet er den Verein selbst ein.
          </DialogDescription>
        </DialogHeader>
        <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
          <FormError message={formError} />
          <TextField form={form} name="name" label="Vereinsname" required />
          <TextField
            form={form}
            name="slug"
            label="Kürzel"
            required
            hint="Wird aus dem Namen vorgeschlagen. Eindeutig, nur Kleinbuchstaben, Ziffern und Bindestriche – z. B. tsv-musterstadt."
          />
          <TextField
            form={form}
            name="adminEmail"
            label="E-Mail-Adresse des ersten Administrators"
            type="email"
            autoComplete="off"
            required
          />
          <SubmitButton pending={isPending} pendingLabel="Wird angelegt …">
            Verein anlegen
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const reinviteFormSchema = reinviteClubAdminSchema.pick({ adminEmail: true });

/** Was „Neu einladen“ über den Verein wissen muss. */
export interface ReinviteClub {
  id: string;
  name: string;
  /** Adresse der letzten Einladung – zum Prüfen und Korrigieren vorausgefüllt. */
  lastEmail: string | null;
}

/**
 * Ersten Administrator (neu) einladen – nach abgelaufener Einladung, mit korrigierter Adresse oder weil die E-Mail nicht
 * ankam. Die bisherige Einladung gilt danach nicht mehr. Mit `trigger` ein eigener Knopf („Das steht an“), sonst von außen
 * geöffnet (Menü „⋯“ der Zeile).
 */
export function ReinviteDialog({
  club,
  title,
  validDays,
  trigger,
  open: openProp,
  onOpenChange,
  onCloseAutoFocus,
}: {
  club: ReinviteClub;
  /** Titel des Fensters, z. B. „Neu einladen“ oder „Erneut senden“ – wie der Knopf, der es öffnet. */
  title: string;
  validDays: number;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = openProp ?? ownOpen;
  const setOpen = onOpenChange ?? setOwnOpen;
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {club.name} bekommt eine neue Einladung für den ersten Administrator.{" "}
            {validFor(validDays)} Die bisherige Einladung gilt dann nicht mehr.
          </DialogDescription>
        </DialogHeader>
        <ReinviteForm club={club} onBusy={setBusy} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** Eigenes Formular im Fenster: Es entsteht bei jedem Öffnen neu, mit der letzten Adresse vorausgefüllt. */
function ReinviteForm({
  club,
  onBusy,
  onDone,
}: {
  club: ReinviteClub;
  onBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: reinviteFormSchema,
    defaultValues: { adminEmail: club.lastEmail ?? "" },
    action: (values) => reinviteClubAdminAction({ clubId: club.id, ...values }),
    onBusy,
    onSuccess: ({ email }) => {
      toast.success(`Einladung an ${email} verschickt.`);
      onDone();
      router.refresh();
    },
  });
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
      <FormError message={formError} />
      <TextField
        form={form}
        name="adminEmail"
        label="E-Mail-Adresse des ersten Administrators"
        type="email"
        autoComplete="off"
        required
      />
      <SubmitButton pending={isPending} pendingLabel="Wird gesendet …">
        Einladung senden
      </SubmitButton>
    </form>
  );
}

/** Was das Menü „⋯“ einer Vereinszeile braucht. */
export interface ClubRowActionData extends ReinviteClub {
  active: boolean;
  /** Erster Administrator lässt sich (neu) einladen; die Beschriftung passt zum Stand („Neu einladen“, „Erneut senden“). */
  reinviteLabel: string | null;
}

/**
 * Aktionen einer Vereinszeile. Aktive Vereine: Menü „⋯“ mit „Neu einladen“ (solange der Verein noch niemanden hat) und
 * abgesetzt „Verein deaktivieren …“ – die folgenreichste Aktion steht so nicht mehr als Knopf in jeder Zeile. Deaktivierte
 * Vereine: sichtbarer Knopf „Reaktivieren“ (harmlos, und der einzige Weg zurück).
 */
export function ClubRowActions({
  club,
  validDays,
}: {
  club: ClubRowActionData;
  validDays: number;
}) {
  const router = useRouter();
  const { triggerRef, show, dialog } = useMoreActions<"reinvite" | "deactivate">();

  if (!club.active) {
    return (
      <ConfirmAction
        trigger={
          <Button size="sm" variant="outline" aria-label={`Reaktivieren: ${club.name}`}>
            Reaktivieren
          </Button>
        }
        title="Verein reaktivieren?"
        description={`„${club.name}“ und seine Mitglieder erhalten wieder Zugang.`}
        confirmLabel="Reaktivieren"
        action={() => setClubStatusAction({ clubId: club.id, active: true })}
        successMessage="Verein reaktiviert."
        onSuccess={() => router.refresh()}
      />
    );
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon-sm"
            aria-label={`Weitere Aktionen für ${club.name}`}
          >
            <EllipsisIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          collisionPadding={16}
          className="min-w-52 [&>[data-slot=dropdown-menu-item]]:gap-2 [&>[data-slot=dropdown-menu-item]]:py-2"
        >
          {club.reinviteLabel && (
            <>
              <DropdownMenuItem onSelect={() => show("reinvite")}>
                <MailIcon /> {club.reinviteLabel}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem variant="destructive" onSelect={() => show("deactivate")}>
            <PowerOffIcon /> Verein deaktivieren …
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {club.reinviteLabel && (
        <ReinviteDialog
          club={club}
          title={club.reinviteLabel}
          validDays={validDays}
          {...dialog("reinvite")}
        />
      )}
      <ConfirmAction
        {...dialog("deactivate")}
        destructive
        title="Verein deaktivieren?"
        description={`Alle Mitglieder von „${club.name}“ verlieren sofort den Zugang. Die Daten bleiben unverändert erhalten und der Verein lässt sich jederzeit reaktivieren.`}
        confirmLabel="Deaktivieren"
        action={() => setClubStatusAction({ clubId: club.id, active: false })}
        successMessage="Verein deaktiviert."
        onSuccess={() => router.refresh()}
      />
    </>
  );
}
