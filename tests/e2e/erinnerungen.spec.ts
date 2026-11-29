import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, createFeeRun, ensureLedger, login, open, revertFeeRun } from "./helpers";

/**
 * Erinnerungen im Browser (Etappe 14): Die Seite „Erinnerungen“ (frisch erstellte Beiträge sind noch nicht dran),
 * Einstellungen speichern und wieder zurückstellen, am Beitrag das Fenster „Ausbuchen“ – nur öffnen: Ausgebucht ist
 * endgültig, der Lauf ließe sich danach nicht mehr zurücknehmen. Versand, Stufen, Mahngebühr und Ausbuchen prüft der
 * Integrationstest (tests/integration/charge-reminders.test.ts) – dafür braucht es Beiträge, die schon Wochen überfällig
 * sind.
 */

test.describe("Erinnerungen – Kassenwart", () => {
  test("Seite, Einstellungen, Fenster „Ausbuchen“", async ({ page }) => {
    test.setTimeout(150_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    const runUrl = await createFeeRun(page);

    await open(page, "/finanzen/beitraege/erinnerungen");
    await expect(page.getByRole("heading", { name: "Niemand ist dran" })).toBeVisible();
    expect(await violations(page), "Erinnerungen").toEqual([]);

    // Einstellungen speichern, nach dem Neuladen prüfen, zurückstellen
    const settings = page.getByRole("region", { name: "Einstellungen" });
    await settings.getByLabel("Erinnern nach (Tage überfällig)").fill("10");
    await settings.getByLabel("Mahngebühr ab der Mahnung (€)").fill("2,50");
    await settings.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Einstellungen für Erinnerungen gespeichert.")).toBeVisible({
      timeout: 20_000,
    });
    await open(page, "/finanzen/beitraege/erinnerungen");
    await expect(page.getByText(/wenn ein Beitrag 10 Tage überfällig ist/)).toBeVisible();
    await expect(settings.getByLabel("Mahngebühr ab der Mahnung (€)")).toHaveValue("2,50");
    await settings.getByLabel("Erinnern nach (Tage überfällig)").fill("14");
    await settings.getByLabel("Mahngebühr ab der Mahnung (€)").fill("");
    await settings.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText(/wenn ein Beitrag 14 Tage überfällig ist/)).toBeVisible({
      timeout: 20_000,
    });

    // Am Beitrag: „Ausbuchen“ öffnen, Grund ist Pflicht, wieder schließen
    await open(page, "/finanzen/beitraege/offen");
    await page
      .getByRole("row")
      .filter({ hasText: "Familie Krüger" })
      .getByRole("link", { name: "Familie Krüger" })
      .click();
    await page.getByRole("button", { name: "Ausbuchen" }).click();
    const dialog = page.getByRole("dialog", { name: /^Beitrag B-\d{4}-\d{4} ausbuchen\?$/ });
    await expect(dialog).toContainText("endgültig");
    expect(await violations(page), "Fenster Ausbuchen").toEqual([]);
    await dialog.getByRole("button", { name: "Ausbuchen" }).click();
    await expect(dialog.getByText("Bitte gib kurz den Grund an.")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await revertFeeRun(page, runUrl, "E2E-Test Erinnerungen");
  });
});
