import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, ensureLedger, login, open } from "./helpers";

/**
 * DATEV-Export im Browser (ADR-0024): Der Kassenwart trägt unter „Konten und Kategorien“ → „DATEV-Export“ Berater- und
 * Mandantennummer und die Kontonummern ein; danach lädt „DATEV-Export“ auf der Seite Berichte den Buchungsstapel des Jahres.
 * Wiederholbar und unabhängig von der Reihenfolge: Der Test bucht selbst eine Einnahme (Anfangsbestände stehen nicht im
 * Export) und überschreibt JEDES Nummernfeld – frühere Tests legen eigene Konten und Kategorien an. Format, Prüfungen und
 * den Zustand „nicht eingerichtet“ prüfen Unit- und Integrationstests (tests/unit/datev-extf.test.ts,
 * tests/integration/finance-datev.test.ts).
 */

const YEAR = Number(
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric" }).format(
    new Date(),
  ),
);

test.describe("DATEV-Export – Kassenwart", () => {
  test("einrichten, Vorschläge einsetzen, Buchungsstapel herunterladen", async ({ page }) => {
    test.setTimeout(120_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);

    // Eine Buchung von heute – damit das Jahr sicher etwas zum Exportieren hat.
    await page.getByRole("button", { name: "Neue Buchung" }).click();
    const dialog = page.getByRole("dialog", { name: "Neue Buchung" });
    await dialog.getByText("Einnahme", { exact: true }).click();
    await dialog.getByLabel("Betrag in €").fill("12,00");
    await dialog.getByLabel("Beschreibung").fill("E2E DATEV Spende");
    await dialog.getByLabel("Kategorie").selectOption({ label: "Spenden" });
    await dialog.getByRole("button", { name: "Einnahme buchen" }).click();
    await expect(dialog).toHaveCount(0);

    await open(page, "/finanzen/einstellungen");
    const section = page.getByRole("region", { name: "DATEV-Export" });
    await section.getByLabel("Beraternummer").fill("29098");
    await section.getByLabel("Mandantennummer").fill("55003");
    await section.getByLabel("Kontenrahmen").selectOption("42");
    await section.getByLabel("Sachkontenlänge").selectOption("5");
    await section.getByLabel("Anfangsbestände mit ausgeben").uncheck();

    await section.getByRole("button", { name: "Vorschläge einsetzen" }).click();
    await expect(section.getByLabel("DATEV-Konto für Mitgliedsbeiträge")).not.toHaveValue("");

    // Jedes Feld selbst setzen: Konten fortlaufend (jedes braucht eine eigene Nummer), Kategorien alle gleich.
    const accounts = section.getByRole("list", { name: "Konten" }).getByRole("textbox");
    const accountCount = await accounts.count();
    expect(accountCount).toBeGreaterThan(0);
    for (let i = 0; i < accountCount; i += 1) await accounts.nth(i).fill(String(18_100 + i * 100));
    for (const group of ["Einnahmen", "Ausgaben", "Programm"]) {
      const fields = section.getByRole("list", { name: group, exact: true }).getByRole("textbox");
      const count = await fields.count();
      expect(count, group).toBeGreaterThan(0);
      for (let i = 0; i < count; i += 1) await fields.nth(i).fill("63000");
    }
    expect(await violations(page), "Einstellungen").toEqual([]);
    await section.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("DATEV-Einstellungen gespeichert.")).toBeVisible();

    await open(page, "/finanzen/berichte");
    await expect(
      page.getByRole("heading", { level: 2, name: "Für den Steuerberater (DATEV)" }),
    ).toBeVisible();
    await expect(page.getByText(/Die Datei nicht in Excel öffnen und speichern/)).toBeVisible();
    expect(await violations(page), "Berichte").toEqual([]);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "DATEV-Export", exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`EXTF_Buchungsstapel_${YEAR}.csv`);
    // Windows-1252: ein Byte je Zeichen, kein BOM.
    const lines = readFileSync((await download.path())!, "latin1").split("\r\n");
    expect(lines[0]).toMatch(/^"EXTF";700;21;"Buchungsstapel";13;\d{17};;"VF";"";"";29098;55003;/);
    expect(lines[1]).toMatch(/^Umsatz \(ohne Soll\/Haben-Kz\);Soll\/Haben-Kennzeichen;/);
    const booked = lines.find((line) => line.includes('"E2E DATEV Spende"'));
    expect(booked, "Zeile der eigenen Buchung").toMatch(
      /^12,00;"S";"EUR";;;"";18\d00;63000;"";\d{4};/,
    );
  });
});

test.describe("DATEV-Export – ohne Finanzrecht", () => {
  test("Mitglied bekommt keine Datei", async ({ page }) => {
    await login(page, USERS.mitglied);
    const response = await page.request.get(`/api/finanzen/export/datev?jahr=${YEAR}`);
    expect(response.status()).toBe(403);
  });
});
