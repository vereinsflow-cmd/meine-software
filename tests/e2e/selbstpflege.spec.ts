import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, ensureLedger, login, open } from "./helpers";

/**
 * Mitglieder ändern eigene Daten, der Verein gibt frei (ADR-0029). Maria beantragt eine neue Anschrift und nimmt den Antrag
 * zurück (die übrigen Tests sehen den Ausgangszustand). Der Vorstand sieht den offenen Antrag aus den Demo-Daten mit alt → neu.
 * Kontowechsel: Maria beantragt ein neues Konto, der Vorstand (Finanzrecht) übernimmt – danach gilt ein neues Mandat; zum
 * Schluss wird es widerrufen, damit spätere Lastschrift-Tests keinen zusätzlichen Einzug sehen.
 * Rechte, Vier Augen und Mandantentrennung prüft tests/integration/member-change-requests.test.ts.
 */
test.describe("Selbstpflege mit Freigabe", () => {
  test("Mitglied beantragt eine Änderung und nimmt sie zurück", async ({ page }) => {
    await login(page, USERS.mitglied);
    await open(page, "/profil");
    await page.getByRole("link", { name: "Änderung beantragen" }).click();
    await expect(page).toHaveURL(/\/profil\/daten$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Meine Mitgliedsdaten" }),
    ).toBeVisible();
    expect(await violations(page), "Meine Mitgliedsdaten").toEqual([]);

    await page.getByLabel("Straße und Hausnummer").fill("E2E-Weg 5");
    await page.getByLabel("Trikotgröße").selectOption("XL");
    await page.getByRole("button", { name: "Änderung beantragen" }).click();
    await expect(page.getByText("Dein Antrag ist beim Verein eingegangen.")).toBeVisible();
    await expect(page.getByText("wartet auf den Verein").first()).toBeVisible();
    await expect(page.getByText("E2E-Weg 5")).toBeVisible();

    await page.getByRole("button", { name: "Antrag zurücknehmen" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Zurücknehmen" }).click();
    await expect(page.getByRole("button", { name: "Änderung beantragen" })).toBeVisible();
    await expect(page.getByText("zurückgenommen", { exact: true })).toBeVisible();
  });

  test("Vorstand sieht offene Anträge mit alt → neu", async ({ page }) => {
    await login(page, USERS.vorstand);
    // Hinweis auf dem Dashboard führt zur Liste.
    await open(page, "/dashboard");
    await page.getByRole("link", { name: "Zu den Änderungsanträgen" }).click();
    await expect(page).toHaveURL(/\/mitglieder\/aenderungen$/);
    await open(page, "/mitglieder");
    await page
      .getByRole("link", { name: /^Änderungen/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/mitglieder\/aenderungen$/);
    await expect(page.getByText("Lindenallee 7")).toBeVisible();
    expect(await violations(page), "Änderungsanträge").toEqual([]);

    // Ablehnen braucht eine Begründung – hier nur prüfen, nicht ablehnen.
    await page.getByRole("button", { name: "Ablehnen" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Ablehnen" }).click();
    await expect(dialog.getByText(/Bitte nenne kurz den Grund/)).toBeVisible();
    await dialog.getByRole("button", { name: "Abbrechen" }).click();
    await expect(page.getByRole("button", { name: "Übernehmen" }).first()).toBeVisible();
  });

  test("Kontowechsel: Mitglied beantragt, Finanzrecht übernimmt", async ({ page }) => {
    test.setTimeout(120_000);
    // Lastschrift einrichten (dieselben Werte wie zahlungen-lastschrift.spec.ts – ohne Gläubiger-ID kein Kontowechsel).
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await open(page, "/finanzen/einstellungen#lastschrift");
    const settings = page.locator("#lastschrift");
    await settings.getByLabel("Gläubiger-ID").fill("DE98ZZZ09999999999");
    await settings.getByLabel("IBAN dieses Kontos").fill("DE89 3704 0044 0532 0130 00");
    await settings.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Lastschrift-Einstellungen gespeichert.")).toBeVisible({
      timeout: 20_000,
    });

    await page.context().clearCookies();
    await login(page, USERS.mitglied);
    await open(page, "/profil/daten");
    await expect(
      page.getByRole("heading", { name: "Kontowechsel für die Lastschrift" }),
    ).toBeVisible();
    await expect(page.getByText("DE98ZZZ09999999999").first()).toBeVisible();
    await page.getByLabel("Kontoinhaber").fill("Maria Mitglied");
    await page.getByLabel("Neue IBAN").fill("DE02 5001 0517 0137 0750 30");
    await page.getByLabel("Ich erteile dieses Lastschriftmandat für mein neues Konto.").check();
    await page.getByRole("button", { name: "Kontowechsel beantragen" }).click();
    await expect(
      page.getByText("Dein Kontowechsel ist eingegangen und wartet auf den Verein."),
    ).toBeVisible({
      timeout: 20_000,
    });
    expect(await violations(page), "Kontowechsel beantragt").toEqual([]);

    await page.context().clearCookies();
    await login(page, USERS.vorstand);
    await open(page, "/mitglieder/aenderungen");
    const card = page
      .locator("[id^=antrag-]")
      .filter({ has: page.getByText("Kontowechsel", { exact: true }) })
      .filter({ hasText: "Maria Mitglied" });
    await expect(card.getByText("DE02 •••• 5030 – Maria Mitglied")).toBeVisible();
    const memberUrl = await card.getByRole("link", { name: "Maria Mitglied" }).getAttribute("href");
    await card.getByRole("button", { name: "Übernehmen" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Übernehmen" }).click();
    await expect(card).toHaveCount(0, { timeout: 20_000 });

    // Neues Mandat am Mitglied; zum Aufräumen widerrufen.
    await open(page, memberUrl!);
    await expect(page.getByText(/^Mandat M-\d{4}-\d{4} · DE02 •••• 5030/)).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("button", { name: "Mandat widerrufen" }).click();
    const revoke = page.getByRole("dialog", { name: /widerrufen\?$/ });
    await revoke.getByLabel("Grund").fill("E2E-Test Kontowechsel");
    await revoke.getByRole("button", { name: "Widerrufen" }).click();
    await expect(page.getByText("Kein Mandat.")).toBeVisible({ timeout: 20_000 });
  });

  test("Einstellung in den Vereinseinstellungen", async ({ page }) => {
    await login(page, USERS.admin);
    await open(page, "/einstellungen");
    await expect(
      page.getByRole("checkbox", { name: "Telefon und E-Mail ohne Freigabe sofort übernehmen" }),
    ).not.toBeChecked();
  });
});
