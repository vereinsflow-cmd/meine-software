import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, ensureLedger, login, open } from "./helpers";

/**
 * Töpfe im Browser (Etappe 19): Von den Abteilungen der Übersicht über „Töpfe planen“ zur Seite „Töpfe“, einen Topf für
 * Fußball festlegen, ihn auf dem Foto-Topf der Übersicht sehen („Ausgegeben von …“, „… übrig“) und wieder entfernen (die folgenden
 * Tests sehen den Ausgangszustand). Verbrauch, Warnungen und Veranstaltungen prüfen Unit- und Integrationstests
 * (tests/unit/budget-status.test.ts, tests/integration/finance-budgets.test.ts). Mitglieder sehen die Seite nicht.
 */

test.describe("Töpfe – Kassenwart", () => {
  test("Topf festlegen, in der Übersicht sehen, entfernen", async ({ page }) => {
    test.setTimeout(120_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await open(page, "/finanzen");
    await page.getByRole("link", { name: "Töpfe planen" }).click();
    await expect(page).toHaveURL(/\/finanzen\/toepfe$/);
    const row = page.getByRole("row").filter({ hasText: "Fußball" });
    await expect(row).toContainText("kein Topf");
    expect(await violations(page), "Töpfe").toEqual([]);

    await row.getByRole("button", { name: "Topf festlegen: Fußball" }).click();
    const dialog = page.getByRole("dialog", { name: "Topf Fußball" });
    await dialog.getByRole("button", { name: "Speichern" }).click();
    await expect(dialog.getByText("Bitte einen Betrag bis 1.000.000 €.")).toBeVisible();
    await dialog.getByLabel("Topf in €").fill("1.500,00");
    await dialog.getByLabel("Notiz").fill("Beschluss Vorstand");
    expect(await violations(page), "Fenster Topf").toEqual([]);
    await dialog.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Topf Fußball gespeichert.")).toBeVisible({ timeout: 20_000 });
    await expect(dialog).toBeHidden();
    await expect(row).toContainText("1.500,00 €");
    await expect(row).toContainText("im Plan");
    await expect(row).toContainText("Beschluss Vorstand");

    // Übersicht: der Foto-Topf der Abteilung zeigt Plan und Rest.
    await open(page, "/finanzen");
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: "Fußball" })
        .filter({ hasText: /Ausgegeben von 1\.500,00\s€/i })
        .filter({ hasText: /übrig\s?1\.500,00\s€/ }),
    ).toBeVisible();

    // Aufräumen: Topf entfernen.
    await open(page, "/finanzen/toepfe");
    await row.getByRole("button", { name: "Topf Fußball ändern" }).click();
    await page
      .getByRole("dialog", { name: "Topf Fußball" })
      .getByRole("button", { name: "Topf entfernen" })
      .click();
    await expect(page.getByText("Topf Fußball entfernt.")).toBeVisible({ timeout: 20_000 });
    await expect(row).toContainText("kein Topf");
  });
});

test.describe("Töpfe – ohne Finanzrecht", () => {
  test("Mitglied sieht die Seite nicht", async ({ page }) => {
    await login(page, USERS.mitglied);
    await open(page, "/finanzen/toepfe");
    await expect(page.getByText("Kein Zugriff")).toBeVisible();
  });
});
