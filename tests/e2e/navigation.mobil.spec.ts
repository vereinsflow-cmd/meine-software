import { expect, test, type Page } from "@playwright/test";
import { USERS, loginSettled, open, openNavGroup } from "./helpers";

/**
 * Ausklappendes Menü auf dem Smartphone: Die Einträge blenden gestaffelt ein, solange „Bewegung reduzieren“ nicht
 * eingestellt ist, und sind gut mit dem Finger zu treffen. Läuft nur im Projekt "mobil" (Dateiendung `.mobil.spec.ts`).
 */
async function openMenu(page: Page) {
  await loginSettled(page, USERS.helfer); // erst bedienbar, dann tippen – ein Tipp davor geht verloren
  await page.getByRole("button", { name: "Menü öffnen" }).click();
  return page.getByRole("dialog");
}
const style = (link: ReturnType<Page["locator"]>, property: string) =>
  link.evaluate((element, prop) => getComputedStyle(element).getPropertyValue(prop), property);

test.describe("Smartphone-Menü – Größe und Gruppenköpfe", () => {
  test("375 × 812: Einträge und Gruppenköpfe mindestens 44 px hoch, Gruppenköpfe in normaler Schrift mit Pfeil", async ({
    page,
  }) => {
    // Niedriger als 820 px – die enge Einstellung für niedrige Bildschirme gilt nur in der festen Seitenleiste (ab 1024 px).
    await page.setViewportSize({ width: 375, height: 812 });
    const menu = await openMenu(page);
    const nav = menu.getByRole("navigation", { name: "Hauptnavigation" });
    await openNavGroup(nav, "Verein");
    await expect(nav.getByRole("link", { name: "Kalender", exact: true })).toBeVisible();

    const heights = await nav.locator("a, button").evaluateAll((elements) =>
      elements.map((element) => ({
        name: element.textContent?.trim() ?? "",
        height: element.getBoundingClientRect().height,
      })),
    );
    expect(heights.length).toBeGreaterThan(5);
    for (const { name, height } of heights) expect(height, name).toBeGreaterThanOrEqual(44);

    // Gruppenkopf: normale Schrift (keine Großbuchstaben), mindestens 15 px, mit gut sichtbarem Pfeil
    const head = nav.getByRole("button", { name: "Verein", exact: true });
    expect(await style(head, "text-transform")).toBe("none");
    expect(parseFloat(await style(head, "font-size"))).toBeGreaterThanOrEqual(15);
    expect((await head.locator("svg").boundingBox())!.width).toBeGreaterThanOrEqual(18);

    // Akkordeon bleibt: Öffnet man „Organisation“, schließt sich „Verein“.
    await openNavGroup(nav, "Organisation");
    await expect(head).toHaveAttribute("aria-expanded", "false");
  });
});

test.describe("Smartphone-Menü – Animationen", () => {
  test("Einträge blenden gestaffelt ein (spätere Einträge starten später)", async ({ page }) => {
    const menu = await openMenu(page);
    const first = menu.getByRole("link", { name: "Dashboard", exact: true });
    const later = menu.getByRole("link", { name: "Hilfe & Support" });
    await expect(first).toBeVisible();
    expect(await style(first, "animation-name")).not.toBe("none");
    const delay = async (link: typeof first) => parseFloat(await style(link, "animation-delay"));
    expect(await delay(later)).toBeGreaterThan(await delay(first));
  });

  test("Symbol reagiert beim Antippen/Überfahren, das Menü schließt nach der Auswahl", async ({
    page,
  }) => {
    const menu = await openMenu(page);
    await openNavGroup(menu, "Verein");
    await menu.getByRole("link", { name: "Kalender", exact: true }).click();
    await expect(page).toHaveURL(/\/kalender/);
    await expect(menu).toBeHidden();
    // Erneut öffnen: Die Animation läuft jedes Mal neu, die Gruppe „Verein“ ist jetzt automatisch offen (aktive Seite)
    await page.getByRole("button", { name: "Menü öffnen" }).click();
    await expect(
      page.getByRole("dialog").getByRole("link", { name: "Kalender", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });

  test("„Bewegung reduzieren“: keine Einblend-Animation", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const menu = await openMenu(page);
    const link = menu.getByRole("link", { name: "Dashboard", exact: true });
    await expect(link).toBeVisible();
    expect(await style(link, "animation-name")).toBe("none");
  });
});

test.describe("Leiste unten (seit 09.12.2026)", () => {
  const bar = (page: Page) => page.getByRole("navigation", { name: "Schnellzugriff" });

  test("Start, Kalender, Helfer, Nachrichten und „Mehr“ – ein Tipp bis zum Kalender, die aktuelle Seite ist markiert", async ({
    page,
  }) => {
    await loginSettled(page, USERS.helfer);
    await expect(bar(page)).toBeVisible();
    await expect(bar(page).getByRole("link")).toHaveText([
      "Start",
      "Kalender",
      "Helfer",
      "Nachrichten",
    ]);
    const more = bar(page).getByRole("button", { name: "Mehr – Menü öffnen" });
    await expect(more).toHaveText("Mehr");
    await expect(bar(page).getByRole("link", { name: "Start" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // Gut zu treffen: jedes Feld mindestens 44 px hoch, die Leiste liegt ganz unten
    for (const target of [...(await bar(page).getByRole("link").all()), more]) {
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    const box = (await bar(page).boundingBox())!;
    expect(Math.round(box.y + box.height)).toBe(page.viewportSize()!.height);

    await bar(page).getByRole("link", { name: "Kalender" }).click();
    await expect(page).toHaveURL(/\/kalender/);
    await expect(bar(page).getByRole("link", { name: "Kalender" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(bar(page).getByRole("link", { name: "Start" })).not.toHaveAttribute(
      "aria-current",
    );

    // „Mehr“ öffnet das Menü mit allen Bereichen
    await more.click();
    const menu = page.getByRole("dialog");
    await expect(menu.getByRole("navigation", { name: "Hauptnavigation" })).toBeVisible();
    await expect(menu.getByRole("link", { name: "Hilfe & Support" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
  });

  test("nichts verschwindet hinter der Leiste: Seitenende darüber, die Nachrichten-Seite passt genau dazwischen; am Rechner gibt es sie nicht", async ({
    page,
  }) => {
    await loginSettled(page, USERS.admin);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const barTop = (await bar(page).boundingBox())!.y;
    const mainBottom = await page
      .locator("main")
      .evaluate((element) => element.getBoundingClientRect().bottom);
    expect(mainBottom).toBeLessThanOrEqual(barTop + 0.5);

    await open(page, "/nachrichten");
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
    ).toBeLessThanOrEqual(1); // die Chat-Seite passt genau zwischen Kopfzeile und Leiste

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(bar(page)).toBeHidden();
  });
});
