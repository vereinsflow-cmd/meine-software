/**
 * Prüft den Virenscanner: Ist ClamAV (clamd) erreichbar, lässt er eine harmlose Datei durch und erkennt er die
 * EICAR-Testdatei (die weltweit übliche Probe für Virenscanner – kein echter Virus)?
 *
 *   docker compose -f docker-compose.prod.yml --env-file .env.production run --rm tools npm run scan:check
 *
 * Liest CLAMAV_HOST und CLAMAV_PORT (Vorgabe 3310). Gibt 0 zurück, wenn alles passt, sonst 1.
 */
import { clamdInstream, parseClamdReply } from "../src/server/storage/clamav";

// In zwei Teilen, damit diese Quelldatei selbst nicht als Testvirus erkannt wird (z. B. vom Virenscanner eines Laptops).
const EICAR = ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"].join(
  "",
);

async function main(): Promise<number> {
  const host = process.env.CLAMAV_HOST;
  const port = Number(process.env.CLAMAV_PORT || 3310);
  if (!host) {
    console.error("CLAMAV_HOST ist nicht gesetzt – es ist kein Virenscanner eingerichtet.");
    return 1;
  }
  const options = { host, port, timeoutMs: 60_000 };

  const clean = parseClamdReply(
    await clamdInstream(new TextEncoder().encode("Protokoll der Mitgliederversammlung"), options),
  );
  if (clean.verdict !== "clean") {
    console.error(`Eine harmlose Datei wurde nicht durchgelassen: ${JSON.stringify(clean)}`);
    return 1;
  }
  const probe = parseClamdReply(await clamdInstream(new TextEncoder().encode(EICAR), options));
  if (probe.verdict !== "infected") {
    console.error(`Die EICAR-Testdatei wurde nicht erkannt: ${JSON.stringify(probe)}`);
    return 1;
  }
  console.log(
    `Virenscanner unter ${host}:${port} arbeitet: harmlose Datei durchgelassen, Testvirus erkannt (${probe.signature}).`,
  );
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(
      `Virenscanner unter ${process.env.CLAMAV_HOST}:${process.env.CLAMAV_PORT || 3310} nicht erreichbar: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    process.exit(1);
  },
);
