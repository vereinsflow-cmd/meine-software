import Link from "next/link";
import styles from "./login-stage.module.css";

/**
 * Rahmen der Anmeldeseiten „mit Schloss“ (seit 06.12.2026, Entwurf 10 der Anmeldefenster-Videos in
 * `~/VereinsFlow-Medien/anmeldefenster-videos`; Luis: „ich finde 10 am besten“, ganz wie im Entwurf – das 3D-Fotokarussell der
 * früheren Kinobühne ist entfallen): dunkler Raum mit zwei weichen Lichtern in Grün und Blau, in der Mitte eine Glasfläche mit
 * Logo und dem Formular der Seite (`children`, gebaut mit `StageCard`), darunter Impressum, Datenschutz und „Konto löschen“.
 *
 * Der Hauptknopf trägt ein Schloss (`UnlockButton`): Es wackelt, wenn der Server spürbar lange prüft, springt bei Erfolg auf
 * (der Knopf wird mint, die Glasfläche leuchtet, ein Glanz zieht darüber) und schüttelt sich bei einem Fehler. Glasfläche und
 * Rahmen reagieren darauf per `:has([data-lock="open"])` – dieser Rahmen braucht dafür kein Skript.
 *
 * Sitzt im Layout der Routen-Gruppe `(anmelden)`: Beim Wechsel zwischen Anmelden, Code, Passwort vergessen und neuem Passwort
 * bleibt der Rahmen stehen, nur der Inhalt der Glasfläche wechselt.
 *
 * Reihenfolge für Tastatur und Screenreader: „Zum Inhalt springen“ (Seitenlayout) → Logo → Formular → Impressum, Datenschutz,
 * Konto löschen. Nichts bewegt sich länger als einen Augenblick von selbst; bei „Bewegung reduzieren“ entfallen Wackeln,
 * Schütteln, Glanz und Vergrößern – es bleibt der Farbwechsel des Knopfes.
 */
export function LoginStage({ children }: { children: React.ReactNode }) {
  return (
    <div data-slot="login-stage" className={styles.stage}>
      <main className={styles.holder}>
        {/* Rahmen: trägt Vergrößern und grünes Leuchten beim Aufspringen, damit die weichgezeichnete Glasfläche ruhig bleibt */}
        <div className={styles.frame}>
          <div className={styles.glass} data-stage="glass">
            <Link href="/" className={styles.logo} aria-label="VereinsFlow – Startseite">
              {/* eslint-disable-next-line @next/next/no-img-element -- SVG aus public/, immer die weiße Fassung (Raum ist stets dunkel) */}
              <img src="/brand/logo-weiss.svg" width={840} height={204} alt="" draggable={false} />
            </Link>
            {/* Ziel von „Zum Inhalt springen“: Der nächste Tab-Schritt landet im ersten Feld, nicht auf dem Logo. */}
            <div id="inhalt" className={styles.core}>
              {children}
            </div>
          </div>
        </div>
      </main>
      <footer className={styles.foot}>
        <Link href="/impressum">Impressum</Link>
        <Link href="/datenschutzerklaerung">Datenschutz</Link>
        {/* Öffentliche Anleitung zur Kontolöschung – Google Play verlangt sie ohne Anmeldung erreichbar. */}
        <Link href="/konto-loeschen">Konto löschen</Link>
      </footer>
    </div>
  );
}

/**
 * Inhalt der Glasfläche (wie `AuthCard` auf den übrigen Seiten): kleine Zeile in Versalien, Überschrift (die `h1` der
 * Seite), Beschreibung, das Formular und darunter ein Hinweis mit Trennlinie.
 */
export function StageCard({
  eyebrow,
  title,
  description,
  children,
  footer,
}: {
  eyebrow: string;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <>
      <div className={styles.cardHead}>
        <p className={styles.cardEyebrow}>{eyebrow}</p>
        <h1 className={styles.cardTitle}>{title}</h1>
        {description && <p className={styles.cardText}>{description}</p>}
      </div>
      {children}
      {footer && <p className={styles.cardFoot}>{footer}</p>}
    </>
  );
}
