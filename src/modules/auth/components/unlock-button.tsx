"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import styles from "./login-stage.module.css";

/**
 * So lange bleibt das offene Schloss stehen, bevor die Übersicht lädt: Der Bügel braucht 0,75 s, der Glanz läuft von 0,15 bis
 * 1,15 s – beides ist fertig, bevor die Seite wechselt. Bis 07.12.2026 waren es 0,7 s, das wirkte gehetzt (Luis).
 */
export const UNLOCK_DELAY_MS = 1200;

/** Das Wackeln setzt erst nach dieser Wartezeit ein: Antwortet der Server schneller, springt das Schloss direkt auf. */
const WIGGLE_DELAY_MS = 250;
const WIGGLE_MS = 900;
/** Eine Schwingung in der ersten Hälfte, dann Ruhe; bei 50 % steht das Schloss wieder gerade. */
const WIGGLE: Keyframe[] = [
  { offset: 0, transform: "rotate(0)", easing: "ease-in-out" },
  { offset: 0.125, transform: "rotate(-10deg)", easing: "ease-in-out" },
  { offset: 0.375, transform: "rotate(10deg)", easing: "ease-in-out" },
  { offset: 0.5, transform: "rotate(0)" },
  { offset: 1, transform: "rotate(0)" },
];

/**
 * Zustand des Schlosses für ein Anmeldeformular. Der Server meldet Erfolg mit dem Ziel (`{ redirectTo }`) statt selbst
 * weiterzuleiten: `open(ziel)` lässt das Schloss aufspringen und lädt das Ziel kurz danach als ganze Seite (so bleibt nichts
 * aus der Zeit vor der Anmeldung im Speicher des Browsers). `fail()` zählt Fehlversuche – bei jedem schüttelt sich das Schloss.
 */
export function useUnlock() {
  const [target, setTarget] = useState<string | null>(null);
  const [failures, setFailures] = useState(0);

  useEffect(() => {
    if (!target) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(
      () => window.location.assign(target),
      reduced ? 0 : UNLOCK_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [target]);

  return {
    unlocked: target !== null,
    failures,
    open: (redirectTo: string) => setTarget(redirectTo),
    fail: () => setFailures((count) => count + 1),
  };
}

/**
 * Hauptknopf der Anmeldeseiten mit Schloss (Entwurf 10). `data-lock` steuert das Aussehen in login-stage.module.css:
 * `idle` → `checking` („Wird geprüft …“, wackelt bei spürbarer Wartezeit) → `open` (Bügel hebt sich und schwenkt auf, Knopf
 * mint, „Entsperrt“) – oder nach einem Fehler `denied` (schüttelt sich einmal, bleibt zu). Gesperrt, solange geprüft wird und
 * nachdem es offen ist.
 *
 * Das Wackeln läuft als Web-Animation statt in CSS: Eine CSS-Animation endet beim Wechsel zu `open` sofort, das schräge
 * Schloss spränge gerade. So schwingt es zu Ende, während der Bügel schon aufgeht.
 */
export function UnlockButton({
  pending,
  unlocked,
  failures,
  children,
  pendingLabel = "Wird geprüft …",
}: {
  pending: boolean;
  unlocked: boolean;
  failures: number;
  children: React.ReactNode;
  pendingLabel?: string;
}) {
  const state = unlocked ? "open" : pending ? "checking" : failures > 0 ? "denied" : "idle";
  const busy = pending || unlocked;
  const checking = state === "checking";
  const lockRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const lock = lockRef.current;
    if (!checking || !lock || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const wiggle = lock.animate(WIGGLE, {
      duration: WIGGLE_MS,
      delay: WIGGLE_DELAY_MS,
      iterations: Infinity,
    });
    return () => {
      const { currentIteration, progress } = wiggle.effect?.getComputedTiming() ?? {};
      // Noch nicht begonnen, schon in der Ruhe oder nach einem Fehler neu gezeichnet: einfach beenden.
      if (!lock.isConnected || currentIteration == null || progress == null || progress >= 0.5) {
        wiggle.cancel();
        return;
      }
      // Mitten in der Schwingung: bis zur Mitte der Runde ausschwingen lassen, dort steht das Schloss gerade.
      wiggle.effect?.updateTiming({ iterations: currentIteration + 0.5 });
    };
  }, [checking]);

  return (
    <>
      <Button
        type="submit"
        data-lock={state}
        disabled={busy}
        aria-disabled={busy}
        className="w-full"
      >
        {/* Neuer `key` je Fehlversuch: Das Schloss wird neu gezeichnet und schüttelt sich jedes Mal wieder. */}
        <svg
          ref={lockRef}
          key={failures}
          className={`${styles.lock} size-[1.375rem]`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path className={styles.shackle} d="M7 11V8a5 5 0 0 1 10 0v3" />
          <rect x="4.5" y="11" width="15" height="10" rx="2.5" />
        </svg>
        {unlocked ? "Entsperrt" : pending ? pendingLabel : children}
      </Button>
      {/* Für Screenreader: Der Wechsel zu „Entsperrt“ allein wird nicht überall vorgelesen. */}
      <p role="status" className="sr-only">
        {unlocked ? "Angemeldet. Die Übersicht wird geladen." : ""}
      </p>
    </>
  );
}
