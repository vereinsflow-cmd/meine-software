import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, login, open } from "./helpers";

/**
 * Mehrere Mitglieder auf einmal bearbeiten (ADR-0029): Auswahlmodus der Mitgliederliste, Vorschau mit Anzahl und
 * Übersprungenen, Ausführen, Bericht. Rechte, Gründe und Mandantentrennung prüft tests/integration/members-bulk.test.ts.
 */
test.describe("Sammelbearbeitung", () => {
  test("zwei Mitglieder auswählen, eigenes Feld setzen, Bericht ansehen", async ({ page }) => {
    await login(page, USERS.admin);
    await open(page, "/mitglieder");
    await page.getByRole("link", { name: "Mehrere auswählen" }).click();
    await expect(page).toHaveURL(/auswahl=1/);

    const list = page.getByRole("list", { name: "Mitglieder zur Auswahl" });
    const boxes = list.getByRole("checkbox");
    await boxes.nth(0).click();
    await boxes.nth(1).click();
    const bar = page.getByRole("region", { name: "Aktionen für die Auswahl" });
    await expect(bar.getByText("2 Mitglieder ausgewählt")).toBeVisible();
    await expect(bar.getByRole("link", { name: "Etiketten" })).toHaveAttribute(
      "href",
      /\/mitglieder\/listen\/etiketten\?ids=/,
    );

    await bar.getByLabel("Aktion wählen").selectOption({ label: "Eigenes Feld setzen" });
    await bar.getByLabel("Feld", { exact: true }).selectOption({ label: "Trikotgröße" });
    await bar.getByLabel(/Neuer Wert/).selectOption("XL");
    await bar.getByRole("button", { name: "Weiter zur Vorschau" }).click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/^2 Mitglieder/)).toBeVisible();
    expect(await violations(page), "Vorschau der Sammelbearbeitung").toEqual([]);
    await dialog.getByRole("button", { name: /ausführen|Nichts zu ändern/ }).click();
    await expect(dialog.getByRole("heading", { name: /^Erledigt:/ })).toBeVisible();
    await expect(dialog.getByText(/geändert, \d+ übersprungen\./)).toBeVisible();
    await dialog.getByRole("button", { name: "Fertig" }).click();
    await expect(bar.getByText("Noch nichts ausgewählt")).toBeVisible();

    // „Alle auf dieser Seite“ wählt alle Kästchen der Liste.
    await page.getByText("Alle auf dieser Seite").click();
    await expect(bar.getByText(/\d+ Mitglieder ausgewählt/)).toBeVisible();
  });
});
