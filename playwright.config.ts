import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";
import { appRoleUrl } from "./scripts/lib/app-role";
import {
  E2E_BASE_URL,
  E2E_DATABASE,
  E2E_DEFAULT_DATABASE,
  E2E_PORT,
} from "./tests/e2e/environment";
import { APP_ROLE_TEST_PASSWORD } from "./tests/setup/env";

/**
 * Ende-zu-Ende-Tests im Browser.
 *
 * - Eigener Server auf Port 3100 mit eigener Datenbank (`vf_e2e`, wird vor dem Lauf neu aufgebaut und
 *   mit den Demo-Daten befüllt) – die Entwicklungsdatenbank bleibt unberührt.
 * - Parallele Läufe (z. B. zweite Sitzung in einem anderen Worktree) brauchen eigenen Port und eigene Datenbank:
 *   E2E_PORT=3400 E2E_DATABASE=vf_e2e_zwei npx playwright test (siehe tests/e2e/environment.ts).
 * - Browser: standardmäßig das von Playwright installierte Chromium (`npx playwright install chromium`).
 *   Wer bereits Edge/Chrome hat, kann es ohne Download nutzen: PLAYWRIGHT_CHANNEL=msedge (oder chrome).
 */
const channel = process.env.PLAYWRIGHT_CHANNEL || undefined;
const E2E_STORAGE_DIR = "./.local/e2e-storage";

const adminUrl =
  process.env.TEST_DATABASE_ADMIN_URL ??
  "postgresql://vereinsflow:vereinsflow@localhost:5432/postgres";
const e2eUrl = new URL(adminUrl);
e2eUrl.pathname = `/${E2E_DATABASE}`;

export default defineConfig({
  testDir: "tests/e2e",
  // Playwright leert diesen Ordner zu Beginn jedes Laufs – ein paralleler Lauf (E2E_DATABASE) bekommt deshalb einen eigenen.
  outputDir:
    E2E_DATABASE === E2E_DEFAULT_DATABASE ? "test-results" : `.local/test-results-${E2E_DATABASE}`,
  // Alle Tests teilen sich eine Datenbank und laufen deshalb nacheinander.
  workers: 1,
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: E2E_BASE_URL,
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    // Die Smartphone-Tests (*.mobil.spec.ts) erwarten das mobile Layout und laufen nur im Projekt "mobil".
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], channel },
      testIgnore: /.*\.mobil\.spec\.ts/,
    },
    { name: "mobil", use: { ...devices["Pixel 7"], channel }, testMatch: /.*\.mobil\.spec\.ts/ },
  ],
  webServer: {
    // Immer der Dev-Server: Der Produktionsstart verlangt bewusst https, SMTP und echte Geheimnisse (siehe src/server/env.ts) –
    // das passt nicht zu einem Test auf http://localhost. Der Produktions-Build selbst wird in der CI separat geprüft.
    command: `npm run dev -- -p ${E2E_PORT}`,
    url: `${E2E_BASE_URL}/anmelden`,
    // Mit eigenem Port (paralleler Lauf) nie einen schon laufenden Server mitbenutzen – das wäre der einer anderen Sitzung.
    reuseExistingServer: !process.env.CI && !process.env.E2E_PORT,
    timeout: 180_000,
    env: {
      // Wie im Betrieb mit der eingeschränkten Rolle (nur Zeilen lesen und schreiben, siehe scripts/lib/app-role.ts) –
      // braucht eine Seite mehr Rechte, fällt das hier auf und nicht erst auf dem Server.
      DATABASE_URL: appRoleUrl(e2eUrl.toString(), APP_ROLE_TEST_PASSWORD),
      APP_URL: E2E_BASE_URL,
      MAIL_TRANSPORT: "file",
      // Hochgeladene Dateien der Tests landen getrennt vom echten Speicher (wird vor jedem Lauf geleert, siehe global-setup).
      STORAGE_DIR: E2E_STORAGE_DIR,
      MAX_UPLOAD_MB: "1", // klein gehalten, damit der Test „Datei zu groß“ nicht viele Megabyte übertragen muss
      NEXT_DIST_DIR: ".next-e2e",
      NEXT_TELEMETRY_DISABLED: "1",
      SESSION_IDLE_MINUTES: "60",
      // Rechnungen auslesen ist an, aber nie mit echtem Schlüssel: Anfragen laufen ins Leere (Port 9 nimmt nichts an) und
      // enden als „ließ sich nicht auslesen“. Den Erfolgsfall täuscht der Test im Browser vor (rechnungen.spec.ts).
      ANTHROPIC_API_KEY: "e2e-kein-echter-schluessel",
      ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
    },
  },
});
