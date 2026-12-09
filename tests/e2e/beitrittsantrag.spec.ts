import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { fromToday } from "./dates";
import { USERS, login, open, setUpJoinLink } from "./helpers";

/**
 * Vollständiger Beitrittsantrag (ADR-0030): Der Verein hinterlegt einen Hinweis, ein Kind (unter 18) stellt mit einer
 * erziehungsberechtigten Person den Antrag samt Anschrift, Geschlecht und eigenem Feld. Der Admin sieht alles in der
 * Prüfansicht, nimmt an – und findet Anschrift und Erziehungsberechtigte beim Mitglied.
 */
test("Minderjährige mit erziehungsberechtigter Person: Antrag, Prüfansicht, Übernahme ins Mitglied", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const stamp = Date.now() % 1_000_000;
  const last = `Kind${stamp}`;
  const notice = "Bitte beachtet unsere Beitragsordnung im Vereinsheim.";

  await login(page, USERS.admin);
  // Vereinseinstellung: Hinweis im Formular (Anschrift bleibt Pflicht, Lastschrift aus – der Standard).
  await open(page, "/einstellungen");
  const settings = page.locator("form", {
    has: page.getByRole("heading", { name: "Beitrittsantrag" }),
  });
  await expect(settings.getByRole("checkbox", { name: "Anschrift ist Pflicht" })).toBeChecked();
  await expect(
    settings.getByRole("checkbox", { name: "Lastschrift schon im Antrag anbieten" }),
  ).not.toBeChecked();
  await settings.getByLabel("Hinweis im Formular").fill(notice);
  await settings.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Einstellung gespeichert.")).toBeVisible();

  const link = await setUpJoinLink(page);
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(link);
  await guest.waitForLoadState("networkidle");
  await expect(guest.getByText(notice)).toBeVisible();

  await guest.getByLabel("Vorname").fill("Lina");
  await guest.getByLabel("Nachname").fill(last);
  await guest.getByLabel(/^E-Mail-Adresse/).fill(`lina.${stamp}@example.org`);
  await guest.getByLabel("Geburtsdatum").fill(fromToday(-10 * 365));
  await guest.getByLabel("Geschlecht").selectOption({ label: "weiblich" });
  await guest.getByLabel("Straße und Hausnummer").fill("Lindenweg 3");
  await guest.getByLabel(/^PLZ/).fill("12345");
  await guest.getByLabel(/^Ort/).fill("Musterstadt");
  await guest.getByLabel("Trikotgröße").selectOption("M");
  await guest.getByLabel(/Ich bin einverstanden, dass der Verein/).check();

  // Unter 18: Erziehungsberechtigte erscheinen und sind Pflicht.
  const guardians = guest.getByRole("group", { name: "Erziehungsberechtigte" });
  await expect(guardians).toBeVisible();
  await guest.getByRole("button", { name: "Antrag senden" }).click();
  await expect(guardians.getByText("Bitte gib den Namen ein.")).toBeVisible();
  await expect(
    guardians.getByText(/Bitte bestätige als erziehungsberechtigte Person/),
  ).toBeVisible();

  await guardians.getByLabel("Name der erziehungsberechtigten Person").fill("Petra Kind");
  await guardians.getByLabel("Ihre E-Mail-Adresse").fill(`petra.${stamp}@example.org`);
  await guardians.getByLabel("Ihre Telefonnummer").fill("0170 1234567");
  await guardians.getByRole("checkbox", { name: /Ich bin erziehungsberechtigt/ }).check();
  expect(await violations(guest)).toEqual([]);
  await guest.getByRole("button", { name: "Antrag senden" }).click();
  await expect(guest.getByText("Danke, dein Antrag ist beim Verein angekommen.")).toBeVisible();
  await guestContext.close();

  // Prüfansicht
  await open(page, "/mitglieder/antraege");
  const card = page
    .getByRole("heading", { level: 3, name: `Lina ${last}` })
    .locator("xpath=ancestor::div[@data-slot='card'][1]");
  await expect(card.getByText("Lindenweg 3, 12345 Musterstadt")).toBeVisible();
  await expect(card.getByText("weiblich", { exact: true })).toBeVisible();
  await expect(card.getByText("Trikotgröße")).toBeVisible();
  await expect(card.getByText("Erziehungsberechtigte (minderjährig)")).toBeVisible();
  await expect(card.getByText("Petra Kind")).toBeVisible();
  expect(await violations(page)).toEqual([]);

  await card.getByRole("button", { name: "Annehmen" }).click();
  const confirm = page.getByRole("alertdialog", { name: `Lina ${last} annehmen?` });
  await confirm.getByRole("button", { name: "Annehmen" }).click();
  await expect(page.getByText(`Lina ${last} ist jetzt Mitglied`)).toBeVisible();

  await page.getByRole("link", { name: `Zum Mitglied Lina ${last}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: `Lina ${last}` })).toBeVisible();
  await expect(page.getByText("Lindenweg 3")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Erziehungsberechtigte" })).toBeVisible();
  await expect(page.getByText("Petra Kind")).toBeVisible();
  await expect(page.getByRole("link", { name: `petra.${stamp}@example.org` })).toBeVisible();

  // Hinweis wieder leeren – andere Specs teilen sich den Verein.
  await open(page, "/einstellungen");
  await settings.getByLabel("Hinweis im Formular").fill("");
  await settings.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Einstellung gespeichert.")).toBeVisible();
});
