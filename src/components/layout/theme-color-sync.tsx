"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";

/** Farben der Kopfzeile (= Seitengrund `--background`), gleich wie in `viewport.themeColor` in app/layout.tsx. */
const STATUS_BAR = { light: "#f4f4f6", dark: "#0b0b0c" } as const;

/**
 * Hält die Farbe der Statusleiste auf dem Handy passend zum gewählten Design: Wer im Profilmenü „Hell“ oder „Dunkel“ fest
 * einstellt, bekommt die Leiste in dieser Farbe – sonst folgt sie wie bisher der Einstellung des Geräts.
 *
 * Angepasst wird nur das Farbpaar mit `media` aus app/layout.tsx. Seiten mit eigener, fester Farbe (die Anmeldeseiten, siehe
 * app/(anmelden)/layout.tsx) geben sie ohne `media` an und behalten sie.
 *
 * Next.js setzt die Angaben bei jedem Seitenwechsel neu ein – mit den Vorgaben, ohne das fest gewählte Design, und erst kurz
 * nach dem Wechsel. Deshalb beobachtet der Abgleich den Seitenkopf und läuft, sobald sich dort etwas ändert.
 */
export function ThemeColorSync() {
  const { theme } = useTheme();
  useEffect(() => {
    const apply = () => {
      document
        .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][media]')
        .forEach((meta) => {
          const color =
            theme === "light" || theme === "dark"
              ? STATUS_BAR[theme]
              : meta.media.includes("dark")
                ? STATUS_BAR.dark
                : STATUS_BAR.light;
          // Nur schreiben, wenn sich etwas ändert – sonst riefe sich der Beobachter endlos selbst auf.
          if (meta.content !== color) meta.content = color;
        });
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["content", "media"],
    });
    return () => observer.disconnect();
  }, [theme]);
  return null;
}
