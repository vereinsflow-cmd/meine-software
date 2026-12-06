import type { Viewport } from "next";
import { LoginStage } from "@/modules/auth/components/login-stage";

/**
 * Die Anmeldeseiten sind in Hell und Dunkel ein dunkler Raum – also auch die Fläche hinter Uhrzeit und Akku. Deshalb hier die
 * feste Farbe des Raums (`--room` in login-stage.module.css) statt der hellen Kopfzeilenfarbe der übrigen Seiten: Browser
 * färben danach ihre Leiste, die iPhone-App wählt danach helle Schrift in der Statusleiste. Ohne `media` – daran erkennt
 * `ThemeColorSync`, dass diese Farbe nicht dem gewählten Design folgt.
 */
export const viewport: Viewport = {
  themeColor: "#070b14",
};

/**
 * Anmelden, zweiter Schritt (Code), Passwort vergessen und neues Passwort: alle im selben Rahmen mit Glasfläche und Schloss
 * (`LoginStage`, siehe docs/DESIGN.md „Anmeldeseiten mit Schloss“). Als Layout bleibt der Rahmen beim Wechsel zwischen diesen
 * Seiten stehen; jede Seite liefert nur den Inhalt der Glasfläche (`StageCard`). Registrierung, Einladung, Beitritt,
 * Ersteinrichtung und „Kein Verein“ bleiben im schmalen Rahmen von `(auth)`.
 *
 * Prüfungen (angemeldet? Ersteinrichtung offen? Zwischenstand des Codes?) stehen in den Seiten selbst – ein Layout wird beim
 * Seitenwechsel nicht neu ausgeführt.
 */
export default function StageLayout({ children }: { children: React.ReactNode }) {
  return <LoginStage>{children}</LoginStage>;
}
