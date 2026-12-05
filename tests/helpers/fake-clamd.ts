import net from "node:net";

/**
 * Nachgebauter ClamAV-Dienst (clamd) für Tests des Virenscans (src/server/storage/clamav.ts): versteht `zINSTREAM\0` und
 * die Stücke danach und antwortet wie clamd – sauber, Fund, Größenfehler oder gar nicht.
 */

export type FakeClamdBehaviour = "ok" | "found" | "limit" | "silent";

export interface FakeClamd {
  port: number;
  /** Was clamd als Datei empfangen hat (aus den Stücken zusammengesetzt). */
  received: () => Buffer;
  /** Der Befehl vor den Stücken. */
  command: () => string;
  /** Anzahl der Stücke (ohne das abschließende leere). */
  chunkCount: () => number;
  close: () => Promise<void>;
}

export async function fakeClamd(behaviour: FakeClamdBehaviour): Promise<FakeClamd> {
  let command = "";
  let chunkCount = 0;
  let payload = Buffer.alloc(0);
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    let commandDone = false;
    socket.on("data", (data: Buffer) => {
      buffer = Buffer.concat([buffer, data]);
      if (!commandDone) {
        const end = buffer.indexOf(0);
        if (end < 0) return;
        command = buffer.subarray(0, end).toString("utf8");
        buffer = buffer.subarray(end + 1);
        commandDone = true;
      }
      while (buffer.length >= 4) {
        const length = buffer.readUInt32BE(0);
        if (length === 0) {
          buffer = buffer.subarray(4);
          if (behaviour === "ok") socket.end("stream: OK\0");
          if (behaviour === "found") socket.end("stream: Eicar-Test-Signature FOUND\0");
          return;
        }
        if (buffer.length < 4 + length) return;
        payload = Buffer.concat([payload, buffer.subarray(4, 4 + length)]);
        buffer = buffer.subarray(4 + length);
        chunkCount += 1;
        if (behaviour === "limit") {
          // Wie clamd bei Überschreiten von StreamMaxLength: Fehlermeldung und Verbindung zu.
          socket.end("INSTREAM size limit exceeded. ERROR\0");
          return;
        }
      }
    });
    socket.on("error", () => {});
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: (server.address() as net.AddressInfo).port,
    received: () => payload,
    command: () => command,
    chunkCount: () => chunkCount,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        // Offene Verbindungen (Verhalten „silent“) nicht abwarten.
        for (const socket of sockets) socket.destroy();
      }),
  };
}

/** Ein Port, auf dem sicher niemand lauscht. */
export async function closedPort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}
