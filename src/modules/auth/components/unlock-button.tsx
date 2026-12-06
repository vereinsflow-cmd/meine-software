"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import styles from "./login-stage.module.css";

/** So lange bleibt das offene Schloss stehen, bevor die Übersicht lädt (Bügel 0,45 s, Glanz 1 s – der läuft beim Laden weiter). */
export const UNLOCK_DELAY_MS = 700;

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
 * `idle` → `checking` (wackelt, „Wird geprüft …“) → `open` (Bügel springt auf, Knopf mint, „Entsperrt“) – oder nach einem
 * Fehler `denied` (schüttelt sich einmal, bleibt zu). Gesperrt, solange geprüft wird und nachdem es offen ist.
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
