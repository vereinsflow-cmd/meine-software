import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, ensureLedger, login, open } from "./helpers";

/**
 * Berichte im Browser (Etappe 17–18): Der Reiter „Berichte“ zeigt den Kassenbericht des Jahres (Konten, Einnahmen,
 * Ausgaben, Bereiche, Nachrichtlich), „Buchungsjournal (CSV)“ lädt die Buchungen herunter, „Kassenbericht drucken“ führt zur
 * schlichten Druckansicht. Zahlen prüfen Unit- und Integrationstests (tests/unit/cash-report.test.ts,
 * tests/integration/finance-report.test.ts). Mitglieder ohne Finanzrecht sehen nichts davon.
 */

const YEAR = Number(
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric" }).format(
    new Date(),
  ),
);

test.describe("Berichte – Kassenwart", () => {
  test("Kassenbericht ansehen, Buchungsjournal herunterladen, drucken", async ({ page }) => {
    test.setTimeout(120_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await open(page, "/finanzen");
    await page
      .getByRole("navigation", { name: "Bereiche der Finanzen" })
      .getByRole("link", { name: "Berichte" })
      .click();
    await expect(page).toHaveURL(/\/finanzen\/berichte$/);
    for (const name of ["Konten", "Einnahmen", "Ausgaben", "Nach Bereichen", "Nachrichtlich"])
      await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
    await expect(page.getByRole("table", { name: `Kontenentwicklung ${YEAR}` })).toBeVisible();
    await expect(page.getByText(/^Einnahmen im wirtschaftlichen Geschäftsbetrieb: /)).toBeVisible();
    expect(await violations(page), "Berichte").toEqual([]);

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Buchungsjournal (CSV)" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`Buchungsjournal-${YEAR}.csv`);
    const csv = readFileSync((await download.path())!, "utf8");
    expect(csv.replace(/^﻿/, "").split("\r\n")[0]).toMatch(
      /^Buchungsdatum;Belegdatum;Buchungsnummer;Art;Konto;Buchungstext;/,
    );
    expect(csv).toContain(";Anfangsbestand;");

    await page.getByRole("link", { name: "Kassenbericht drucken" }).click();
    await expect(page).toHaveURL(new RegExp(`/finanzen/berichte/kassenbericht\\?jahr=${YEAR}$`));
    const sheet = page.getByRole("article", { name: `Kassenbericht ${YEAR}` });
    await expect(sheet).toContainText("1. Konten");
    await expect(sheet).toContainText("Ort, Datum, Unterschrift Kassenwart");
    await expect(sheet).toContainText("Geprüft: Ort, Datum, Unterschrift Kassenprüfer");
    expect(await violations(page), "Kassenbericht").toEqual([]);
    const print = page.getByRole("button", { name: "Drucken", exact: true });
    await expect(print).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(print).toBeHidden();
    await expect(sheet).toBeVisible();
    await page.emulateMedia({ media: "screen" });
  });
});

test.describe("Berichte – ohne Finanzrecht", () => {
  test("Mitglied sieht weder Bericht noch Export", async ({ page }) => {
    await login(page, USERS.mitglied);
    await open(page, "/finanzen/berichte");
    await expect(page.getByText("Kein Zugriff")).toBeVisible();
    const response = await page.request.get(`/api/finanzen/export?jahr=${YEAR}`);
    expect(response.status()).toBe(403);
  });
});
