import type { Viewport } from "next";
import { LoginStage } from "@/modules/auth/components/login-stage";

/**
 * Die Bühne ist in Hell und Dunkel Nacht – also auch die Fläche hinter Uhrzeit und Akku. Deshalb hier eine feste dunkle Farbe
 * (der obere Rand des Himmels, siehe `.sky` in login-stage.module.css) statt der hellen Kopfzeilenfarbe der übrigen Seiten:
 * Browser färben danach ihre Leiste, die iPhone-App wählt danach helle Schrift in der Statusleiste. Ohne `media` – daran
 * erkennt `ThemeColorSync`, dass diese Farbe nicht dem gewählten Design folgt.
 */
export const viewport: Viewport = {
  themeColor: "#0b1838",
};

/**
 * Anmelden, zweiter Schritt (Code), Passwort vergessen und neues Passwort: alle auf derselben Kinobühne über den ganzen
 * Bildschirm (`LoginStage`, siehe docs/DESIGN.md „Anmeldeseiten als Kinobühne“). Als Layout bleibt die Bühne beim Wechsel
 * zwischen diesen Seiten stehen und dreht weiter; jede Seite liefert nur den Inhalt der Glasfläche (`StageCard`).
 * Registrierung, Einladung, Beitritt, Ersteinrichtung und „Kein Verein“ bleiben im schmalen Rahmen von `(auth)`.
 *
 * Prüfungen (angemeldet? Ersteinrichtung offen? Zwischenstand des Codes?) stehen in den Seiten selbst – ein Layout wird beim
 * Seitenwechsel nicht neu ausgeführt.
 */
export default function StageLayout({ children }: { children: React.ReactNode }) {
  return <LoginStage>{children}</LoginStage>;
}
