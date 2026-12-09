import { Fragment, Suspense } from "react";
import type { Metadata } from "next";
import { ChartColumnIcon, EyeOffIcon } from "lucide-react";
import { AREA_ICON } from "@/components/shared/area-icons";
import { CompactEmpty } from "@/components/shared/compact-empty";
import { PageStack } from "@/components/shared/page-section";
import { clubLogoUrl } from "@/lib/club-logo";
import { param, type RawSearchParams } from "@/lib/search-params";
import { getAnalytics } from "@/modules/dashboard/analytics";
import { Analytics, AnalyticsSkeleton } from "@/modules/dashboard/components/analytics";
import {
  FreeShiftsStat,
  FreeShiftsTile,
  HelperHours,
  HelperHoursChart,
  MembersHero,
  MembersStat,
  NextEventsStat,
  NextEventsTile,
  PaymentsTile,
  TasksTile,
} from "@/modules/dashboard/components/kpi-stats";
import type { CustomizeTab } from "@/modules/dashboard/components/customize-dashboard";
import { DashboardHero } from "@/modules/dashboard/components/dashboard-hero";
import { DashboardTabs, type DashboardTab } from "@/modules/dashboard/components/dashboard-tabs";
import {
  FinanceDueCard,
  FinanceKpis,
  FinanceSkeleton,
  PotsCard,
} from "@/modules/dashboard/components/finance-widgets";
import { KpiCarousel } from "@/modules/dashboard/components/kpi-carousel";
import { OnboardingCard } from "@/modules/dashboard/components/onboarding-card";
import { Entrance } from "@/modules/dashboard/components/entrance";
import { CardGrid, Group, StudioFrame } from "@/modules/dashboard/components/layout";
import { SOFT_CARD_SURFACE } from "@/components/ui/surface";
import {
  Anniversaries,
  Birthdays,
  LatestNotifications,
  MyFee,
  MyNextEvents,
  MyShifts,
  MyTasks,
  OpenPayments,
  OpenShifts,
  RecentActivity,
  StaffingWarnings,
  UpcomingEvents,
} from "@/modules/dashboard/components/widgets";
import {
  GROUP_TITLE,
  arrangeBlocks,
  blockLabel,
  blockSize,
  orderedBlocks,
  segmentBlocks,
} from "@/modules/dashboard/layout-prefs";
import { greetingFor, heroFigures, heroStage } from "@/modules/dashboard/hero";
import { getDashboardLayout } from "@/modules/dashboard/layout-service";
import { getOnboarding } from "@/modules/dashboard/onboarding";
import { getDashboard, seesMemberFigures } from "@/modules/dashboard/service";
import { dashboardSources } from "@/modules/dashboard/sources";
import { openChargeTotals } from "@/modules/fees/run";
import { canFinance } from "@/modules/finance/access";
import { getMyFees } from "@/modules/fees/my-fees";
import { getFinanceOverview } from "@/modules/finance/overview";
import { SetupFrameSync } from "@/modules/setup/components/setup-frame";
import {
  DASHBOARD_TABS,
  availableTabs,
  resolveTab,
  type DashboardTabId,
} from "@/modules/dashboard/tabs";
import { can } from "@/server/permissions/policy";
import { formatDateLong } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Dashboard" };

/**
 * Das Dashboard in fünf Reitern (Aufteilung und Begründung: `modules/dashboard/tabs.ts`). Die Seite bleibt EINE Seite – der
 * Reiterwechsel geschieht im Browser (`DashboardTabs`), die Seitenleiste zeigt weiter nur „Dashboard“. Der Server berechnet
 * wie bisher nur, was die Rolle sehen darf; Reiter ohne Inhalt gibt es nicht. Die Diagramme laden per `Suspense` nach.
 *
 * Jede Person kann ihr Dashboard selbst einstellen („Anpassen“): Karten je Reiter ein- und ausblenden, umsortieren und in
 * der Größe ändern – klein, mittel, groß (`modules/dashboard/layout-prefs.ts`, gespeichert je Person und Verein). Ohne eigene
 * Einstellung gilt die Standard-Ansicht (alle „Mittel“).
 *
 * Kopf (seit 21.10.2026): die „Vereins-Bühne“ (`DashboardHero`) – ein dunkles Banner mit den Abteilungsfotos, der Begrüßung,
 * Glas-Chips mit Zahlen und den Knöpfen. Ihre Daten kommen aus `getDashboard` (Abteilungen als eigener, schlanker Block).
 */
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const [ctx, params] = await Promise.all([requirePageContext(), searchParams]);
  const now = new Date();
  // Mitglieder, Termine und Helferstunden brauchen Kennzahlen und Diagramme gleichermaßen – EINMAL geladen, beiden mitgegeben.
  const sources = dashboardSources(ctx, now);
  // Rollen ohne Mitgliederzahlen (Mitglied, Helfer, Kassenprüfer) sehen in der Übersicht zuerst das Eigene: die nächsten Termine
  // mit der eigenen Antwort, die Einsätze und den eigenen Beitrag (seit 09.12.2026) – statt der Kennzahlen-Karten.
  const personal = !seesMemberFigures(ctx);
  // Lässt sich die eigene Einstellung nicht lesen (etwa weil ein laufender Server die neue Spalte noch nicht kennt), gilt die
  // Standard-Ansicht – das Dashboard als Startseite soll daran nie scheitern. Ebenso ohne Beitrag, falls der sich nicht lesen lässt.
  const [data, layout, onboarding, myFees] = await Promise.all([
    getDashboard(ctx, now, sources),
    getDashboardLayout(ctx).catch(() => null),
    getOnboarding(ctx),
    personal ? getMyFees(ctx).catch(() => null) : null,
  ]);
  const {
    members,
    events,
    shifts,
    tasks,
    notifications,
    birthdays,
    anniversaries,
    activity,
    payments,
  } = data;

  // Einmal berechnen, von mehreren Reitern verwendet. Das `catch` verhindert eine „unbehandelte Ablehnung“, falls kein
  // Reiter die Daten abholt; die Reiter selbst bekommen einen Fehler weiterhin zu sehen.
  const analytics = getAnalytics(ctx, now, sources);
  analytics.catch(() => undefined);
  // Reiter „Finanzen“ (Etappe 20): nur mit „Finanzen ansehen“ (dann gibt es auch die offenen Zahlungen). Lädt nach, damit das
  // Dashboard nicht auf die Finanzen wartet – dieselben Zahlen wie die Übersicht der Finanzen.
  const finance = payments
    ? Promise.all([getFinanceOverview(ctx), openChargeTotals(ctx)]).then(
        ([overview, openCharges]) => ({ overview, openCharges }),
      )
    : null;
  finance?.catch(() => undefined);

  /** Eigene Größe einer Karte („Anpassen“); ohne Einstellung „Mittel“. */
  const sizeOf = (tab: DashboardTabId, id: string) => blockSize(layout?.tabs[tab], id);
  const kpiSize = sizeOf("uebersicht", "kennzahlen");
  // Große Fassung der Kennzahlen (seit 18.10.2026 Stil der Vorlage „Vertix“ in VereinsFlow-Blau): nur, wenn Mitglieder, Termine
  // und Schichten da sind und die Kennzahlen nicht auf „Klein“ stehen – sonst gleich große Farbkarten im einfachen Raster (mit
  // „Ungelesen“ statt Mitgliederzahl, oder als schmale Reihe ohne Grafiken).
  const studio = Boolean(members && events && shifts) && kpiSize !== "s";
  // Die Summe der offenen Zahlungen steht als erste (blaue) Kachel im Viererblock – nur, solange sie nicht über „Anpassen“
  // ausgeblendet sind. Die Karte mit den einzelnen Rechnungen (und „Bezahlt“) bleibt weiter unten.
  const hiddenOverview = new Set(layout?.tabs.uebersicht?.hidden ?? []);
  // Mitglieder, Termine und freie Helferplätze stehen dann in den Kennzahlen – im Banner nicht noch einmal (seit 09.12.2026,
  // Design-Durchsicht vom 11.11.2026). Wer die Kennzahlen ausblendet oder keine sieht, behält die Zahlen im Banner.
  const kpisShown = Boolean(members) && !hiddenOverview.has("kennzahlen");
  const paymentsTile = studio && payments !== null && !hiddenOverview.has("zahlungen");
  const organizer = can(ctx, "tasks:manage");

  // Große Fassung (wie die Vorlage): links die Mitglieder-Karte, in der Mitte vier Kacheln in einer Karte (die erste blau), rechts
  // die Helferstunden. Gemessen wird die Breite des Reiters: ab 66 rem drei Spalten, ab 40 rem zwei (Stunden darunter über die
  // ganze Breite), am Handy alles untereinander.
  // Je Kachel: Schlüssel und Inhalt (`hot`: die erste ist blau).
  const tiles: { key: string; render: (hot: boolean) => React.ReactNode }[] =
    studio && events && shifts
      ? [
          ...(paymentsTile && payments
            ? [
                {
                  key: "zahlungen",
                  render: (hot: boolean) => (
                    <PaymentsTile payments={payments} size={kpiSize} hot={hot} />
                  ),
                },
              ]
            : []),
          {
            key: "termine",
            render: (hot: boolean) => <NextEventsTile events={events} size={kpiSize} hot={hot} />,
          },
          ...(tasks
            ? [
                {
                  key: "aufgaben",
                  render: (hot: boolean) => (
                    <TasksTile tasks={tasks} organizer={organizer} size={kpiSize} hot={hot} />
                  ),
                },
              ]
            : []),
          {
            key: "plaetze",
            render: (hot: boolean) => <FreeShiftsTile shifts={shifts} size={kpiSize} hot={hot} />,
          },
        ]
      : [];
  // `grid-cols-1` (= minmax(0, 1fr)) auch am Handy: Ohne feste Spalte wuchs sie mit dem breitesten Inhalt – die Monatsachse der
  // Helferstunden („Jan 26 … Nov 26“) schob ab November alle Karten über den Bildschirmrand.
  const studioTop =
    studio && members && shifts ? (
      <div
        role="group"
        aria-label="Kennzahlen"
        className="grid grid-cols-1 gap-4 @[40rem]/studio:grid-cols-2 @[66rem]/studio:grid-cols-[minmax(0,1.05fr)_minmax(0,1.25fr)_minmax(0,1.1fr)]"
      >
        <Entrance index={0} className="[&>*]:h-full">
          <MembersHero
            members={members}
            size={kpiSize}
            actions={[
              { href: "/mitglieder", label: "Alle Mitglieder", icon: <AREA_ICON.mitglieder /> },
              ...(can(ctx, "members:read")
                ? [{ href: "/mitglieder/statistik", label: "Statistik", icon: <ChartColumnIcon /> }]
                : []),
            ]}
          />
        </Entrance>
        <Entrance index={1} className="[&>*]:h-full">
          <div
            data-kpi-tiles=""
            className={cn(SOFT_CARD_SURFACE, "grid grid-cols-2 gap-2.5 p-2.5")}
          >
            {tiles.map((tile, index) => (
              <div
                key={tile.key}
                className={cn(
                  "min-w-0 [&>*]:h-full",
                  tiles.length % 2 === 1 && index === tiles.length - 1 && "col-span-2",
                )}
              >
                {tile.render(index === 0)}
              </div>
            ))}
          </div>
        </Entrance>
        <Entrance
          index={2}
          className="@[40rem]/studio:col-span-2 @[66rem]/studio:col-span-1 [&>*]:h-full"
        >
          <HelperHoursChart hours={shifts.hours} size={kpiSize} />
        </Entrance>
      </div>
    ) : null;

  // Die Karten je Reiter, die die Rolle sehen darf – Reihenfolge und Sichtbarkeit bestimmt danach die eigene Einstellung.
  const blocks: Record<DashboardTabId, Record<string, React.ReactNode>> = {
    uebersicht: {
      // „Erste Schritte“ nur für den Vereinsadministrator, solange noch etwas offen ist.
      ...(onboarding
        ? {
            "erste-schritte": (
              <OnboardingCard steps={onboarding} size={sizeOf("uebersicht", "erste-schritte")} />
            ),
          }
        : {}),
      // Kennzahlen nur mit Mitgliederzahlen. In der großen Fassung ordnet `StudioFrame` sie an (siehe `tabContent`); hier steht
      // dann nur das Paar oben.
      ...(members
        ? {
            kennzahlen: studioTop ?? (
              <KpiCarousel size={kpiSize}>
                <MembersStat members={members} density={kpiSize} />
                {events && <NextEventsStat events={events} density={kpiSize} />}
                {shifts && <FreeShiftsStat shifts={shifts} density={kpiSize} />}
                {shifts && <HelperHours hours={shifts.hours} density={kpiSize} />}
              </KpiCarousel>
            ),
          }
        : {}),
      // Offene Zahlungen nur für Berechtigte (Vereinsadministrator, Vorstand; Kassenprüfer nur lesend) – seit 09.12.2026 nach
      // „Für dich“ (Reihenfolge: `DASHBOARD_BLOCKS`); die Summe samt „überfällig“ steht mit den Kennzahlen schon oben.
      ...(payments
        ? {
            zahlungen: (
              <OpenPayments payments={payments} size={sizeOf("uebersicht", "zahlungen")} />
            ),
          }
        : {}),
      ...(personal && events
        ? {
            "meine-termine": (
              <MyNextEvents
                events={events}
                canRespond={can(ctx, "events:participate")}
                size={sizeOf("uebersicht", "meine-termine")}
              />
            ),
          }
        : {}),
      ...(tasks
        ? {
            aufgaben: (
              <MyTasks
                tasks={tasks}
                organizer={organizer}
                size={sizeOf("uebersicht", "aufgaben")}
              />
            ),
          }
        : {}),
      ...(shifts
        ? { einsaetze: <MyShifts shifts={shifts} size={sizeOf("uebersicht", "einsaetze")} /> }
        : {}),
      // Nur, wenn der Verein Beiträge in VereinsFlow führt und das Konto mit einem Mitglied verbunden ist.
      ...(myFees?.active
        ? { beitrag: <MyFee fees={myFees} size={sizeOf("uebersicht", "beitrag")} /> }
        : {}),
      benachrichtigungen: (
        <LatestNotifications
          notifications={notifications}
          size={sizeOf("uebersicht", "benachrichtigungen")}
        />
      ),
    },
    termine: {
      ...(events
        ? {
            veranstaltungen: (
              <UpcomingEvents events={events} size={sizeOf("termine", "veranstaltungen")} />
            ),
          }
        : {}),
      ...(shifts
        ? { schichten: <OpenShifts shifts={shifts} size={sizeOf("termine", "schichten")} /> }
        : {}),
      auswertungen: (
        <Suspense fallback={<AnalyticsSkeleton />}>
          <Analytics
            data={analytics}
            size={sizeOf("termine", "auswertungen")}
            topics={["events", "hours"]}
            description="Veranstaltungen und Helferstunden im Zeitverlauf"
          />
        </Suspense>
      ),
    },
    mitglieder: {
      ...(birthdays
        ? {
            geburtstage: (
              <Birthdays birthdays={birthdays} size={sizeOf("mitglieder", "geburtstage")} />
            ),
          }
        : {}),
      // Runde Mitgliedsjubiläen (Ehrungen) – nur, wer Mitglieder vereinsweit oder der eigenen Abteilungen sieht.
      ...(anniversaries
        ? {
            jubilaeen: (
              <Anniversaries
                anniversaries={anniversaries}
                size={sizeOf("mitglieder", "jubilaeen")}
              />
            ),
          }
        : {}),
      ...(members
        ? {
            auswertungen: (
              <Suspense fallback={<AnalyticsSkeleton />}>
                <Analytics
                  data={analytics}
                  size={sizeOf("mitglieder", "auswertungen")}
                  topics={["members"]}
                  description="Verteilung und Entwicklung der Mitglieder"
                />
              </Suspense>
            ),
          }
        : {}),
    },
    finanzen: finance
      ? {
          "finanz-zahlen": (
            <Suspense fallback={<FinanceSkeleton label="Zahlen der Finanzen" />}>
              <FinanceKpis data={finance} size={sizeOf("finanzen", "finanz-zahlen")} />
            </Suspense>
          ),
          "finanz-steht-an": (
            <Suspense fallback={<FinanceSkeleton label="Punkte der Finanzen" />}>
              <FinanceDueCard
                data={finance}
                size={sizeOf("finanzen", "finanz-steht-an")}
                canManage={canFinance(ctx, "finance:manage")}
              />
            </Suspense>
          ),
          toepfe: (
            <Suspense fallback={<FinanceSkeleton label="Töpfe" />}>
              <PotsCard data={finance} size={sizeOf("finanzen", "toepfe")} />
            </Suspense>
          ),
        }
      : {},
    aktivitaet: {
      ...(activity
        ? {
            aktivitaet: (
              <RecentActivity entries={activity} size={sizeOf("aktivitaet", "aktivitaet")} />
            ),
          }
        : {}),
      ...(tasks
        ? {
            auswertungen: (
              <Suspense fallback={<AnalyticsSkeleton />}>
                <Analytics
                  data={analytics}
                  size={sizeOf("aktivitaet", "auswertungen")}
                  topics={["tasks"]}
                  description="Aufgaben nach Status"
                />
              </Suspense>
            ),
          }
        : {}),
    },
  };

  /** Inhalt eines Reiters: Karten in eigener Reihenfolge; Karten derselben Gruppe unter einer Überschrift. */
  function tabContent(tab: DashboardTabId) {
    const available = blocks[tab];
    const { shown: arranged } = arrangeBlocks(tab, Object.keys(available), layout?.tabs[tab]);
    const shown = arranged;
    if (shown.length === 0) {
      return (
        <CompactEmpty card icon={<EyeOffIcon />} accent="slate" title="Alle Karten ausgeblendet">
          Über „Anpassen“ oben blendest du Karten dieses Bereichs wieder ein.
        </CompactEmpty>
      );
    }
    // Große Fassung der Übersicht: Die Kennzahlen stehen über die ganze Breite, die übrigen Karten davor und danach.
    const at = shown.indexOf("kennzahlen");
    if (tab === "uebersicht" && studioTop && at >= 0) {
      const before = shown.slice(0, at);
      const after = shown.slice(at + 1);
      // Gemeinsam für beide Seiten: Steht „Für dich“ vor und nach den Kennzahlen, bekommt die zweite Gruppe eine eigene Kennung.
      const seen = new Set<string>();
      return (
        <StudioFrame
          before={before.length > 0 ? renderBlocks(tab, before, true, seen) : null}
          top={studioTop}
          after={after.length > 0 ? renderBlocks(tab, after, true, seen) : null}
          size={kpiSize}
        />
      );
    }
    return renderBlocks(tab, shown);
  }

  /** Karten in der angegebenen Reihenfolge; aufeinanderfolgende Karten derselben Gruppe unter einer Überschrift. */
  function renderBlocks(
    tab: DashboardTabId,
    shown: string[],
    inStudio = false,
    seen = new Set<string>(),
  ) {
    const available = blocks[tab];
    const segments = segmentBlocks(tab, shown);
    // Eine einzelne Liste (z. B. Geburtstage) und die Auswertungen: ab 1280 px nebeneinander – Liste ein Drittel, Diagramm
    // zwei Drittel –, statt eine fast leere, breite Karte über einem Diagramm. Gibt es keine Auswertung (Rolle), wird der
    // Platz nicht leer gehalten (`has-[…:empty]`).
    // Steht eine der beiden auf „Groß“, bekommt jede die volle Breite.
    const pair =
      segments.length === 2 &&
      segments.some((segment) => segment.kind === "single" && segment.id === "auswertungen") &&
      segments.every((segment) => segment.kind === "single" || segment.ids.length === 1) &&
      shown.every((id) => sizeOf(tab, id) !== "l");
    return (
      <div
        className={cn(
          // `grid-cols-1` (= minmax(0, 1fr)): Die Karten dürfen schmaler werden als ihr Inhalt es von selbst wäre – neben der
          // Spalte der Kennzahlen ist weniger Platz.
          "grid grid-cols-1 gap-10",
          pair &&
            "xl:grid-cols-3 xl:items-start xl:gap-7 xl:has-[>[data-analytics]:empty]:grid-cols-1",
        )}
      >
        {segments.map((segment, index) => {
          if (segment.kind === "single") {
            const content = <Fragment key={segment.id}>{available[segment.id]}</Fragment>;
            return pair ? (
              // Oben bündig mit der Karte daneben (die steht unter einer Gruppenüberschrift)
              <div key={segment.id} data-analytics="" className="min-w-0 xl:col-span-2 xl:pt-9">
                {content}
              </div>
            ) : (
              content
            );
          }
          // Die erste Gruppe behält ihre bekannte Kennung (z. B. „g-fuer-dich“); kommt sie ein zweites Mal vor, eine eigene
          // (an ihrer ersten Karte festgemacht – jede Karte gibt es je Reiter nur einmal, auch über beide Seiten der Kennzahlen).
          const id = seen.has(segment.group)
            ? `g-${segment.group}-${segment.ids[0]}`
            : `g-${segment.group}`;
          seen.add(segment.group);
          const group = (
            <Group key={`${segment.group}-${index}`} id={id} title={GROUP_TITLE[segment.group]}>
              <CardGrid
                items={segment.ids.map((blockId) => ({
                  id: blockId,
                  node: available[blockId],
                  // Unter den Kennzahlen steht „Meine Aufgaben“ über die volle Breite (wie die Liste der Vorlage), außer man hat
                  // sie auf „Klein“ gestellt.
                  wide:
                    sizeOf(tab, blockId) === "l" ||
                    (inStudio && blockId === "aufgaben" && sizeOf(tab, blockId) !== "s"),
                }))}
              />
            </Group>
          );
          return pair ? (
            <div key={`${segment.group}-${index}`} className="min-w-0">
              {group}
            </div>
          ) : (
            group
          );
        })}
      </div>
    );
  }

  const available = availableTabs(data);
  const shownTabs = DASHBOARD_TABS.filter((tab) => available.includes(tab.id));
  const tabs: DashboardTab[] = shownTabs.map((tab) => ({ ...tab, content: tabContent(tab.id) }));

  // Für das Fenster „Anpassen“: je Reiter die erlaubten Karten in der aktuellen Reihenfolge, mit Sichtbarkeit.
  const customize: CustomizeTab[] = shownTabs.map((tab) => {
    const prefs = layout?.tabs[tab.id];
    const hidden = new Set(prefs?.hidden ?? []);
    return {
      id: tab.id,
      label: tab.label,
      blocks: orderedBlocks(tab.id, Object.keys(blocks[tab.id]), prefs).map((id) => ({
        id,
        label: blockLabel(tab.id, id),
        visible: !hidden.has(id),
        size: blockSize(prefs, id),
      })),
    };
  });

  return (
    <PageStack>
      {/* Wer hier ankommt, ist nicht (mehr) in der Einrichtung – steht noch deren Rahmen, wird er ersetzt. */}
      <SetupFrameSync locked={false} />
      {/* Kopf: die „Vereins-Bühne“ – Begrüßung, Rolle · Datum, Zahlen, Knöpfe nach Rechten und „Anpassen“
          (modules/dashboard/components/dashboard-hero.tsx). Fotos nur von Abteilungen, die die Rolle sehen darf. */}
      <DashboardHero
        greeting={greetingFor(now)}
        firstName={ctx.user.firstName}
        roleName={ctx.roleName}
        dateLabel={formatDateLong(now)}
        club={{ name: ctx.club.name, logoUrl: clubLogoUrl(ctx.clubId, ctx.club.logoSha256) }}
        {...heroStage(data.departments ?? [])}
        figures={kpisShown ? [] : heroFigures(data)}
        can={{
          createEvent: can(ctx, "events:create"),
          createMember: can(ctx, "members:create"),
          readEvents: can(ctx, "events:read"),
        }}
        customize={customize}
      />

      {/* Der Hinweis auf unbesetzte Schichten steht über den Reitern: Wichtiges soll nicht hinter einem Reiter verschwinden. */}
      {shifts && <StaffingWarnings warnings={shifts.warnings} />}

      <DashboardTabs tabs={tabs} initial={resolveTab(param(params, "tab"), available)} />
    </PageStack>
  );
}
