"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MenuIcon } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Brand } from "@/components/shared/brand";
import { ClubLogo } from "@/components/shared/club-logo";
import { cn } from "@/lib/utils";
import { SidebarNav } from "./sidebar-nav";
import type { NavGroup, QuickNavItem } from "./nav";

function isActive(href: string, pathname: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Ein Feld der Leiste: Symbol über kurzer Aufschrift, mindestens 44 px hoch und so breit wie ein Fünftel. Aktiv in der
 * Markenfarbe mit fetter Schrift; sonst gedämpft. Die Aufschrift (11 px) wird bei 320 px Breite notfalls gekürzt.
 */
const TAB =
  "flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 text-2xs leading-tight font-medium text-muted-foreground outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring active:bg-muted motion-reduce:transition-none";
const TAB_ACTIVE = "font-semibold text-primary";

/**
 * Leiste unten am Handy und Tablet (seit 09.12.2026, unter `lg` – dort fehlt die Seitenleiste): Start, Kalender, Helfer,
 * Nachrichten (je nach Rechten, `getQuickNavigation`) und „Mehr“. „Mehr“ öffnet das bisherige Menü mit allen Bereichen (Sheet
 * von links) und ist hervorgehoben, wenn die aktuelle Seite keines der anderen Ziele ist. Vorher brauchte es bis zum Kalender
 * drei Tipps (Menü, Gruppe „Verein“, Eintrag).
 *
 * Die Leiste liegt fest am unteren Rand über dem Home-Indikator (`--safe-bottom`); ihre Höhe samt sicherem Bereich steht in
 * `--app-bottom-offset` (globals.css) – damit halten Seitenrahmen, Chat und klebende Knopfleisten unten Abstand.
 */
export function BottomNav({
  items,
  groups,
  clubName,
  clubLogoUrl,
}: {
  items: QuickNavItem[];
  groups: NavGroup[];
  clubName: string;
  clubLogoUrl: string | null;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const elsewhere = !items.some((item) => isActive(item.href, pathname));

  return (
    <nav
      aria-label="Schnellzugriff"
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 pr-(--safe-right) pb-(--safe-bottom) pl-(--safe-left) backdrop-blur supports-[backdrop-filter]:bg-background/80 lg:hidden print:hidden"
    >
      {/* Die Linie oben zählt mit: Leiste samt Linie ist genau --bottom-nav-height hoch – so viel hält die Seite unten frei. */}
      <ul className="mx-auto flex h-[calc(var(--bottom-nav-height)-1px)] max-w-xl items-stretch gap-1 px-2 py-1.5">
        {items.map((item) => {
          const active = isActive(item.href, pathname);
          return (
            <li key={item.href} className="flex min-w-0 flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(TAB, active && TAB_ACTIVE)}
              >
                {item.icon}
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
        <li className="flex min-w-0 flex-1">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              {/* Name enthält die Aufschrift „Mehr“ (WCAG 2.5.3) und sagt, was der Knopf tut. */}
              <button
                type="button"
                aria-label="Mehr – Menü öffnen"
                className={cn(TAB, elsewhere && TAB_ACTIVE)}
              >
                <MenuIcon className="size-6 shrink-0" aria-hidden="true" />
                <span className="max-w-full truncate">Mehr</span>
              </button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 overflow-y-auto p-0">
              <SheetHeader className="border-b p-4">
                <SheetTitle asChild>
                  <div>
                    <Brand href={null} />
                  </div>
                </SheetTitle>
                {/* Beschreibung des Dialogs: nur Text und schmückendes Logo (ein <p>, deshalb nur Inline-Inhalte). */}
                <SheetDescription className="flex items-center gap-2">
                  <ClubLogo name={clubName} logoUrl={clubLogoUrl} size="sm" />
                  <span className="truncate">{clubName}</span>
                </SheetDescription>
              </SheetHeader>
              <div className="p-3">
                <SidebarNav
                  groups={groups}
                  onNavigate={() => setOpen(false)}
                  animateIn
                  variant="sheet"
                />
              </div>
            </SheetContent>
          </Sheet>
        </li>
      </ul>
    </nav>
  );
}
