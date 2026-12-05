import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Brand } from "@/components/shared/brand";
import { logoutAction } from "@/modules/auth/actions";
import { getTenantContext, requirePlatformAdminPage } from "@/server/tenancy/context";

/**
 * Eigenes Layout für die Systemadministration: Sie braucht keinen Vereinskontext (ein Superadministrator muss
 * keinem Verein angehören) und darf deshalb nicht im Vereinsbereich liegen.
 *
 * Kopfzeile: Logo, ein feiner Strich und „Systemadministration“ als schlichter Text (seit 05.12.2026 statt eines farbigen
 * Schilds), rechts Name, „Zum Verein“ (nur mit Verein) und „Abmelden“. Am Handy nur Logo und Knöpfe – der Bereichsname
 * passte dort nicht daneben; Titel und Satz der Seite sagen, wo man ist.
 */
export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePlatformAdminPage();
  const hasClub = (await getTenantContext()) !== null;

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background px-4 sm:px-6">
        <Brand href="/system" className="shrink-0" logoClassName="h-9 sm:h-11" />
        <span aria-hidden="true" className="hidden h-6 w-px bg-border sm:block" />
        <span className="hidden text-sm font-medium sm:inline">Systemadministration</span>
        <div className="ml-auto flex items-center gap-2 text-sm">
          <span className="hidden text-muted-foreground lg:inline">
            {user.firstName} {user.lastName}
          </span>
          {hasClub && (
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard">Zum Verein</Link>
            </Button>
          )}
          <form action={logoutAction}>
            <Button type="submit" variant="ghost" size="sm">
              Abmelden
            </Button>
          </form>
        </div>
      </header>
      <main id="inhalt" className="mx-auto w-full max-w-6xl p-4 sm:p-6">
        {children}
      </main>
    </div>
  );
}
