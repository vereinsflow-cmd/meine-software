import { expect, test, type Page } from "@playwright/test";
import { violations } from "./axe";
import { seedDay } from "./dates";
import {
  USERS,
  ensureFinanceReader,
  ensureLedger,
  login,
  loginSettled,
  open,
  openNavGroup,
} from "./helpers";

/**
 * Finanzen im Browser: Der Vorstand (Kassenwart) öffnet den Bereich, richtet das Kassenbuch ein, bucht, storniert und
 * korrigiert. Mitglieder und Helfer haben keinen Zugang. Die E2E-Datenbank wird je Lauf neu aufgebaut – das Kassenbuch
 * ist dort anfangs nicht eingerichtet; der erste Test richtet es ein, die folgenden nutzen es (Tests laufen nacheinander).
 */

async function book(
  page: Page,
  entry: {
    kind: "Einnahme" | "Ausgabe";
    amount: string;
    description: string;
    category: string;
    account?: string;
  },
): Promise<void> {
  await page.getByRole("button", { name: "Neue Buchung" }).click();
  const dialog = page.getByRole("dialog", { name: "Neue Buchung" });
  await dialog.getByText(entry.kind, { exact: true }).click();
  await dialog.getByLabel("Betrag in €").fill(entry.amount);
  if (entry.account) await dialog.getByLabel("Konto").selectOption({ label: entry.account });
  await dialog.getByLabel("Beschreibung").fill(entry.description);
  await dialog.getByLabel("Kategorie").selectOption({ label: entry.category });
  await dialog
    .getByRole("button", { name: entry.kind === "Einnahme" ? "Einnahme buchen" : "Ausgabe buchen" })
    .click();
  await expect(dialog).toHaveCount(0);
}

const row = (page: Page, text: string) => page.getByRole("row").filter({ hasText: text });

test.describe("Finanzen – Kassenwart", () => {
  test("Vorstand findet die Finanzen unter „Organisation“; die Übersicht zeigt die offenen Rechnungen", async ({
    page,
  }) => {
    // Fertig geladen abwarten: Das Menü der Gruppe in der Symbolleiste öffnet erst, wenn die Seite hydratisiert ist.
    await loginSettled(page, USERS.vorstand);
    const nav = page.getByRole("navigation", { name: "Hauptnavigation" }).first();
    const organisation = nav.getByRole("button", { name: "Organisation", exact: true });
    await openNavGroup(nav, "Organisation");
    await nav.getByRole("link", { name: "Finanzen" }).click();
    await expect(page).toHaveURL(/\/finanzen$/);
    // Beim Seitenwechsel schließt das Menü; die Gruppe zeigt danach, dass sie die aktuelle Seite enthält.
    await expect(nav.getByRole("link", { name: "Finanzen" })).toHaveCount(0);
    await expect(organisation).toHaveAttribute("aria-expanded", "false");
    await expect(organisation).toHaveAccessibleDescription(/enthält die aktuelle Seite/);
    await expect(page.getByRole("heading", { level: 1, name: "Finanzen" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Bereiche der Finanzen" })).toBeVisible();
    // Seed: zwei offene Rechnungen (349,50 € und 1.200,00 €, eine davon überfällig) – als Chip im Kopf, der zu ihnen führt.
    // Ob das Kassenbuch schon eingerichtet ist, hängt davon ab, welche Tests vorher liefen; die Rechnungen stehen immer da.
    const hero = page.getByRole("region", { name: "Kontostand · alle Konten" });
    const invoices = hero.getByRole("link", { name: /^2 Rechnungen offen/ });
    await expect(invoices).toContainText("1.549,50 €");
    await expect(invoices).toContainText("davon 1 überfällig");
    await expect(invoices).toHaveAttribute("href", "/finanzen/rechnungen?stand=offen");
    await expect(page.getByRole("heading", { name: "Das steht an" })).toBeVisible();
    await expect(
      page.getByText(/seit \d+ Tagen überfällig|seit gestern überfällig/).first(),
    ).toBeVisible();
  });

  test("Rechnungen: offen und bezahlt, „Bezahlt“ mit Rückgängig", async ({ page }) => {
    await login(page, USERS.vorstand);
    await open(page, "/finanzen/rechnungen");
    await expect(page.getByRole("button", { name: "Rechnung hochladen" })).toBeVisible();
    const table = page.getByRole("table");
    await expect(table.getByRole("row")).toHaveCount(3); // Kopf + zwei offene
    await page.getByRole("link", { name: "Bezahlt", exact: true }).click();
    await expect(page).toHaveURL(/stand=bezahlt/);
    await expect(
      page
        .getByRole("table")
        .getByRole("cell", { name: /bezahlt am/ })
        .first(),
    ).toBeVisible();
  });

  test("Kassenbuch: einrichten, Einnahme und Ausgabe buchen, Kontostand, Storno", async ({
    page,
  }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    const strip = page.getByRole("region", { name: "Kontostände" });
    await expect(strip).toContainText("Girokonto");
    await expect(strip).toContainText("Barkasse");

    await book(page, {
      kind: "Ausgabe",
      amount: "42,90",
      description: "E2E Markierungsfarbe",
      category: "Sportmaterial",
      account: "Barkasse",
    });
    await expect(row(page, "E2E Markierungsfarbe")).toContainText("−42,90 €");
    await book(page, {
      kind: "Einnahme",
      amount: "86,00",
      description: "E2E Getränkeverkauf",
      category: "Verkauf Speisen und Getränke",
      account: "Barkasse",
    });
    await expect(row(page, "E2E Getränkeverkauf")).toContainText("+86,00 €");

    // Stornieren über „⋯“: die Buchung bleibt sichtbar, das Storno verweist auf sie.
    await row(page, "E2E Getränkeverkauf")
      .first()
      .getByRole("button", { name: /Weitere Aktionen/ })
      .click();
    await page.getByRole("menuitem", { name: "Stornieren" }).click();
    const confirm = page.getByRole("dialog", { name: /stornieren\?/ });
    await confirm.getByRole("button", { name: "Stornieren" }).click();
    await expect(confirm.getByRole("alert")).toContainText("Grund");
    await confirm.getByLabel("Grund").fill("Testbuchung");
    await confirm.getByRole("button", { name: "Stornieren" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(row(page, "E2E Getränkeverkauf").first()).toContainText(
      /storniert durch Nr\. \d{4}-\d{4}/,
    );
    await expect(row(page, "Storno zu Nr.").first()).toContainText("−86,00 €");
  });

  test("Barkasse kann nicht ins Minus – mit verständlicher Meldung", async ({ page }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await page.getByRole("button", { name: "Neue Buchung" }).click();
    const dialog = page.getByRole("dialog", { name: "Neue Buchung" });
    await dialog.getByLabel("Betrag in €").fill("99.999,00");
    await dialog.getByLabel("Konto").selectOption({ label: "Barkasse" });
    await dialog.getByLabel("Beschreibung").fill("Viel zu viel");
    await dialog.getByLabel("Kategorie").selectOption({ label: "Sportmaterial" });
    await dialog.getByRole("button", { name: "Ausgabe buchen" }).click();
    await expect(dialog.getByText(/Barkasse wäre am \d{2}\.\d{2}\.\d{4} im Minus/)).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("Korrigieren: Storno und neue Buchung in einem Schritt", async ({ page }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await book(page, {
      kind: "Ausgabe",
      amount: "120,00",
      description: "E2E Hallenmiete",
      category: "Hallen- und Platzmiete",
    });
    await row(page, "E2E Hallenmiete")
      .first()
      .getByRole("button", { name: /Weitere Aktionen/ })
      .click();
    await page.getByRole("menuitem", { name: "Korrigieren" }).click();
    const dialog = page.getByRole("dialog", { name: /korrigieren/ });
    await expect(dialog.getByLabel("Beschreibung")).toHaveValue("E2E Hallenmiete");
    await dialog.getByLabel("Betrag in €").fill("125,00");
    await dialog.getByLabel("Grund der Korrektur").fill("Betrag falsch abgetippt");
    await dialog.getByRole("button", { name: "Korrigieren" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row(page, "E2E Hallenmiete").first()).toContainText("−125,00 €");
    await expect(page.getByText(/Storno zu Nr\..*Betrag falsch abgetippt/).first()).toBeVisible();
  });
});

test.describe("Finanzen – Anfangsbestand", () => {
  test("Anfangsbestand korrigieren: der alte wird storniert, der neue gilt ab Beginn", async ({
    page,
  }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await page.getByRole("button", { name: "Anfangsbestand Girokonto korrigieren" }).click();
    const dialog = page.getByRole("dialog", { name: "Anfangsbestand Girokonto" });
    await dialog.getByLabel("Anfangsbestand in €").fill("11.250,00");
    await dialog.getByRole("button", { name: "Speichern" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row(page, "Anfangsbestand korrigiert").first()).toContainText(/−11\.2\d0,00\s€/);
    await expect(row(page, "Anfangsbestand Girokonto").first()).toContainText("+11.250,00 €");
  });
});

const PDF = (text: string) =>
  Buffer.from(
    `%PDF-1.4\n% ${text}\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n`,
  );

test.describe("Finanzen – Belege", () => {
  test("Beleg beim Buchen hochladen; ohne Beleg: Hinweis, Filter und Eigenbeleg", async ({
    page,
  }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);

    // Mit Beleg: Foto/PDF gleich im Fenster „Neue Buchung“.
    await page.getByRole("button", { name: "Neue Buchung" }).click();
    const dialog = page.getByRole("dialog", { name: "Neue Buchung" });
    await dialog.getByLabel("Betrag in €").fill("18,50");
    await dialog.getByLabel("Beschreibung").fill("E2E Tape mit Beleg");
    await dialog.getByLabel("Kategorie").selectOption({ label: "Sportmaterial" });
    await dialog.getByLabel("Beleg (freiwillig)").setInputFiles({
      name: "kassenbon-tape.pdf",
      mimeType: "application/pdf",
      buffer: PDF("Kassenbon Tape"),
    });
    await dialog.getByRole("button", { name: "Ausgabe buchen" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row(page, "E2E Tape mit Beleg").first()).toContainText("kassenbon-tape.pdf");
    await expect(row(page, "E2E Tape mit Beleg").first()).not.toContainText("Beleg fehlt");

    // Ohne Beleg: „Beleg fehlt“, Filter „Ohne Beleg“, dann Eigenbeleg über „⋯“.
    await book(page, {
      kind: "Ausgabe",
      amount: "4,00",
      description: "E2E Parkgebühr",
      category: "Fahrtkosten",
    });
    await expect(row(page, "E2E Parkgebühr").first()).toContainText("Beleg fehlt");
    await open(page, "/finanzen/kassenbuch?beleg=fehlt");
    await expect(row(page, "E2E Parkgebühr").first()).toBeVisible();
    await expect(row(page, "E2E Tape mit Beleg")).toHaveCount(0);

    await row(page, "E2E Parkgebühr")
      .first()
      .getByRole("button", { name: /Weitere Aktionen/ })
      .click();
    await page.getByRole("menuitem", { name: "Beleg anhängen" }).click();
    const receipts = page.getByRole("dialog", { name: /Belege zu Buchung/ });
    await receipts.getByLabel(/Eigenbeleg/).fill("Parkautomat am Turnier, keine Quittung");
    await receipts.getByRole("button", { name: "Eigenbeleg speichern" }).click();
    // Das Fenster schließt; in der Ansicht „Ohne Beleg“ verschwindet die Buchung.
    await expect(receipts).toHaveCount(0);
    await expect(row(page, "E2E Parkgebühr")).toHaveCount(0);
    await open(page, "/finanzen/kassenbuch");
    await expect(row(page, "E2E Parkgebühr").first()).toContainText("Eigenbeleg: Parkautomat");
    await expect(row(page, "E2E Parkgebühr").first()).not.toContainText("Beleg fehlt");
  });

  test("Bezahlte Rechnung ins Kassenbuch übernehmen – danach mit Nummer verknüpft", async ({
    page,
  }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await open(page, "/finanzen/rechnungen?stand=bezahlt");
    // Seed: „Pokale Jugendturnier“ (89,90 €), vor 40 Tagen bezahlt.
    const paid = page.getByRole("row").filter({ hasText: "89,90 €" }).first();
    await paid.getByRole("button", { name: /ins Kassenbuch übernehmen/ }).click();
    const dialog = page.getByRole("dialog", { name: "Rechnung ins Kassenbuch" });
    await expect(dialog.getByLabel("Betrag in €")).toHaveValue("89,90");
    await dialog.getByLabel("Kategorie").selectOption({ label: "Sportmaterial" });
    await dialog.getByRole("button", { name: "Ausgabe buchen" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(paid).toContainText(/im Kassenbuch Nr\. \d{4}-\d{4}/);
    await paid
      .getByRole("link", { name: /im Kassenbuch Nr\./ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/finanzen\/kassenbuch\?q=/);
    await expect(page.getByRole("row").nth(1)).toContainText("Rechnung vom");
    await expect(page.getByRole("row").nth(1)).toContainText("−89,90 €");
  });
});

test.describe("Finanzen – Übersicht", () => {
  test("Ohne Kassenbuch: ehrlicher Leerzustand mit dem Weg zum Einrichten – keine 0,00 €, kein leeres Diagramm", async ({
    page,
  }) => {
    // Der andere Verein des Seeds hat kein Kassenbuch (und kein Test richtet es ihm ein).
    await login(page, USERS.otherAdmin);
    await open(page, "/finanzen");
    const hero = page.getByRole("region", { name: "Kontostand · alle Konten" });
    await expect(hero).toContainText("Kassenbuch noch nicht eingerichtet");
    await expect(hero).not.toContainText("0,00 €");
    await expect(hero.getByRole("img")).toHaveCount(0);
    await expect(hero.getByRole("button", { name: "Als Tabelle" })).toHaveCount(0);
    await expect(
      hero.getByRole("list", { name: "So wird das Kassenbuch eingerichtet" }).getByRole("listitem"),
    ).toHaveText([/Beginn festlegen/, /Konten anlegen/, /Anfangsbestände eintragen/]);
    // Schnellaktionen nur, wo ihr Ziel ohne Kassenbuch geht: Buchung, Beitragslauf und Spende fehlen.
    const actions = hero.getByRole("navigation", { name: "Schnellaktionen" });
    await expect(actions.getByRole("link", { name: "Rechnung hochladen" })).toBeVisible();
    await expect(actions.getByRole("button")).toHaveCount(0);
    await expect(actions.getByRole("link", { name: /Beitragslauf|Spende/ })).toHaveCount(0);
    // Konten noch keine, keine Jahreszahlen, keine Buchungen, keine Abteilungen – aber „Das steht an“
    await expect(page.getByText("Noch keine Konten")).toBeVisible();
    for (const heading of [
      /^Zuletzt gebucht/,
      /^Einnahmen und Ausgaben/,
      /^Ausgaben der Abteilungen/,
    ]) {
      await expect(page.getByRole("heading", { name: heading })).toHaveCount(0);
    }
    await expect(page.getByRole("heading", { name: "Das steht an" })).toBeVisible();
    expect(await violations(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await violations(page)).toEqual([]);

    await hero.getByRole("link", { name: "Kassenbuch einrichten" }).click();
    await expect(page).toHaveURL(/\/finanzen\/kassenbuch$/);
    await expect(page.getByRole("button", { name: "Kassenbuch einrichten" })).toBeVisible();
  });

  test("Mit Kassenbuch: Kontostand mit Verlauf und Tabelle, Konten als Karten, Buchen über die Schnellaktion, Zuletzt gebucht, Jahr und Abteilungen", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await open(page, "/finanzen");
    const hero = page.getByRole("region", { name: "Kontostand · alle Konten" });
    await expect(hero).not.toContainText("Kassenbuch noch nicht eingerichtet");
    await expect(hero).toContainText(/\d,\d\d\s€/);
    // Der Verlauf ist ein Bild mit einem Satz als Namen; „Als Tabelle“ zeigt den Stand am Monatsende.
    await expect(
      hero.getByRole("img", { name: /^Kontostand vom \d\d\.\d\d\.\d{4} bis heute: von / }),
    ).toBeVisible();
    const toggle = hero.getByRole("button", { name: "Als Tabelle" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    const table = hero.getByRole("table", {
      name: /^Kontostand aller Konten am Ende jedes Monats/,
    });
    await expect(table.getByRole("row").last()).toContainText("(heute)");
    await hero.getByRole("button", { name: "Als Diagramm" }).click();
    await expect(hero.getByRole("img")).toBeVisible();

    // Konten als Karten: jede führt ins Kassenbuch dieses Kontos; darunter die Summe. Zu den beiden aus der Einrichtung kann
    // ein früherer Test weitere angelegt haben (banken.spec.ts: „Konto hinzufügen“).
    const cards = page.getByRole("list", { name: "Konten" });
    for (const name of ["Girokonto", "Barkasse"]) {
      await expect(cards.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveAttribute(
        "href",
        /^\/finanzen\/kassenbuch\?konto=[0-9a-f-]{36}$/,
      );
    }
    const accounts = await cards.getByRole("link").count();
    expect(accounts).toBeGreaterThanOrEqual(2);
    await expect(page.getByText(`Zusammen · ${accounts} Konten`, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Konten und Kategorien verwalten" })).toBeVisible();

    // Schnellaktionen: die Ziele sind die bestehenden Seiten bzw. das Fenster „Neue Buchung“.
    const actions = hero.getByRole("navigation", { name: "Schnellaktionen" });
    await expect(actions.getByRole("link", { name: "Rechnung hochladen" })).toHaveAttribute(
      "href",
      "/finanzen/rechnungen",
    );
    await expect(actions.getByRole("link", { name: "Beitragslauf" })).toHaveAttribute(
      "href",
      "/finanzen/beitraege/lauf",
    );
    await expect(actions.getByRole("link", { name: "Spende erfassen" })).toHaveAttribute(
      "href",
      "/finanzen/spenden",
    );
    const dialog = page.getByRole("dialog", { name: "Neue Buchung" });
    await expect(async () => {
      if (!(await dialog.isVisible()))
        await actions.getByRole("button", { name: "Buchung erfassen" }).click();
      await expect(dialog).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await dialog.getByText("Ausgabe", { exact: true }).click();
    await dialog.getByLabel("Betrag in €").fill("3,50");
    await dialog.getByLabel("Konto").selectOption({ label: "Girokonto" });
    await dialog.getByLabel("Beschreibung").fill("E2E Übersicht Porto");
    await dialog.getByLabel("Kategorie").selectOption({ label: "Büro und Porto" });
    await dialog.getByRole("button", { name: "Ausgabe buchen" }).click();
    await expect(dialog).toHaveCount(0);

    // „Zuletzt gebucht“: die neue Buchung ganz oben unter „Heute“, als Ausgabe mit „−“.
    const today = page.getByRole("group", { name: "Heute" });
    const entry = today.getByRole("link", { name: /E2E Übersicht Porto/ });
    await expect(entry).toContainText("−3,50 €");
    await expect(entry).toContainText("Ausgabe");
    await expect(entry).toHaveAttribute("href", /^\/finanzen\/kassenbuch\?q=\d{4}-\d{4}$/);

    // Jahr: Einnahmen, Ausgaben, Überschuss und Spenden; die Monate mit „Als Tabelle“.
    const year = new Date().getFullYear();
    await expect(
      page.getByRole("heading", { name: `Einnahmen und Ausgaben ${year}` }),
    ).toBeVisible();
    await expect(page.getByText(`Überschuss ${year}`)).toBeVisible();
    await expect(page.getByRole("link", { name: `Spenden ${year}` })).toHaveAttribute(
      "href",
      "/finanzen/spenden",
    );
    await expect(page.getByRole("button", { name: "Als Tabelle" }).last()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: `Ausgaben der Abteilungen ${year}` }),
    ).toBeVisible();

    expect(await violations(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await violations(page)).toEqual([]);
  });
});

test.describe("Finanzen – Übersicht am schmalen Handy", () => {
  test("Schnellaktionen passen bei 320 px in den Kopf; siebenstellige Jahreszahlen bleiben bei 360 px in der Karte", async ({
    page,
  }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);

    await page.setViewportSize({ width: 320, height: 740 });
    await open(page, "/finanzen");
    const hero = page.getByRole("region", { name: "Kontostand · alle Konten" });
    const actions = hero.getByRole("navigation", { name: "Schnellaktionen" });
    await expect(actions.locator(":scope > *")).toHaveCount(4);
    // Jede Aktion ganz im Kopf, mit dessen Innenabstand (1,25 rem) zum Rand.
    const room = await hero.evaluate((node) => {
      const box = node.getBoundingClientRect();
      const nav = node.querySelector('nav[aria-label="Schnellaktionen"]')!;
      return [...nav.children].map((item) => {
        const r = item.getBoundingClientRect();
        return { left: r.left - box.left, right: box.right - r.right };
      });
    });
    for (const { left, right } of room) {
      expect(left).toBeGreaterThanOrEqual(19);
      expect(right).toBeGreaterThanOrEqual(19);
    }

    // Jahreszeile: Beträge mit sieben Stellen (eingesetzt, die Daten haben so viel nicht) laufen nicht über Spalte oder Karte
    // und brechen nicht um – zu breite Zahlen rutschen in eine eigene Zeile.
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, "/finanzen");
    const year = page.locator('[data-slot="card"]', {
      has: page.getByRole("heading", { name: /^Einnahmen und Ausgaben/ }),
    });
    const figures = await year.evaluate((card) => {
      const content = card.querySelector('[data-slot="card-content"]') ?? card;
      const box = content.getBoundingClientRect();
      const inner = box.right - parseFloat(getComputedStyle(content).paddingRight);
      const amounts = [...card.querySelectorAll("dl > div > dd:first-of-type")];
      amounts.forEach((dd, index) => {
        dd.textContent = index === 2 ? "+1.234.567,89 €" : "1.234.567,89 €";
      });
      return amounts.map((dd) => {
        const r = dd.getBoundingClientRect();
        const lineHeight = parseFloat(getComputedStyle(dd).lineHeight);
        return {
          overflow: dd.scrollWidth - dd.clientWidth,
          beyondCard: r.right - inner,
          lines: Math.round(r.height / lineHeight),
        };
      });
    });
    expect(figures).toHaveLength(4);
    for (const figure of figures) {
      expect(figure.overflow).toBeLessThanOrEqual(0);
      expect(figure.beyondCard).toBeLessThanOrEqual(0.5);
      expect(figure.lines).toBe(1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
  });
});

test.describe("Finanzen – nur ansehen (eigene Rolle „Nur Finanzen ansehen“, ohne Export)", () => {
  test("Sieht Kontostand, Konten und Buchungen – aber keine Schnellaktionen zum Buchen und kein „Verwalten“", async ({
    page,
  }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await page.context().clearCookies();
    await login(page, await ensureFinanceReader());
    await open(page, "/finanzen");
    const hero = page.getByRole("region", { name: "Kontostand · alle Konten" });
    await expect(hero.getByRole("img", { name: /^Kontostand vom / })).toBeVisible();
    const actions = hero.getByRole("navigation", { name: "Schnellaktionen" });
    await expect(actions.getByRole("link")).toHaveText(["Kassenbuch"]);
    await expect(actions.getByRole("button")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Alle Konten wie beim Kassenwart: die beiden aus der Einrichtung, dazu womöglich eines aus banken.spec.ts.
    const cards = page.getByRole("list", { name: "Konten" });
    for (const name of ["Girokonto", "Barkasse"]) {
      await expect(cards.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
    }
    const accounts = await cards.getByRole("link").count();
    await expect(page.getByText(`Zusammen · ${accounts} Konten`, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Konten und Kategorien verwalten" })).toHaveCount(
      0,
    );
    await expect(page.getByRole("heading", { name: "Zuletzt gebucht" })).toBeVisible();
    // „Das steht an“ ohne Recht zum Bearbeiten: „offene Punkte“ statt „für dich“
    await expect(
      page.getByText(/^(1 offener Punkt|\d+ offene Punkte|Gerade ist nichts dringend\.)$/),
    ).toBeVisible();
    expect(await violations(page)).toEqual([]);
  });
});

test.describe("Finanzen – ohne Berechtigung", () => {
  test("Mitglied und Helfer haben weder Menüpunkt noch Zugriff", async ({ page }) => {
    for (const email of [USERS.mitglied, USERS.helfer]) {
      await loginSettled(page, email);
      // Beide haben die Gruppe „Organisation“ (Dokumente) – in ihrem Menü fehlt „Finanzen“. Ohne
      // Öffnen wäre die Prüfung wertlos: Die Symbolleiste zeigt die Seiten einer Gruppe erst in ihrem Menü.
      const nav = page.getByRole("navigation", { name: "Hauptnavigation" }).first();
      await openNavGroup(nav, "Organisation");
      await expect(nav.getByRole("link", { name: "Dokumente", exact: true })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Finanzen" })).toHaveCount(0);
      for (const path of [
        "/finanzen",
        "/finanzen/kassenbuch",
        "/finanzen/rechnungen",
        "/finanzen/abschluss",
        "/finanzen/einstellungen",
      ]) {
        await open(page, path);
        await expect(page.getByText("Kein Zugriff")).toBeVisible();
      }
      await page.context().clearCookies();
    }
  });
});

// Zuletzt: Der Monatsabschluss schreibt Monate fest – die Tests davor buchen noch frei.
test.describe("Finanzen – Kassensturz, Konten, Abschluss", () => {
  test("Kassensturz mit Differenz: Grund nötig, danach eine Buchung „Kassendifferenz“", async ({
    page,
  }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await page.getByRole("button", { name: "Weitere Aktionen", exact: true }).click();
    await page.getByRole("menuitem", { name: "Kassensturz" }).click();
    const dialog = page.getByRole("dialog", { name: "Kassensturz" });
    // Gezählt = Stand laut Kassenbuch + 1,23 € – so gibt es immer eine Differenz (auch bei einem zweiten Versuch).
    const bookText = (await dialog.getByText(/Laut Kassenbuch/).textContent()) ?? "";
    const [euros, cents] = bookText.replace(/[^\d,]/g, "").split(",");
    const counted = Number(euros) * 100 + Number(cents) + 123;
    const countedText = `${Math.floor(counted / 100)},${String(counted % 100).padStart(2, "0")}`;
    await dialog.getByLabel("Gezählt in €").fill(countedText);
    await expect(dialog.getByRole("status")).toContainText("Differenz");
    await dialog.getByRole("button", { name: "Kassensturz speichern" }).click();
    await expect(dialog.getByRole("alert")).toContainText("woran die Differenz");
    await dialog.getByLabel("Woran könnte es liegen?").fill("E2E Testzählung");
    await dialog.getByRole("button", { name: "Kassensturz speichern" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(row(page, "Kassendifferenz beim Kassensturz").first()).toContainText("+1,23 €");
  });

  test("Kategorie anlegen und archivieren", async ({ page }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await open(page, "/finanzen/einstellungen");
    await page.getByRole("button", { name: "Kategorie hinzufügen" }).click();
    const dialog = page.getByRole("dialog", { name: "Kategorie hinzufügen" });
    await dialog.getByLabel("Name").fill("E2E Schiedsrichterkosten");
    await dialog.getByRole("button", { name: "Kategorie anlegen" }).click();
    await expect(dialog).toHaveCount(0);
    const category = row(page, "E2E Schiedsrichterkosten");
    await expect(category).toHaveCount(1);
    await category.getByRole("button", { name: "Archivieren" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Archivieren" }).click();
    await expect(category).toContainText("archiviert");
  });

  test("Monatsabschluss: Checkliste, Abschluss mit Prüfsumme, danach ist der Monat gesperrt", async ({
    page,
  }) => {
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await open(page, "/finanzen/abschluss");
    // Das Kassenbuch beginnt 60 Tage vor dem Seed (ensureLedger) – sein erster Monat ist vorbei.
    const close = page.getByRole("button", { name: / abschließen$/ });
    await expect(close).toBeVisible();
    const label = ((await close.textContent()) ?? "").replace(" abschließen", "").trim();
    await close.click();
    const confirm = page.getByRole("alertdialog", { name: `${label} abschließen?` });
    await expect(confirm).toContainText("nicht rückgängig");
    await confirm.getByRole("button", { name: "Endgültig abschließen" }).click();
    await expect(confirm).toHaveCount(0);
    const history = page.getByRole("region", { name: "Bisherige Abschlüsse" });
    await expect(history.getByRole("row").filter({ hasText: label })).toHaveCount(1);
    await expect(history).toContainText("Alle Abschlüsse stimmen");

    // Rückwirkend in den abgeschlossenen Monat buchen: klare Meldung.
    await open(page, "/finanzen/kassenbuch");
    await page.getByRole("button", { name: "Neue Buchung" }).click();
    const dialog = page.getByRole("dialog", { name: "Neue Buchung" });
    await dialog.getByLabel("Betrag in €").fill("5,00");
    await dialog.getByLabel("Datum").fill(seedDay(-60)); // Beginn des Kassenbuchs – im abgeschlossenen Monat
    await dialog.getByLabel("Beschreibung").fill("E2E zu spät");
    await dialog.getByLabel("Kategorie").selectOption({ label: "Sportmaterial" });
    await dialog.getByRole("button", { name: "Ausgabe buchen" }).click();
    await expect(dialog.getByText(/abgeschlossen/)).toBeVisible();
    await page.keyboard.press("Escape");

    // Barrierefreiheit der Seiten mit Inhalt (a11y.spec sieht sie nur vor dem Einrichten).
    for (const path of ["/finanzen/abschluss", "/finanzen/einstellungen", "/finanzen/kassenbuch"]) {
      await open(page, path);
      expect(await violations(page), path).toEqual([]);
    }
  });
});
