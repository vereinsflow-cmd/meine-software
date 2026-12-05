import "server-only";
import net from "node:net";
import type { ScanResult, UploadScanner } from "./scan";

/**
 * Virenscan mit ClamAV: Die Datei geht über TCP an den Dienst `clamd` (Befehl INSTREAM), ohne zusätzliche Abhängigkeit.
 * Im Betrieb läuft clamd als eigener Dienst `clamav` in `docker-compose.prod.yml`; eingeschaltet wird der Scan mit
 * `CLAMAV_HOST` (siehe `scan.ts` und docs/OPERATIONS.md).
 *
 * Ablauf von INSTREAM: Befehl `zINSTREAM\0`, dann die Datei in Stücken (je 4 Byte Länge, Big Endian, und die Bytes), zum
 * Schluss 4 Null-Bytes. clamd antwortet mit `stream: OK`, `stream: <Signatur> FOUND` oder einer Fehlermeldung, die auf
 * `ERROR` endet (z. B. wenn die Datei größer ist als `StreamMaxLength`).
 *
 * Ist clamd nicht erreichbar, antwortet nicht rechtzeitig oder meldet einen Fehler, wird die Datei abgelehnt: lieber ein paar
 * Minuten kein Upload als eine ungeprüfte Datei. Das Protokoll nennt den Grund, nie Dateinamen oder Inhalte.
 */

export interface ClamavOptions {
  host: string;
  port: number;
  /** Höchstdauer einer Prüfung vom Verbinden bis zur Antwort. */
  timeoutMs?: number;
}

/** So viel geht je Stück an clamd (clamd liest Stücke bis zur eigenen Puffergröße; 64 KiB passen immer). */
const CHUNK_BYTES = 64 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
/** Mehr als eine Zeile Antwort erwarten wir nie – größere Antworten sind kaputt und werden abgeschnitten. */
const MAX_REPLY_BYTES = 4096;

export const INFECTED_REASON =
  "Die Datei wurde nicht gespeichert: Der Virenscanner hat darin Schadsoftware gefunden.";
export const SCANNER_UNAVAILABLE_REASON =
  "Die Datei ließ sich gerade nicht auf Viren prüfen und wurde deshalb nicht gespeichert. Bitte versuche es in ein paar Minuten noch einmal.";

export type ClamdVerdict =
  | { verdict: "clean" }
  | { verdict: "infected"; signature: string }
  | { verdict: "error"; detail: string };

/** Deutet die Antwort von clamd (mit oder ohne abschließendes Null-Byte). */
export function parseClamdReply(raw: string): ClamdVerdict {
  const reply = raw.replace(/\0/g, "").trim();
  const body = reply.replace(/^stream:\s*/, "");
  if (body === "OK") return { verdict: "clean" };
  const found = /^(.+?)\s+FOUND$/.exec(body);
  if (found) return { verdict: "infected", signature: found[1]!.trim() };
  return { verdict: "error", detail: reply.slice(0, 200) || "leere Antwort" };
}

/** Rahmen eines Stücks für INSTREAM: 4 Byte Länge (Big Endian), dann die Bytes. */
function frame(bytes: Uint8Array): Buffer {
  const header = Buffer.alloc(4);
  header.writeUInt32BE(bytes.length, 0);
  return Buffer.concat([header, bytes]);
}

/** Schickt die Bytes per INSTREAM an clamd und liefert die rohe Antwort. Lehnt bei Verbindungsfehlern und Zeitablauf ab. */
export function clamdInstream(bytes: Uint8Array, options: ClamavOptions): Promise<string> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let received = 0;
    let settled = false;
    const socket = net.createConnection({ host: options.host, port: options.port });

    const finish = (error: Error | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      const reply = Buffer.concat(chunks).toString("utf8");
      // Hat clamd schon geantwortet (z. B. „size limit exceeded“ und dann die Verbindung geschlossen), zählt die Antwort.
      if (reply.length > 0) resolve(reply);
      else reject(error ?? new Error("clamd hat die Verbindung ohne Antwort geschlossen"));
    };

    const timer = setTimeout(
      () => finish(new Error(`keine Antwort von clamd nach ${Math.round(timeoutMs / 1000)} s`)),
      timeoutMs,
    );

    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
        socket.write(frame(bytes.subarray(offset, offset + CHUNK_BYTES)));
      }
      socket.write(Buffer.alloc(4));
    });
    socket.on("data", (data: Buffer) => {
      if (received < MAX_REPLY_BYTES) chunks.push(data);
      received += data.length;
      // Die Antwort endet mit einem Null-Byte (z-Befehl) – dann ist alles da.
      if (data.includes(0)) finish(null);
    });
    socket.on("end", () => finish(null));
    socket.on("close", () => finish(null));
    socket.on("error", (error) => finish(error));
  });
}

function describe(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string")
    return error.code;
  return error instanceof Error ? error.message : String(error);
}

/** Scanner für `registerUploadScanner` bzw. `CLAMAV_HOST`. */
export function createClamavScanner(options: ClamavOptions): UploadScanner {
  return async (bytes): Promise<ScanResult> => {
    let reply: string;
    try {
      reply = await clamdInstream(bytes, options);
    } catch (error) {
      console.error(
        `[storage] Virenscanner nicht erreichbar (${options.host}:${options.port}, ${describe(error)}) – Upload abgelehnt.`,
      );
      return { clean: false, reason: SCANNER_UNAVAILABLE_REASON };
    }
    const result = parseClamdReply(reply);
    if (result.verdict === "clean") return { clean: true };
    if (result.verdict === "infected") {
      console.warn(`[storage] Virenscanner hat Schadsoftware gefunden (${result.signature}) – Upload abgelehnt.`);
      return { clean: false, reason: INFECTED_REASON };
    }
    console.error(`[storage] Virenscanner meldet einen Fehler (${result.detail}) – Upload abgelehnt.`);
    return { clean: false, reason: SCANNER_UNAVAILABLE_REASON };
  };
}
