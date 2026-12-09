import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, login, open } from "./helpers";

/**
 * Listen zum Drucken und Exportieren (ADR-0026): Telefonliste (mit CSV), Geburtstage, Adressetiketten und die
 * Teilnehmerliste einer Veranstaltung. Inhalt und Rechte prüft tests/integration/member-lists.test.ts.
 */

test.describe("Drucken & Exportieren", () => {
  test("Telefonliste, Geburtstage und Etiketten aus der Mitgliederliste", async ({ page }) => {
    await login(page, USERS.vorstand);
    await open(page, "/mitglieder");
    await page.getByRole("link", { name: "Drucken & Exportieren" }).first().click();
    await expect(page).toHaveURL(/\/mitglieder\/listen$/);
    expect(await violations(page), "Drucken & Exportieren").toEqual([]);

    await page.getByRole("button", { name: "Telefonliste öffnen" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Telefonliste" })).toBeVisible();
    await expect(page.getByRole("table", { name: /Telefonliste/ })).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Als CSV" }).click();
    expect((await download).suggestedFilename()).toMatch(/^telefonliste-.*\.csv$/);
    expect(await violations(page), "Telefonliste").toEqual([]);

    await open(page, "/mitglieder/listen");
    await page.getByRole("button", { name: "Geburtstagsliste öffnen" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^Geburtstage / })).toBeVisible();

    await open(page, "/mitglieder/listen");
    await page.getByLabel("Etikettenbogen").selectOption("2x7");
    await page.getByRole("button", { name: "Etiketten öffnen" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Adressetiketten" })).toBeVisible();
    await expect(page.getByText(/2 × 7 je Bogen/)).toBeVisible();
    await expect(page.getByRole("region", { name: /^Etikettenbogen 1 von / })).toBeVisible();
    expect(await violations(page), "Adressetiketten").toEqual([]);
  });

  test("Teilnehmerliste einer Veranstaltung", async ({ page }) => {
    await login(page, USERS.admin);
    await open(page, "/veranstaltungen");
    await page
      .getByRole("link", { name: /Sommerfest 2026/ })
      .first()
      .click();
    await page.getByRole("link", { name: "Teilnehmerliste drucken" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Teilnehmerliste: Sommerfest 2026" }),
    ).toBeVisible();
    await page.getByLabel("Mit Spalte „Unterschrift“").check();
    await page.getByRole("button", { name: "Übernehmen" }).click();
    await expect(page).toHaveURL(/unterschrift=1/);
    expect(await violations(page), "Teilnehmerliste").toEqual([]);
  });

  test("Mitglied ohne Rechte sieht den Knopf nicht", async ({ page }) => {
    await login(page, USERS.mitglied);
    await open(page, "/mitglieder/listen/telefon");
    await expect(page.getByRole("heading", { level: 1, name: "Telefonliste" })).toHaveCount(0);
  });
});
