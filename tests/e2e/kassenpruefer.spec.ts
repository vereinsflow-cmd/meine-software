import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, ensureLedger, login, loginSettled, open, openNavGroup } from "./helpers";

/**
 * Standardrolle „Kassenprüfer“ im Browser (ADR-0024), mit dem Demo-Konto aus dem Seed (nur Benutzerkonto, kein
 * Mitgliedsprofil): Er sieht die Finanzen, lädt Buchungsjournal und DATEV-Datei herunter – und kann nichts ändern. Nur
 * lesend und auf das Neue beschränkt: Dass Kassenbuch, Übersicht und Abschluss ohne Schreibknöpfe dastehen, prüft der Test
 * der eigenen Rolle in finanzen.spec.ts; dass jede Action und jede Route ihn ablehnt, tests/integration/auditor-actions.test.ts.
 */

const YEAR = Number(
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric" }).format(
    new Date(),
  ),
);

test.describe("Kassenprüfer – Finanzen ansehen und exportieren", () => {
  test("Menü, Berichte mit Download, Beiträge ohne Mitglieder-Links, Einstellungen ohne Formular, kein Schreiben", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // Das Kassenbuch richtet der Kassenwart ein – der Kassenprüfer kann es nicht.
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await page.context().clearCookies();

    await loginSettled(page, USERS.kassenpruefer);
    const nav = page.getByRole("navigation", { name: "Hauptnavigation" }).first();
    await openNavGroup(nav, "Organisation");
    await expect(nav.getByRole("link", { name: "Finanzen" })).toBeVisible();
    // Keine Mitgliederliste, keine Benutzerverwaltung.
    await expect(nav.getByRole("link", { name: "Mitglieder", exact: true })).toHaveCount(0);

    // Berichte: Kassenbericht ansehen, Buchungsjournal herunterladen.
    await open(page, "/finanzen/berichte");
    await expect(
      page.getByRole("heading", { level: 2, name: "Konten", exact: true }),
    ).toBeVisible();
    expect(await violations(page), "Berichte").toEqual([]);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Buchungsjournal (CSV)" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`Buchungsjournal-${YEAR}.csv`);
    expect(
      readFileSync((await download.path())!, "utf8")
        .replace(/^﻿/, "")
        .split("\r\n")[0],
    ).toMatch(/^Buchungsdatum;Belegdatum;Buchungsnummer;/);

    // DATEV: Datei (eingerichtet, z. B. nach datev.spec.ts) oder die Meldung, was fehlt – aber nie „keine Berechtigung“.
    const datev = await page.request.get(`/api/finanzen/export/datev?jahr=${YEAR}`);
    expect([200, 409]).toContain(datev.status());
    // Die Karte nennt ihm den Kassenwart statt eines Links zum Einrichten.
    await expect(
      page.getByRole("heading", { level: 2, name: "Für den Steuerberater (DATEV)" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "DATEV-Export einrichten" })).toHaveCount(0);

    // Beiträge und Spenden: Namen ja, Links zur Mitgliederseite nein (die dürfte er nicht öffnen) – auch nicht hinter
    // „Adresse von … fehlt“ unter „Das steht an“.
    for (const path of [
      "/finanzen/beitraege",
      "/finanzen/beitraege/familien",
      "/finanzen/lastschrift",
      "/finanzen/spenden",
      "/finanzen/spenden/spender",
    ]) {
      await open(page, path);
      await expect(page.getByText("Kein Zugriff")).toHaveCount(0);
      await expect(page.locator('main a[href^="/mitglieder"]'), path).toHaveCount(0);
    }
    await open(page, "/finanzen/beitraege");
    expect(await violations(page), "Beiträge").toEqual([]);

    // Rechnungen: Seite offen; eine unbekannte Rechnung ist „nicht gefunden“, nicht „verboten“.
    await open(page, "/finanzen/rechnungen");
    await expect(page.getByText("Kein Zugriff")).toHaveCount(0);
    expect((await page.request.get("/api/finanzen/rechnungen/gibt-es-nicht/datei")).status()).toBe(
      404,
    );

    // Einstellungen: DATEV nur als Zusammenfassung – kein Formular, keine Berater- oder Mandantennummer.
    await open(page, "/finanzen/einstellungen");
    const section = page.getByRole("region", { name: "DATEV-Export" });
    await expect(section).toBeVisible();
    await expect(section.getByText(/^(Noch nicht eingerichtet|Kontenrahmen SKR )/)).toBeVisible();
    await expect(section.getByRole("textbox")).toHaveCount(0);
    await expect(section.getByRole("button")).toHaveCount(0);
    await expect(page.getByLabel("Beraternummer")).toHaveCount(0);
    expect(await violations(page), "Einstellungen").toEqual([]);

    // Schreiben über die Schnittstelle: abgelehnt.
    const upload = await page.request.post("/api/finanzen/belege", {
      headers: { origin: new URL(page.url()).origin },
      multipart: {
        entryId: "gibt-es-nicht",
        file: { name: "beleg.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n") },
      },
    });
    expect(upload.status()).toBe(403);
  });
});
