"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CircleCheckIcon, InfoIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CheckboxField, FormError, SubmitButton, TextField } from "@/components/shared/form-fields";
import { RequiredLegend } from "@/components/ui/label";
import { useActionForm } from "@/hooks/use-action-form";
import {
  acceptInvitationAction,
  acceptInvitationExistingAction,
  cancelSecondFactorAction,
  forgotPasswordAction,
  loginAction,
  resetPasswordAction,
  verifySecondFactorAction,
} from "../actions";
import {
  acceptInvitationSchema,
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  secondFactorSchema,
} from "../schemas";
import {
  SecondFactorCodeField,
  SecondFactorModeSwitch,
  type SecondFactorMode,
} from "./second-factor-field";
import { UnlockButton, useUnlock } from "./unlock-button";

export function LoginForm({
  next,
  notice,
}: {
  next?: string;
  notice?: "expired" | "reset" | "second-factor-expired" | null;
}) {
  const unlock = useUnlock();
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: loginSchema,
    defaultValues: { email: "", password: "", next },
    action: async (values) => {
      const result = await loginAction(values);
      if (!result.ok) unlock.fail();
      return result;
    },
    onSuccess: ({ redirectTo }) => unlock.open(redirectTo),
  });

  // Ohne Zeile „* Pflichtfeld“ (wie alle Formulare der Anmeldeseiten): Hier ist jedes Feld Pflicht, und „Anmelden“ soll auch
  // auf kleinen Handys im ersten Bild stehen.
  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
      {notice === "expired" && (
        <Alert>
          <InfoIcon />
          <AlertDescription>
            Du wurdest aus Sicherheitsgründen abgemeldet (Inaktivität oder abgelaufene Sitzung).
            Bitte melde dich erneut an.
          </AlertDescription>
        </Alert>
      )}
      {notice === "second-factor-expired" && (
        <Alert>
          <InfoIcon />
          <AlertDescription>
            Die Anmeldung wurde nicht abgeschlossen (nach 5 Minuten ohne Code oder abgebrochen).
            Bitte melde dich erneut an.
          </AlertDescription>
        </Alert>
      )}
      {notice === "reset" && (
        <Alert>
          <CircleCheckIcon />
          <AlertDescription>
            Dein Passwort wurde geändert. Bitte melde dich mit dem neuen Passwort an.
          </AlertDescription>
        </Alert>
      )}
      <FormError message={formError} />
      <TextField
        form={form}
        name="email"
        label="E-Mail-Adresse"
        type="email"
        autoComplete="username"
        required
      />
      <TextField
        form={form}
        name="password"
        label="Passwort"
        type="password"
        autoComplete="current-password"
        required
      />
      <UnlockButton pending={isPending} unlocked={unlock.unlocked} failures={unlock.failures}>
        Anmelden
      </UnlockButton>
      <p className="text-center text-sm">
        <Link
          href="/passwort-vergessen"
          className="text-primary underline-offset-4 hover:underline"
        >
          Passwort vergessen?
        </Link>
      </p>
    </form>
  );
}

/**
 * Zweiter Schritt der Anmeldung (Zwei-Faktor): Code aus der App – oder, wer das Handy nicht zur Hand hat, ein
 * Wiederherstellungscode. Beides geht in dasselbe Feld; der Umschalter ändert nur Beschriftung und Tastatur am Handy.
 */
export function SecondFactorForm() {
  const [mode, setMode] = useState<SecondFactorMode>("app");
  const unlock = useUnlock();
  const { form, onSubmit, isPending, formError, setFormError } = useActionForm({
    schema: secondFactorSchema,
    defaultValues: { code: "" },
    action: async (values) => {
      const result = await verifySecondFactorAction(values);
      if (!result.ok) unlock.fail();
      return result;
    },
    onSuccess: ({ redirectTo }) => unlock.open(redirectTo),
  });

  useEffect(() => {
    form.setFocus("code");
  }, [form, mode]);

  function switchMode() {
    form.reset({ code: "" });
    setFormError(null);
    setMode((current) => (current === "app" ? "recovery" : "app"));
  }

  return (
    <div className="grid gap-4">
      <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
        <FormError message={formError} />
        <SecondFactorCodeField form={form} name="code" mode={mode} />
        <UnlockButton pending={isPending} unlocked={unlock.unlocked} failures={unlock.failures}>
          Bestätigen
        </UnlockButton>
      </form>
      <SecondFactorModeSwitch
        mode={mode}
        onSwitch={switchMode}
        className="justify-self-center text-center"
      />
      <form action={cancelSecondFactorAction} className="grid">
        <Button type="submit" variant="outline" className="w-full">
          Abbrechen
        </Button>
      </form>
    </div>
  );
}

export function ForgotPasswordForm() {
  const [sent, setSent] = useState(false);
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: forgotPasswordSchema,
    defaultValues: { email: "" },
    action: forgotPasswordAction,
    onSuccess: () => setSent(true),
  });

  if (sent) {
    return (
      <Alert>
        <CircleCheckIcon />
        <AlertDescription>
          Falls für diese E-Mail-Adresse ein Konto existiert, haben wir dir soeben einen Link zum
          Zurücksetzen des Passworts gesendet. Bitte prüfe auch deinen Spam-Ordner. Der Link ist 60
          Minuten gültig.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
      <FormError message={formError} />
      <TextField
        form={form}
        name="email"
        label="E-Mail-Adresse"
        type="email"
        autoComplete="email"
        required
      />
      <SubmitButton pending={isPending} pendingLabel="Wird gesendet …" className="w-full">
        Link anfordern
      </SubmitButton>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: resetPasswordSchema,
    defaultValues: { token, password: "", passwordRepeat: "" },
    action: resetPasswordAction,
  });

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
      <FormError message={formError} />
      <TextField
        form={form}
        name="password"
        label="Neues Passwort"
        type="password"
        autoComplete="new-password"
        hint="Mindestens 10 Zeichen. Ein längerer Satz ist sicherer als ein kurzes, kompliziertes Wort."
        required
      />
      <TextField
        form={form}
        name="passwordRepeat"
        label="Neues Passwort wiederholen"
        type="password"
        autoComplete="new-password"
        required
      />
      <SubmitButton pending={isPending} className="w-full">
        Passwort speichern
      </SubmitButton>
    </form>
  );
}

export function AcceptInvitationForm({ token }: { token: string }) {
  const { form, onSubmit, isPending, formError } = useActionForm({
    schema: acceptInvitationSchema,
    defaultValues: {
      token,
      firstName: "",
      lastName: "",
      password: "",
      passwordRepeat: "",
      acceptTerms: false,
    },
    action: acceptInvitationAction,
  });

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-4">
      <FormError message={formError} />
      <RequiredLegend />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          form={form}
          name="firstName"
          label="Vorname"
          autoComplete="given-name"
          required
        />
        <TextField
          form={form}
          name="lastName"
          label="Nachname"
          autoComplete="family-name"
          required
        />
      </div>
      <TextField
        form={form}
        name="password"
        label="Passwort"
        type="password"
        autoComplete="new-password"
        hint="Mindestens 10 Zeichen. Ein längerer Satz ist sicherer als ein kurzes, kompliziertes Wort."
        required
      />
      <TextField
        form={form}
        name="passwordRepeat"
        label="Passwort wiederholen"
        type="password"
        autoComplete="new-password"
        required
      />
      <CheckboxField
        form={form}
        name="acceptTerms"
        required
        label={
          <>
            Ich habe die{" "}
            <Link
              href="/datenschutzerklaerung"
              target="_blank"
              className="text-primary underline underline-offset-4"
            >
              Datenschutzerklärung
            </Link>{" "}
            zur Kenntnis genommen.
          </>
        }
      />
      <SubmitButton pending={isPending} pendingLabel="Konto wird angelegt …" className="w-full">
        Konto anlegen und beitreten
      </SubmitButton>
    </form>
  );
}

/** Für bereits registrierte Personen, die mit dem passenden Konto angemeldet sind. */
export function AcceptExistingInvitationButton({ token }: { token: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function accept() {
    setPending(true);
    setError(null);
    const result = await acceptInvitationExistingAction({ token });
    // Bei Erfolg leitet die Action weiter; hierher gelangen wir nur bei einem Fehler.
    if (!result.ok) setError(result.error.message);
    setPending(false);
  }

  return (
    <div className="grid gap-3">
      <FormError message={error} />
      <Button onClick={accept} disabled={pending} className="w-full">
        {pending ? "Einen Moment …" : "Einladung annehmen"}
      </Button>
    </div>
  );
}
