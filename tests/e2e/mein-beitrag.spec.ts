import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, createFeeRun, ensureLedger, login, open, revertFeeRun } from "./helpers";

/**
 * „Mein Beitrag“ im Browser (Etappe 21): Der Kassenwart erstellt einen Beitragslauf; das Mitglied Maria sieht unter
 * „Persönlich“ → „Mein Beitrag“ ihren Beitrag, was offen ist und wie sie überweist – nur ihre eigenen Daten. Zum Schluss nimmt
 * der Kassenwart den Lauf zurück (die folgenden Tests sehen den Ausgangszustand). Was genau gerechnet wird und dass nie ein
 * anderes Mitglied erscheint, prüft tests/integration/my-fees.test.ts.
 */

test.describe("Mein Beitrag – Mitglied", () => {
  test("eigener Beitrag, offen, So zahlst du mit GiroCode – ohne Finanzrecht", async ({ page }) => {
    test.setTimeout(180_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    const runUrl = await createFeeRun(page);
    await page.context().clearCookies();

    await login(page, USERS.mitglied);
    await page.getByRole("button", { name: /Benutzermenü/ }).click();
    await page.getByRole("menuitem", { name: "Mein Beitrag" }).click();
    await expect(page).toHaveURL(/\/mein-beitrag$/);
    await expect(page.getByRole("heading", { level: 1, name: "Mein Beitrag" })).toBeVisible();
    await expect(page.getByText(/^Maria Mitglied · Zahlweg: /)).toBeVisible();
    const table = page.getByRole("table", { name: "Deine Beiträge, neueste zuerst" });
    await expect(
      table
        .getByRole("row")
        .filter({ hasText: /^Mitgliedsbeitrag/ })
        .first(),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Dein Beitrag / })).toBeVisible();
    await expect(page.getByRole("heading", { name: "So zahlst du" })).toBeVisible();
    await expect(page.getByText("Verwendungszweck", { exact: true })).toBeVisible();
    // Der Seed hinterlegt die Vereins-IBAN (Beispiel-IBAN): Sie steht gruppiert da, daneben der GiroCode zum Scannen mit
    // dem offenen Betrag im Namen. Ohne IBAN („bekommst du beim Vorstand“, kein Code) prüft tests/integration/my-fees.test.ts.
    const howToPay = page.locator("dl").filter({ hasText: "Verwendungszweck" });
    await expect(howToPay.getByText("DE89 3704 0044 0532 0130 00", { exact: true })).toBeVisible();
    await expect(page.getByText("bekommst du beim Vorstand", { exact: true })).toHaveCount(0);
    const giro = page.getByRole("img", { name: /^QR-Code zum Überweisen von \d+,\d\d\s€$/ });
    await expect(giro).toBeVisible();
    await expect(page.getByText("Mit der Banking-App scannen")).toBeVisible();
    // Keine Verwaltungsfunktionen der Finanzen.
    await expect(page.getByRole("link", { name: /^Finanzen$/ })).toHaveCount(0);
    expect(await violations(page), "Mein Beitrag").toEqual([]);

    await page.context().clearCookies();
    await login(page, USERS.vorstand);
    await revertFeeRun(page, runUrl, "E2E-Test Mein Beitrag");
  });

  test("Helfer ohne Beiträge: ruhige Seite statt Fehler", async ({ page }) => {
    await login(page, USERS.helfer);
    await open(page, "/mein-beitrag");
    await expect(page.getByRole("heading", { level: 1, name: "Mein Beitrag" })).toBeVisible();
    expect(await violations(page), "Mein Beitrag (Helfer)").toEqual([]);
  });
});
