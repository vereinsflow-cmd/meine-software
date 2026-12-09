import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, login, open } from "./helpers";

/**
 * Papierkorb (ADR-0027) im Browser: Die Demo-Daten legen eine gelöschte Aufgabe und eine gelöschte Veranstaltung (Entwurf) in
 * den Papierkorb. Anna stellt die Veranstaltung wieder her, löscht sie über „Weitere Aktionen“ erneut (Ausgangszustand für
 * die übrigen Tests) und löscht die Aufgabe endgültig. Rechte, Fristen und Aufräumen prüft tests/integration/trash.test.ts.
 */
test.describe("Papierkorb", () => {
  test("wiederherstellen und endgültig löschen", async ({ page }) => {
    await login(page, USERS.admin);
    await open(page, "/aufgaben");
    await page.getByRole("link", { name: "Papierkorb" }).click();
    await expect(page).toHaveURL(/\/papierkorb$/);
    await expect(page.getByRole("heading", { level: 1, name: "Papierkorb" })).toBeVisible();
    await expect(page.getByText("Grillabend (verworfen)")).toBeVisible();
    await expect(page.getByText("Alte Hallenzeiten abfragen")).toBeVisible();
    expect(await violations(page), "Papierkorb").toEqual([]);

    // Veranstaltung zurückholen …
    await page.getByRole("button", { name: "Grillabend (verworfen) wiederherstellen" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Wiederherstellen" }).click();
    await expect(page.getByText("Veranstaltung wiederhergestellt.")).toBeVisible();
    await expect(page.getByText("Grillabend (verworfen)")).toHaveCount(0);

    // … sie steht wieder bei den Veranstaltungen (Entwürfe) und lässt sich erneut löschen.
    await open(page, "/veranstaltungen?q=Grillabend");
    await page
      .getByRole("link", { name: /Grillabend \(verworfen\)/ })
      .first()
      .click();
    await page.getByRole("button", { name: "Weitere Aktionen" }).click();
    await page.getByRole("menuitem", { name: "Löschen" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("Papierkorb");
    await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
    await expect(page).toHaveURL(/\/veranstaltungen$/);

    // Aufgabe endgültig löschen.
    await open(page, "/papierkorb");
    await expect(page.getByText("Grillabend (verworfen)")).toBeVisible();
    await page
      .getByRole("button", { name: "Alte Hallenzeiten abfragen endgültig löschen" })
      .click();
    await expect(page.getByRole("alertdialog")).toContainText("nicht rückgängig");
    await page.getByRole("alertdialog").getByRole("button", { name: "Endgültig löschen" }).click();
    await expect(page.getByText("Aufgabe endgültig gelöscht.")).toBeVisible();
    await expect(page.getByText("Alte Hallenzeiten abfragen")).toHaveCount(0);
  });

  test("Mitglied ohne Löschrechte sieht keinen Papierkorb", async ({ page }) => {
    await login(page, USERS.mitglied);
    await open(page, "/papierkorb");
    await expect(page.getByText("Kein Zugriff")).toBeVisible();
  });
});
