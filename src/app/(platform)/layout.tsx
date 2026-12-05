import Link from "next/link";
import { LogOutIcon, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AREA_ICON } from "@/components/shared/area-icons";
import { Brand } from "@/components/shared/brand";
import { logoutAction } from "@/modules/auth/actions";
import { PLATFORM_ACCOUNT_PATH } from "@/modules/platform/access";
import { getTenantContext, requirePlatformAdminPage } from "@/server/tenancy/context";

/**
 * Eigenes Layout für die Systemadministration: Sie braucht keinen Vereinskontext (ein Superadministrator muss
 * keinem Verein angehören) und darf deshalb nicht im Vereinsbereich liegen.
 *
 * Kopfzeile: Logo, ein feiner Strich und „Systemadministration“ als schlichter Text (seit 05.12.2026 statt eines farbigen
 * Schilds), rechts Name, „Mein Konto“, „Zum Verein“ (nur mit Verein) und „Abmelden“. Am Handy nur Logo und Knöpfe als Symbole –
 * Bereichsname und Text passten dort nicht daneben (bei 375 px lief die Zeile mit Verein über); Titel und Satz der Seite sagen, wo
 * man ist.
 *
 * Ohne `twoFactorGate`: Der Rahmen umschließt auch „Mein Konto“, wo Plattform-Administratoren die Pflicht-Zwei-Faktor-Anmeldung
 * einrichten. Die übrigen Seiten prüfen sie selbst.
 */

/** Knöpfe der Kopfzeile: unter 640 px nur das Symbol (40 × 40 px; der Text bleibt als Name für Screenreader), sonst nur der Text. */
const HEADER_BUTTON = "max-sm:size-10 max-sm:px-0";

function HeaderLabel({ icon: Icon, children }: { icon: LucideIcon; children: string }) {
  return (
    <>
      <Icon aria-hidden="true" className="size-4.5 sm:hidden" />
      <span className="max-sm:sr-only">{children}</span>
    </>
  );
}

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePlatformAdminPage({ twoFactorGate: false });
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
          <Button asChild variant="ghost" size="sm" className={HEADER_BUTTON}>
            <Link href={PLATFORM_ACCOUNT_PATH}>
              <HeaderLabel icon={AREA_ICON.profil}>Mein Konto</HeaderLabel>
            </Link>
          </Button>
          {hasClub && (
            <Button asChild variant="outline" size="sm" className={HEADER_BUTTON}>
              <Link href="/dashboard">
                <HeaderLabel icon={AREA_ICON.dashboard}>Zum Verein</HeaderLabel>
              </Link>
            </Button>
          )}
          <form action={logoutAction}>
            <Button type="submit" variant="ghost" size="sm" className={HEADER_BUTTON}>
              <HeaderLabel icon={LogOutIcon}>Abmelden</HeaderLabel>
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
