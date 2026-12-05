import { parseEnv } from "@/server/env";

/**
 * Prüft die Konfiguration beim Start des Servers. Ist sie unvollständig oder unsicher (Platzhalter-Geheimnisse, kein
 * https, Mail nur ins Protokoll), wird der Prozess mit einer klaren Meldung beendet.
 *
 * Ein bloßer Fehler im Start-Hook genügt nicht: Next.js meldet ihn nur als "unhandledRejection" und läuft weiter –
 * der Server bliebe erreichbar, aber in einem halb gestarteten Zustand. Deshalb der harte Abbruch.
 */
export function validateConfigurationOrExit(): void {
  let env: ReturnType<typeof parseEnv>;
  try {
    env = parseEnv();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`\n[VereinsFlow] Der Server wird nicht gestartet.\n${message}\n`);
    process.exit(1);
  }
  // Kein Grund, den Start zu verweigern (nicht jeder Betreiber hat Platz für ClamAV) – aber sichtbar machen.
  if (env.NODE_ENV === "production" && !env.CLAMAV_HOST) {
    console.warn(
      "[VereinsFlow] Kein Virenscanner eingerichtet (CLAMAV_HOST): Hochgeladene Dateien werden nicht auf Viren geprüft. Siehe docs/OPERATIONS.md.",
    );
  }
}
