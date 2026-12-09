import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, login, open } from "./helpers";

/**
 * Ämter mit Amtszeit und wiederkehrende Vereinspflichten (ADR-0027) im Browser. Die Demo-Daten tragen „Vorsitz“ (endet in
 * 60 Tagen) und „Kassenwart“ ein sowie die wiederkehrende Aufgabe „Versicherungen prüfen“. Erinnerungen und das Anlegen der
 * nächsten Aufgabe prüft tests/integration/club-duties.test.ts.
 */
test.describe("Ämter und Vereinspflichten", () => {
  test("Hinweis im Dashboard, Amt eintragen und entfernen", async ({ page }) => {
    await login(page, USERS.vorstand);
    await expect(
      page.getByText(/Amtszeit endet – Wahl auf die nächste Mitgliederversammlung/),
    ).toBeVisible();
    await page.getByRole("link", { name: "Zu den Ämtern" }).click();
    await expect(page).toHaveURL(/\/mitglieder\/aemter$/);
    await expect(page.getByRole("heading", { level: 1, name: "Ämter" })).toBeVisible();
    await expect(page.getByText("Vorsitz", { exact: false }).first()).toBeVisible();
    await expect(page.getByText(/Endet in \d+ Tagen/)).toBeVisible();
    expect(await violations(page), "Ämter").toEqual([]);

    await page.getByRole("button", { name: "Amt eintragen" }).click();
    const dialog = page.getByRole("dialog", { name: "Amt eintragen" });
    await dialog.getByRole("button", { name: "Jugendwart" }).click();
    await expect(dialog.getByRole("textbox", { name: "Amt", exact: true })).toHaveValue(
      "Jugendwart",
    );
    await dialog.getByLabel("Person").selectOption({ label: "Helfer, Hans" });
    await dialog.getByLabel("Gewählt am").fill("2026-03-01");
    await dialog.getByLabel("Amtszeit bis").fill("2025-03-01");
    await dialog.getByRole("button", { name: "Amt eintragen" }).click();
    await expect(dialog.getByText("Die Amtszeit kann nicht vor der Wahl enden.")).toBeVisible();
    await dialog.getByLabel("Amtszeit bis").fill("2029-03-01");
    await dialog.getByRole("button", { name: "Amt eintragen" }).click();
    await expect(page.getByText("Amt eingetragen.")).toBeVisible();
    await expect(page.getByText("Amtszeit bis 01.03.2029")).toBeVisible();

    await page.getByRole("button", { name: "Jugendwart entfernen" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Entfernen" }).click();
    await expect(page.getByText("Amt entfernt.")).toBeVisible();
    await expect(page.getByText("Amtszeit bis 01.03.2029")).toHaveCount(0);
  });

  test("Aufgabe mit Wiederholung und Vorlagen", async ({ page }) => {
    await login(page, USERS.admin);
    await open(page, "/aufgaben");
    await expect(
      page.getByRole("listitem", { name: "Aufgabe Versicherungen prüfen" }),
    ).toContainText("Jedes Jahr");
    await page.getByRole("button", { name: "Neue Aufgabe" }).click();
    const dialog = page.getByRole("dialog", { name: "Neue Aufgabe" });
    await dialog.getByLabel("Vorlage (optional)").selectOption("Mitgliederversammlung einladen");
    await expect(dialog.getByLabel("Titel")).toHaveValue("Mitgliederversammlung einladen");
    await expect(dialog.getByLabel("Wiederholen")).toHaveValue("YEARLY");
    // Ohne Frist keine Wiederholung.
    await dialog.getByRole("button", { name: "Aufgabe anlegen" }).click();
    await expect(
      dialog.getByText("Eine wiederkehrende Aufgabe braucht ein Fälligkeitsdatum."),
    ).toBeVisible();
    expect(await violations(page, { only: "[role=dialog]" }), "Neue Aufgabe").toEqual([]);
  });
});
