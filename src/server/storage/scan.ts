import "server-only";
import { env } from "@/server/env";
import { createClamavScanner } from "./clamav";

/**
 * Virenscan für Uploads (Dokumente, Belege, Nachweise, Vereinslogo) – vor dem Speichern; abgelehnte Dateien werden nie
 * gespeichert.
 *
 * Im Betrieb prüft ClamAV: `CLAMAV_HOST` (im Compose der Dienst `clamav`) schaltet ihn ein, siehe `clamav.ts`. Ist er
 * eingeschaltet, aber nicht erreichbar, werden Uploads abgelehnt. Ohne `CLAMAV_HOST` prüft nichts – dann begrenzen nur die
 * Positivliste der Dateitypen, die Inhaltsprüfung und die Auslieferung als Anhang mit `nosniff` und `sandbox`-CSP das Risiko;
 * beim Start und beim ersten Upload steht dazu eine Warnung im Server-Protokoll. Tests (und wer einen anderen Scanner
 * anbindet) registrieren ihren eigenen mit `registerUploadScanner(...)`.
 */
export interface ScanResult {
  clean: boolean;
  /** Anzeige für den Benutzer, wenn die Datei abgelehnt wird (ohne technische Details). */
  reason?: string;
}

export type UploadScanner = (bytes: Uint8Array, meta: { name: string; mime: string }) => Promise<ScanResult>;

let scanner: UploadScanner | null = null;
/** Ob `scanner` schon feststeht (von Hand registriert oder aus `CLAMAV_HOST` erzeugt). */
let resolved = false;
let warned = false;

/** Eigener Scanner statt ClamAV (bzw. `null`: keiner) – gilt bis zum nächsten Aufruf. */
export function registerUploadScanner(next: UploadScanner | null): void {
  scanner = next;
  resolved = true;
}

function activeScanner(): UploadScanner | null {
  if (!resolved) {
    resolved = true;
    if (env.CLAMAV_HOST)
      scanner = createClamavScanner({ host: env.CLAMAV_HOST, port: env.CLAMAV_PORT });
  }
  return scanner;
}

export const hasUploadScanner = (): boolean => activeScanner() !== null;

export async function scanUpload(bytes: Uint8Array, meta: { name: string; mime: string }): Promise<ScanResult> {
  const active = activeScanner();
  if (!active) {
    if (!warned && process.env.NODE_ENV === "production") {
      warned = true;
      console.warn(
        "[storage] Es ist kein Virenscanner für Uploads eingerichtet (CLAMAV_HOST, siehe docs/OPERATIONS.md).",
      );
    }
    return { clean: true };
  }
  return active(bytes, meta);
}
