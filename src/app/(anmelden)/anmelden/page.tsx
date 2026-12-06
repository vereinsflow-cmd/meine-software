import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StageCard } from "@/modules/auth/components/login-stage";
import { LoginForm } from "@/modules/auth/components/auth-forms";
import { getCurrentSession, isRenderAfterAction } from "@/server/auth/session";
import { isFirstRunOpen } from "@/server/platform/first-run";
import { safeRedirectPath } from "@/lib/safe-redirect";

export const metadata: Metadata = { title: "Anmelden" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const next = first(params.next);

  // Bereits angemeldet? Dann direkt weiter (die Prüfung der Sitzung erfolgt hier auf dem Server). Nicht aber gleich nach der
  // Anmeldung auf dieser Seite: Dann lädt der Browser das Ziel, sobald das Schloss offen ist (`isRenderAfterAction`).
  const session = await getCurrentSession();
  if (session && !(await isRenderAfterAction())) redirect(safeRedirectPath(next));
  // Leere Version, noch kein Konto: zuerst Verein und Administrator anlegen.
  if (await isFirstRunOpen()) redirect("/einrichten");

  const notice = first(params.expired)
    ? "expired"
    : first(params.reset)
      ? "reset"
      : first(params.abgelaufen)
        ? "second-factor-expired"
        : null;

  return (
    <StageCard
      eyebrow="Willkommen zurück"
      title="Anmelden"
      description="Melde dich mit deiner E-Mail-Adresse an."
      footer={
        <>
          Noch kein Konto? Der Zugang erfolgt über eine{" "}
          <a href="/registrieren">Einladung deines Vereins</a>.
        </>
      }
    >
      <LoginForm next={next && safeRedirectPath(next, "") ? next : undefined} notice={notice} />
    </StageCard>
  );
}
