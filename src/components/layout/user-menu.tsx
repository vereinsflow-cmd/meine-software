"use client";

import { useRef, useTransition } from "react";
import Link from "next/link";
import { LogOutIcon, MoonIcon, MonitorIcon, SunIcon } from "lucide-react";
import { AREA_ICON } from "@/components/shared/area-icons";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { forgetDevicePush } from "@/lib/push-client";
import { logoutAction } from "@/modules/auth/actions";
import { useThemeSwitch, type ThemeChoice } from "./theme-switch";

export function UserMenu({
  name,
  email,
  roleName,
}: {
  name: string;
  email: string;
  roleName: string;
}) {
  const { theme, switchTo, originOf } = useThemeSwitch();
  // Der Kreis beim Wechsel der Darstellung wächst vom Knopf des Menüs aus (das Menü selbst ist dann schon zu).
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [, startTransition] = useTransition();

  // Erst dieses Gerät als Push-Empfänger entfernen (solange die Sitzung noch gilt), dann abmelden: Auf einem geteilten Gerät
  // erscheinen so nach dem Abmelden keine Meldungen der bisherigen Person mehr.
  function signOut() {
    startTransition(async () => {
      await forgetDevicePush();
      await logoutAction();
    });
  }
  const initials = name
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          variant="ghost"
          // Steht schon in der weißen Pille der Kopfzeile – keine eigene Fläche in Ruhe.
          className="h-10 gap-2 rounded-full bg-transparent px-1.5 sm:pr-3 sm:pl-1.5 dark:bg-transparent"
        >
          {/* Der Name des Knopfs kommt aus dem unsichtbaren Text („Benutzermenü von …“), nicht aus einem aria-label: Er
              enthält so den sichtbaren Namen, die Initialen sind nur Schmuck (WCAG 2.5.3 „Label in Name“). */}
          <Avatar className="size-8" aria-hidden="true">
            <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
              {initials}
            </AvatarFallback>
          </Avatar>
          <span
            aria-hidden="true"
            className="hidden max-w-56 truncate text-sm font-medium sm:inline"
          >
            {name}
          </span>
          <span className="sr-only">Benutzermenü von {name}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-medium">{name}</p>
          <p className="truncate text-xs text-muted-foreground">{email}</p>
          <p className="text-xs text-muted-foreground">{roleName}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profil">
            <AREA_ICON.profil /> Mein Profil
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/mein-beitrag">
            <AREA_ICON.beitrag /> Mein Beitrag
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/datenschutz">
            <AREA_ICON.datenschutz /> Datenschutz
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-muted-foreground">Darstellung</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => switchTo(value as ThemeChoice, originOf(triggerRef.current))}
        >
          <DropdownMenuRadioItem value="light">
            <SunIcon /> Hell
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <MoonIcon /> Dunkel
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <MonitorIcon /> Wie Gerät
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={signOut}>
          <LogOutIcon /> Abmelden
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
