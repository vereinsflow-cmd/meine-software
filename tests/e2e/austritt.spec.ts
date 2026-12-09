import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, login, open, outboxMailsTo } from "./helpers";

/**
 * Austritt selbst erklären (ADR-0026) im Browser: Maria erklärt unter „Mein Profil“ den Austritt, sieht die Eingangs-
 * bestätigung und nimmt die Erklärung wieder zurück (die übrigen Tests sehen den Ausgangszustand). Der Vorstand sieht die
 * offene Erklärung aus den Demo-Daten in der Mitgliederliste und am Mitglied mit „Austritt bestätigen“. Die Rechnung des
 * Datums und das Bestätigen prüfen tests/unit/resignation.test.ts und tests/integration/resignation.test.ts.
 */

test.describe("Austritt selbst erklären", () => {
  test("Mitglied erklärt und nimmt zurück", async ({ page }) => {
    const before = outboxMailsTo(USERS.mitglied).length;
    await login(page, USERS.mitglied);
    await open(page, "/profil");
    await page.getByRole("link", { name: "Austritt erklären" }).click();
    await expect(page).toHaveURL(/\/profil\/austritt$/);
    await expect(page.getByRole("heading", { level: 1, name: "Austritt erklären" })).toBeVisible();
    await expect(
      page.getByText(/zum Ende des Kalenderjahres mit einer Frist von 3 Monaten/),
    ).toBeVisible();
    await expect(
      page.getByText("Der Austritt richtet sich nach § 4 unserer Satzung."),
    ).toBeVisible();
    expect(await violations(page), "Austritt erklären").toEqual([]);

    // Ohne Bestätigung geht nichts.
    await page.getByRole("button", { name: "Austritt erklären" }).click();
    await expect(page.getByText("Bitte bestätige, dass du austreten möchtest.")).toBeVisible();

    await page.getByLabel("Grund (freiwillig)").fill("E2E-Test");
    await page.getByRole("checkbox", { name: /Ich trete aus dem Verein aus/ }).check();
    await page.getByRole("button", { name: "Austritt erklären" }).click();
    await expect(page.getByText("eingegangen, noch nicht bestätigt")).toBeVisible();
    await expect(page.getByText("E2E-Test")).toBeVisible();
    await expect
      .poll(() => outboxMailsTo(USERS.mitglied).length, { timeout: 15_000 })
      .toBeGreaterThan(before);
    expect(outboxMailsTo(USERS.mitglied).at(-1)?.subject).toMatch(/^Eingangsbestätigung: Austritt/);

    await page.getByRole("button", { name: "Erklärung zurücknehmen" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Zurücknehmen" }).click();
    await expect(page.getByRole("button", { name: "Austritt erklären" })).toBeVisible();
  });

  test("Vorstand sieht offene Erklärungen in der Liste und am Mitglied", async ({ page }) => {
    await login(page, USERS.vorstand);
    await open(page, "/mitglieder");
    const notice = page.getByRole("alert", { name: "Offene Austrittserklärungen" });
    await expect(notice).toBeVisible();
    await notice.getByRole("link").first().click();
    await expect(page.getByRole("alert", { name: "Austrittserklärung" })).toContainText(
      "noch nicht bestätigt",
    );
    await expect(page.getByRole("button", { name: "Austritt bestätigen" })).toBeVisible();
    expect(await violations(page), "Mitglied mit Austrittserklärung").toEqual([]);
  });

  test("Einstellung in den Vereinseinstellungen", async ({ page }) => {
    await login(page, USERS.admin);
    await open(page, "/einstellungen");
    await expect(
      page.getByRole("heading", { name: "Mitgliedschaft: Austritt in der App" }),
    ).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: "Mitglieder können den Austritt in der App erklären" }),
    ).toBeChecked();
  });
});
