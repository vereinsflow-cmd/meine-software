import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, ensureLedger, login, open } from "./helpers";

/**
 * Reiter „Finanzen“ des Dashboards (Etappe 20): Wer „Finanzen ansehen“ darf, bekommt ihn mit vier Farbkarten (Kontostand,
 * offene Beiträge, Überschuss bzw. Fehlbetrag, Spenden), „Das steht an“ und „Töpfe“ – dieselben Zahlen wie die Übersicht der
 * Finanzen; die Karten führen dorthin. Mitglieder ohne Finanzrecht haben den Reiter nicht.
 */

test.describe("Dashboard – Finanzen", () => {
  test("Vorstand: Kennzahlen, Das steht an, Töpfe – mit Links in die Finanzen", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await open(page, "/dashboard?tab=finanzen");
    await expect(page.getByRole("tab", { name: "Finanzen", selected: true })).toBeVisible();
    const balance = page.getByRole("link", { name: /^Kontostand\s*[\d.]+,\d\d\s*€/ });
    await expect(balance).toBeVisible({ timeout: 20_000 });
    await expect(balance).toHaveAttribute("href", "/finanzen");
    await expect(page.getByRole("link", { name: /^Offene Beiträge/ })).toHaveAttribute(
      "href",
      "/finanzen/beitraege/offen",
    );
    await expect(
      page.getByRole("link", { name: /^(Überschuss|Fehlbetrag) \d{4}/ }),
    ).toHaveAttribute("href", "/finanzen/berichte");
    await expect(page.getByRole("link", { name: /^Spenden \d{4}/ })).toHaveAttribute(
      "href",
      "/finanzen/spenden",
    );
    await expect(page.getByRole("region", { name: "Das steht an" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Töpfe" })).toContainText("Noch keine Töpfe");
    expect(await violations(page), "Dashboard Finanzen").toEqual([]);

    // Derselbe Kontostand wie in der Übersicht der Finanzen.
    const figure = (await balance.textContent())!.match(/[\d.]+,\d\d\s*€/)![0];
    await balance.click();
    await expect(page).toHaveURL(/\/finanzen$/);
    await expect(
      page.getByText(figure.replace(/\s/g, " ")).or(page.getByText(figure)).first(),
    ).toBeVisible();
  });

  test("Mitglied: kein Reiter „Finanzen“, die Adresse führt zur Übersicht", async ({ page }) => {
    await login(page, USERS.mitglied);
    await open(page, "/dashboard?tab=finanzen");
    await expect(page.getByRole("tab", { name: "Finanzen" })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Übersicht", selected: true })).toBeVisible();
  });
});
