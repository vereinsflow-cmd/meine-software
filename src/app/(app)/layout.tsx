import { ClubSwitcher } from "@/components/layout/club-switcher";
import { IdleLogout } from "@/components/layout/idle-logout";
import { MobileNav } from "@/components/layout/mobile-nav";
import { getNavigation } from "@/components/layout/nav";
import { NotificationBell } from "@/components/layout/notification-bell";
import { Sidebar } from "@/components/layout/sidebar";
import { SidebarCollapseProvider } from "@/components/layout/sidebar-collapse";
import { UserMenu } from "@/components/layout/user-menu";
import { CommandPalette } from "@/components/search/command-palette";
import { SearchProvider } from "@/components/search/search-provider";
import { SearchTrigger } from "@/components/search/search-trigger";
import { clubLogoUrl } from "@/lib/club-logo";
import { countUnread } from "@/modules/notifications/service";
import { SetupFrame } from "@/modules/setup/components/setup-frame";
import { SetupShell } from "@/modules/setup/components/setup-shell";
import { getStaticSearchEntries } from "@/modules/search/service";
import { getTaskStats } from "@/modules/tasks/service";
import { env } from "@/server/env";
import { can } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";
import { isSetupLocked } from "@/server/tenancy/setup-gate";
import { listUserClubs } from "@/server/tenancy/clubs";

/**
 * Rahmen für alle Seiten des angemeldeten Bereichs. `requirePageContext` prüft serverseitig Sitzung,
 * Vereinsmitgliedschaft und Vereinsstatus – ohne gültigen Kontext sieht man keine Seite.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePageContext({ setupGate: false }); // umgeleitet wird in der Seite selbst
  // Neuer Verein: bis zum Abschluss der Einrichtung nur der Assistent – ohne Menü, Suche und Benachrichtigungen.
  if (isSetupLocked(ctx)) {
    return (
      <SetupFrame locked>
        <SetupShell
          clubName={ctx.club.name}
          clubLogoUrl={clubLogoUrl(ctx.clubId, ctx.club.logoSha256)}
          clubs={await listUserClubs(ctx.userId)}
          activeClubId={ctx.clubId}
          isPlatformAdmin={ctx.user.isPlatformAdmin}
        >
          {children}
        </SetupShell>
        <IdleLogout idleMinutes={env.SESSION_IDLE_MINUTES} />
      </SetupFrame>
    );
  }

  const [clubs, unread, taskStats] = await Promise.all([
    listUserClubs(ctx.userId),
    countUnread(ctx),
    can(ctx, "tasks:read") ? getTaskStats(ctx) : Promise.resolve(null),
  ]);
  const groups = getNavigation(ctx, {
    isPlatformAdmin: ctx.user.isPlatformAdmin,
    badges: { tasks: taskStats?.mineOpen, notifications: unread },
  });
  const name = `${ctx.user.firstName} ${ctx.user.lastName}`;
  const staticSearchEntries = getStaticSearchEntries(ctx, {
    isPlatformAdmin: ctx.user.isPlatformAdmin,
  });

  return (
    <SetupFrame locked={false}>
      <SearchProvider staticEntries={staticSearchEntries}>
        <SidebarCollapseProvider>
          {/* Schmale, dunkle Symbolleiste (Standard) oder breit mit Text; „Persönlich“ (mit Hilfe & Support) bleibt unten erreichbar. */}
          <Sidebar groups={groups} userName={name} />

          {/* App-Ansicht: Die Kopfzeile reicht bis unter die Statusleiste (`--safe-top`), ihr Inhalt beginnt darunter; unten hält der
              Rahmen den Home-Indikator frei (`--safe-bottom`). Im Browser sind beide 0 (siehe globals.css). */}
          <div className="flex min-w-0 flex-col pb-(--safe-bottom)">
            {/* Kopfzeile wie in der Vorlage „Vertix“ (18.10.2026): ohne eigene Fläche und Linie, die Teile als weiße Pillen. */}
            <header className="sticky top-0 z-30 flex h-(--app-header-offset) items-center gap-2 bg-background/90 px-3 pt-(--safe-top) backdrop-blur supports-[backdrop-filter]:bg-background/75 sm:px-6 xl:px-8 print:hidden">
              <MobileNav
                groups={groups}
                clubName={ctx.club.name}
                clubLogoUrl={clubLogoUrl(ctx.clubId, ctx.club.logoSha256)}
              />
              <ClubSwitcher clubs={clubs} activeId={ctx.clubId} />
              <div className="flex flex-1 justify-center px-2 sm:px-4">
                <SearchTrigger />
              </div>
              <div className="ml-auto flex items-center gap-1 rounded-full bg-card p-1 shadow-xs">
                <NotificationBell unread={unread} />
                <UserMenu name={name} email={ctx.user.email} roleName={ctx.roleName} />
              </div>
            </header>
            <main
              id="inhalt"
              className="mx-auto w-full max-w-[96rem] flex-1 p-4 sm:p-6 xl:p-8 print:max-w-none print:p-0"
            >
              {children}
            </main>
          </div>

          <IdleLogout idleMinutes={env.SESSION_IDLE_MINUTES} />
        </SidebarCollapseProvider>
        <CommandPalette />
      </SearchProvider>
    </SetupFrame>
  );
}
