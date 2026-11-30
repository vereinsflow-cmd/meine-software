import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { berlinToday } from "./dates";
import { USERS, ensureLedger, login, open } from "./helpers";

/**
 * Aufbewahrung im Browser (Etappe 22): Der Abschnitt „Aufbewahrung“ auf der Seite „Abschluss“ zeigt je Jahr des
 * Kassenbuchs, bis wann es bleibt; der Kassenwart hält das Bereinigen mit Grund an und setzt es wieder fort (die folgenden
 * Tests sehen den Ausgangszustand). Was nach Ablauf der Frist bereinigt wird, prüfen die Integrationstests
 * (tests/integration/finance-retention.test.ts) – im Browser liegt die Frist Jahre in der Zukunft.
 */

test.describe("Aufbewahrung – Kassenwart", () => {
  test("Frist je Jahr, Bereinigen anhalten mit Grund und fortsetzen", async ({ page }) => {
    test.setTimeout(120_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await open(page, "/finanzen/abschluss");
    const section = page.getByRole("region", { name: "Aufbewahrung" });
    await expect(section).toContainText("10 Jahre ab Ende des Jahres");
    const year = Number(berlinToday().slice(0, 4));
    const row = section.getByRole("row").filter({ hasText: new RegExp(`^${year}`) });
    await expect(row).toContainText(`31.12.${year + 10}`);
    await expect(row).toContainText("Frist läuft");
    expect(await violations(page), "Aufbewahrung").toEqual([]);

    await section.getByRole("button", { name: "Bereinigen anhalten" }).click();
    const dialog = page.getByRole("dialog", { name: "Bereinigen anhalten" });
    await dialog.getByRole("button", { name: "Anhalten" }).click();
    await expect(dialog.getByText(/mindestens 3 Zeichen/)).toBeVisible();
    await dialog.getByLabel("Grund").fill("Betriebsprüfung ab März");
    expect(await violations(page), "Fenster Anhalten").toEqual([]);
    await dialog.getByRole("button", { name: "Anhalten" }).click();
    await expect(page.getByText("Bereinigen angehalten.")).toBeVisible({ timeout: 20_000 });
    await expect(dialog).toBeHidden();
    await expect(section).toContainText("Bereinigen angehalten seit");
    await expect(section).toContainText("Betriebsprüfung ab März");
    expect(await violations(page), "Aufbewahrung angehalten").toEqual([]);

    await section.getByRole("button", { name: "Bereinigen fortsetzen" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Bereinigen fortsetzen?" });
    await expect(confirm).toContainText("danach von selbst");
    await confirm.getByRole("button", { name: "Fortsetzen" }).click();
    await expect(page.getByText("Bereinigen fortgesetzt.")).toBeVisible({ timeout: 20_000 });
    await expect(section.getByRole("button", { name: "Bereinigen anhalten" })).toBeVisible();
    await expect(section).not.toContainText("Betriebsprüfung ab März");
  });
});
