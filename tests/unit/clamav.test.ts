import { afterEach, describe, expect, it, vi } from "vitest";
import {
  INFECTED_REASON,
  SCANNER_UNAVAILABLE_REASON,
  clamdInstream,
  createClamavScanner,
  parseClamdReply,
} from "@/server/storage/clamav";
import { type FakeClamd, closedPort, fakeClamd } from "../helpers/fake-clamd";

/**
 * Virenscan mit ClamAV (src/server/storage/clamav.ts): Protokoll INSTREAM gegen einen nachgebauten clamd, Deutung der
 * Antworten, Verhalten bei Ausfall (Datei ablehnen statt ungeprüft speichern) und das Einschalten über `CLAMAV_HOST`.
 */

const servers: FakeClamd[] = [];
async function clamd(behaviour: Parameters<typeof fakeClamd>[0]): Promise<FakeClamd> {
  const server = await fakeClamd(behaviour);
  servers.push(server);
  return server;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe("Antwort von clamd", () => {
  it("OK ist sauber, FOUND nennt die Signatur, alles andere ist ein Fehler", () => {
    expect(parseClamdReply("stream: OK\0")).toEqual({ verdict: "clean" });
    expect(parseClamdReply("stream: Win.Test.EICAR_HDB-1 FOUND\0")).toEqual({
      verdict: "infected",
      signature: "Win.Test.EICAR_HDB-1",
    });
    expect(parseClamdReply("INSTREAM size limit exceeded. ERROR\0")).toEqual({
      verdict: "error",
      detail: "INSTREAM size limit exceeded. ERROR",
    });
    expect(parseClamdReply("")).toEqual({ verdict: "error", detail: "leere Antwort" });
  });
});

describe("INSTREAM", () => {
  it("schickt den Befehl und die Datei in Stücken zu 64 KiB, unverändert", async () => {
    const server = await clamd("ok");
    const bytes = new Uint8Array(150 * 1024).map((_, index) => index % 251);
    const reply = await clamdInstream(bytes, { host: "127.0.0.1", port: server.port });
    expect(parseClamdReply(reply)).toEqual({ verdict: "clean" });
    expect(server.command()).toBe("zINSTREAM");
    expect(server.chunkCount()).toBe(3);
    expect(Buffer.compare(server.received(), Buffer.from(bytes))).toBe(0);
  });

  it("eine leere Datei geht als bloßes Ende an clamd", async () => {
    const server = await clamd("ok");
    const reply = await clamdInstream(new Uint8Array(), { host: "127.0.0.1", port: server.port });
    expect(parseClamdReply(reply)).toEqual({ verdict: "clean" });
    expect(server.chunkCount()).toBe(0);
  });
});

describe("Scanner für Uploads", () => {
  const file = { name: "beleg.pdf", mime: "application/pdf" };

  it("sauber → darf gespeichert werden", async () => {
    const server = await clamd("ok");
    const scan = createClamavScanner({ host: "127.0.0.1", port: server.port });
    await expect(scan(new TextEncoder().encode("%PDF-1.7"), file)).resolves.toEqual({
      clean: true,
    });
  });

  it("Schadsoftware → abgelehnt; das Protokoll nennt die Signatur, nicht die Datei", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const server = await clamd("found");
    const scan = createClamavScanner({ host: "127.0.0.1", port: server.port });
    await expect(scan(new TextEncoder().encode("x"), file)).resolves.toEqual({
      clean: false,
      reason: INFECTED_REASON,
    });
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]![0])).toContain("Eicar-Test-Signature");
    expect(String(warn.mock.calls[0]![0])).not.toContain("beleg.pdf");
  });

  it("Datei zu groß für clamd → abgelehnt mit „später noch einmal“", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const server = await clamd("limit");
    const scan = createClamavScanner({ host: "127.0.0.1", port: server.port });
    await expect(scan(new Uint8Array(200 * 1024), file)).resolves.toEqual({
      clean: false,
      reason: SCANNER_UNAVAILABLE_REASON,
    });
    expect(String(error.mock.calls[0]![0])).toContain("size limit exceeded");
  });

  it("clamd nicht erreichbar → abgelehnt statt ungeprüft gespeichert", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const scan = createClamavScanner({ host: "127.0.0.1", port: await closedPort() });
    await expect(scan(new Uint8Array(10), file)).resolves.toEqual({
      clean: false,
      reason: SCANNER_UNAVAILABLE_REASON,
    });
    expect(String(error.mock.calls[0]![0])).toContain("ECONNREFUSED");
  });

  it("clamd antwortet nicht → nach der Wartezeit abgelehnt", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const server = await clamd("silent");
    const scan = createClamavScanner({ host: "127.0.0.1", port: server.port, timeoutMs: 200 });
    await expect(scan(new Uint8Array(10), file)).resolves.toEqual({
      clean: false,
      reason: SCANNER_UNAVAILABLE_REASON,
    });
    expect(String(error.mock.calls[0]![0])).toContain("keine Antwort");
  });
});

describe("Einschalten über CLAMAV_HOST", () => {
  afterEach(() => {
    delete process.env.CLAMAV_HOST;
    delete process.env.CLAMAV_PORT;
    vi.resetModules();
  });

  it("mit CLAMAV_HOST prüft jeder Upload bei clamd, ohne prüft nichts", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const server = await clamd("found");
    process.env.CLAMAV_HOST = "127.0.0.1";
    process.env.CLAMAV_PORT = String(server.port);
    vi.resetModules();
    const withScanner = await import("@/server/storage/scan");
    expect(withScanner.hasUploadScanner()).toBe(true);
    await expect(
      withScanner.scanUpload(new TextEncoder().encode("x"), {
        name: "a.pdf",
        mime: "application/pdf",
      }),
    ).resolves.toEqual({ clean: false, reason: INFECTED_REASON });

    delete process.env.CLAMAV_HOST;
    vi.resetModules();
    const without = await import("@/server/storage/scan");
    expect(without.hasUploadScanner()).toBe(false);
    await expect(
      without.scanUpload(new TextEncoder().encode("x"), { name: "a.pdf", mime: "application/pdf" }),
    ).resolves.toEqual({ clean: true });
  });
});
