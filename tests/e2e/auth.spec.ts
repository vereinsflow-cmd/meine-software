import { createHash } from "node:crypto";
import { expect, test, type BrowserContext } from "@playwright/test";
import pg from "pg";
import { databaseUrlFor } from "../setup/env";
import { E2E_DATABASE } from "./environment";
import {
  DEMO_PASSWORD,
  USERS,
  greeting,
  login,
  logout,
  open,
  waitForHydratedForm,
} from "./helpers";

test.describe("Anmeldung und Zugriffsschutz", () => {
  test("nicht angemeldete Besucher werden zur Anmeldung geleitet und kehren danach zurück", async ({
    page,
  }) => {
    await page.goto("/veranstaltungen");
    await expect(page).toHaveURL(/\/anmelden\?next=%2Fveranstaltungen/);

    await page.getByLabel("E-Mail-Adresse").fill(USERS.admin);
    await page.getByLabel("Passwort").fill(process.env.SEED_PASSWORD ?? "Vereinsflow-Demo-2026!");
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page).toHaveURL(/\/veranstaltungen/);
  });

  test("falsche Zugangsdaten zeigen eine verständliche Meldung ohne Details", async ({ page }) => {
    await page.goto("/anmelden");
    await page.getByLabel("E-Mail-Adresse").fill(USERS.admin);
    await page.getByLabel("Passwort").fill("völlig-falsches-passwort");
    await page.getByRole("button", { name: "Anmelden" }).click();

    // (Next.js hat selbst ein role="alert"-Element für Seitenwechsel – daher gezielt nach dem Text filtern.)
    await expect(
      page.getByRole("alert").filter({ hasText: "E-Mail-Adresse oder Passwort ist falsch." }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/anmelden/);
  });

  test("Formularfehler werden am Feld angezeigt", async ({ page }) => {
    await page.goto("/anmelden");
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(
      page
        .getByText("Bitte gib eine gültige E-Mail-Adresse ein.")
        .or(page.getByText("Bitte gib deine E-Mail-Adresse ein.")),
    ).toBeVisible();
    await expect(page.getByText("Bitte gib dein Passwort ein.")).toBeVisible();
  });

  test("Anmelden, Dashboard sehen, Abmelden – danach ist der Bereich wieder gesperrt", async ({
    page,
  }) => {
    await login(page, USERS.admin);
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(greeting("Anna"));
    await expect(page.getByRole("navigation", { name: "Hauptnavigation" }).first()).toBeVisible();

    await logout(page);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/anmelden/);
  });

  test("Passwort vergessen antwortet immer gleich (keine Konto-Enumeration)", async ({ page }) => {
    for (const email of [USERS.helfer, "gibt-es-nicht@example.test"]) {
      await page.goto("/passwort-vergessen");
      await page.getByLabel("E-Mail-Adresse").fill(email);
      await page.getByRole("button", { name: "Link anfordern" }).click();
      await expect(
        page.getByText("Falls für diese E-Mail-Adresse ein Konto existiert"),
      ).toBeVisible();
    }
  });

  test("ungültige Einladungs- und Reset-Links zeigen Hinweisseiten", async ({ page }) => {
    await page.goto("/einladung/ungueltiges-token-123456");
    await expect(page.getByText("Einladung nicht mehr gültig")).toBeVisible();

    await page.goto("/passwort-zuruecksetzen?token=ungueltig-ungueltig");
    await expect(page.getByText("Link ungültig oder abgelaufen")).toBeVisible();
  });

  test("vor dem Laden abgeschickt (ohne JavaScript): das Passwort landet nie in der Adresse", async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto("/anmelden");
    await page.getByLabel("E-Mail-Adresse").fill("niemand@example.org");
    await page.locator('input[name="password"]').fill("Geheim-und-lang-genug-2026");
    await page.getByRole("button", { name: "Anmelden" }).click();
    await page.waitForLoadState("load");
    expect(page.url()).not.toContain("Geheim");
    expect(page.url()).not.toContain("password");
    await context.close();
  });

  test("Impressum und Datenschutzerklärung sind ohne Anmeldung erreichbar", async ({ page }) => {
    await page.goto("/impressum");
    await expect(page.getByRole("heading", { name: "Impressum" })).toBeVisible();
    await page.goto("/datenschutzerklaerung");
    await expect(page.getByRole("heading", { name: "Datenschutzerklärung" })).toBeVisible();
  });

  test("Sicherheits-Header sind gesetzt", async ({ request }) => {
    const response = await request.get("/anmelden");
    const headers = response.headers();
    expect(headers["content-security-policy"]).toContain("script-src 'self' 'nonce-");
    expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["x-powered-by"]).toBeUndefined();
  });
});

test.describe("Sitzungs-Cookie", () => {
  test("ist HttpOnly und SameSite=Lax", async ({ page, context }) => {
    await login(page, USERS.helfer);
    const cookies = await context.cookies();
    const session = cookies.find((c) => c.name.endsWith("vf_session"));
    expect(session).toBeDefined();
    expect(session?.httpOnly).toBe(true);
    expect(session?.sameSite).toBe("Lax");
    expect(session?.path).toBe("/");
    // Das Token ist für JavaScript auf der Seite nicht lesbar.
    expect(await page.evaluate(() => document.cookie)).not.toContain("vf_session");
  });
});

/**
 * Abmeldung wegen Inaktivität (Frist im Test 60 Minuten): Die Uhr der Seite läuft vor (`page.clock`), die Sitzung auf dem Server
 * wird in der Test-Datenbank gealtert – so ist die Lage nach einer Stunde ohne Bedienung in Sekunden nachgestellt.
 */
test.describe("Abmeldung wegen Inaktivität", () => {
  /** Kennung der Sitzung in der Datenbank: der SHA-256-Hash des Cookies. */
  async function sessionId(context: BrowserContext): Promise<string> {
    const cookie = (await context.cookies()).find((c) => c.name.endsWith("vf_session"));
    expect(cookie, "Sitzungs-Cookie").toBeDefined();
    return createHash("sha256").update(cookie!.value).digest("hex");
  }

  /**
   * Letzte Aktivität der Sitzung (`lastSeenAt`, in ms) – mit `minutes` vorher um so viele Minuten zurückgestellt: Die Sitzung
   * altert, als hätte so lange niemand etwas getan. Gerechnet wird vom gespeicherten Wert aus, nicht mit `now()` der Datenbank:
   * Die App schreibt die Zeit selbst, und ihre Zeitzonen-Umrechnung muss nicht zu der dieser Verbindung passen.
   */
  async function lastSeen(context: BrowserContext, minutes = 0): Promise<number> {
    const db = new pg.Client({ connectionString: databaseUrlFor(E2E_DATABASE) });
    await db.connect();
    try {
      const { rows } = await db.query<{ lastSeenAt: Date }>(
        `UPDATE "Session" SET "lastSeenAt" = "lastSeenAt" - make_interval(mins => $2) WHERE id = $1
         RETURNING "lastSeenAt"`,
        [await sessionId(context), minutes],
      );
      expect(rows, "Sitzung in der Datenbank").toHaveLength(1);
      return rows[0]!.lastSeenAt.getTime();
    } finally {
      await db.end();
    }
  }

  test("warnt vor dem Ablauf, „Angemeldet bleiben“ verlängert die Sitzung; nach der Abmeldung geht es zurück zur Seite", async ({
    page,
    context,
  }) => {
    await page.clock.install();
    await login(page, USERS.helfer);
    await open(page, "/kalender");

    // Zuletzt vor 59 Minuten benutzt: Kurz vor Ablauf erscheint ein Hinweis mit Countdown – die Seite bleibt, wie sie ist.
    const aged = await lastSeen(context, 59);
    await page.clock.fastForward("58:00");
    const warning = page.getByRole("alertdialog", { name: "Bist du noch da?" });
    await expect(warning).toBeVisible();
    await expect(warning.getByRole("timer")).toHaveText(/^Abmeldung in [01]:\d\d$/);
    await expect(page).toHaveURL(/\/kalender$/);

    // „Angemeldet bleiben“ verlängert die Sitzung auf dem Server (nicht nur in der Seite).
    await warning.getByRole("button", { name: "Angemeldet bleiben" }).click();
    await expect(warning).toBeHidden();
    await expect.poll(() => lastSeen(context)).toBeGreaterThan(aged + 58 * 60_000);

    // Ohne Bedienung über die Frist: Abmeldung mit Hinweis – und nach der Anmeldung zurück zum Kalender.
    await lastSeen(context, 61);
    await page.clock.fastForward("01:00:00");
    await expect(page).toHaveURL(/\/anmelden\?expired=1&next=%2Fkalender$/);
    await expect(page.getByText("Du wurdest aus Sicherheitsgründen abgemeldet")).toBeVisible();
    // Wie in `login()`: Ohne „Bewegung reduzieren“ wartet der Klick, bis der Knopf in der sich neigenden Glasfläche stillsteht.
    // `login()` selbst geht hier nicht – es öffnet /anmelden neu und verlöre die Rückkehradresse (`next`).
    await page.emulateMedia({ reducedMotion: "reduce" });
    await waitForHydratedForm(page);
    await page.getByLabel("E-Mail-Adresse").fill(USERS.helfer);
    await page.getByLabel("Passwort").fill(DEMO_PASSWORD);
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page).toHaveURL(/\/kalender$/);
  });

  test("Arbeit in einer anderen Registerkarte hält die Sitzung: kein Hinweis, keine Abmeldung", async ({
    page,
    context,
  }) => {
    await page.clock.install();
    await login(page, USERS.helfer);
    await open(page, "/kalender");

    // Diese Seite war eine Stunde unberührt (ihre Uhr läuft vor), auf dem Server wurde die Sitzung aber eben noch benutzt –
    // wie von einer anderen Registerkarte. Kurz vor Ablauf fragt die Seite nach (ohne die Sitzung zu verlängern) und erfährt,
    // dass sie noch läuft.
    const before = await lastSeen(context);
    const asked = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/session/ping") && response.request().method() === "GET",
    );
    await page.clock.fastForward("58:00");
    await asked;
    await page.clock.fastForward("02:30");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/kalender$/);
    // Das Nachfragen allein hat die Sitzung nicht verlängert.
    expect(await lastSeen(context)).toBe(before);
  });
});

/**
 * Anmeldeseiten mit Schloss (`LoginStage`, Entwurf 10): dunkler Raum, Glasfläche mit dem echten LoginForm, Hauptknopf mit
 * Schloss (`UnlockButton`). Dieselbe Glasfläche tragen Passwort vergessen, neues Passwort und der zweite Schritt (Code).
 */
test.describe("Anmeldeseite mit Schloss", () => {
  test("Formular zuerst: Tab-Reihenfolge Sprunglink → Logo → Formular, weißer Fokussaum, Sprunglink führt ins Formular", async ({
    page,
  }) => {
    await open(page, "/anmelden");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Anmelden");
    // Nur ein Bild auf der Seite (das Logo im Link mit Namen), keine Schmuckszene mehr.
    await expect(page.locator('[data-slot="login-stage"] img')).toHaveCount(1);

    for (const target of [
      page.getByRole("link", { name: "Zum Inhalt springen" }),
      page.getByRole("link", { name: "VereinsFlow – Startseite" }),
      page.getByLabel("E-Mail-Adresse"),
      page.getByLabel("Passwort"),
      page.getByRole("button", { name: "Passwort: Anzeigen" }),
      page.getByRole("button", { name: "Anmelden" }),
    ]) {
      await page.keyboard.press("Tab");
      await expect(target).toBeFocused();
    }
    // Sichtbarer Fokussaum auf „Anmelden“ (WCAG 2.4.7): Der Stil der Seite ersetzt den Ring des Knopfes durch eine weiße Linie.
    const submit = page.getByRole("button", { name: "Anmelden" });
    expect(await submit.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
    await expect(submit).toHaveCSS("outline-style", "solid");
    await expect(submit).toHaveCSS("outline-width", "2px");
    await expect(submit).toHaveCSS("outline-color", "rgb(255, 255, 255)");
    // Weißer Knopf mit dunkler Schrift, Schloss zu
    await expect(submit).toHaveCSS("background-color", "rgb(248, 250, 252)");
    await expect(submit).toHaveAttribute("data-lock", "idle");
    // Der Sprunglink führt direkt ins Formular (am Logo vorbei).
    await open(page, "/anmelden");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("E-Mail-Adresse")).toBeFocused();
  });

  test("falsches Passwort: Schloss schüttelt sich und bleibt zu; richtiges: springt auf, Glanz, dann die Übersicht", async ({
    page,
  }) => {
    await open(page, "/anmelden");
    const glass = page.locator('[data-stage="glass"]');
    const submit = page.locator('button[type="submit"][data-lock]');
    await page.getByLabel("E-Mail-Adresse").fill(USERS.helfer);
    await page.getByLabel("Passwort").fill("falsch-falsch-falsch");
    await submit.click();
    await expect(glass.getByText("E-Mail-Adresse oder Passwort ist falsch.")).toBeVisible();
    await expect(submit).toHaveAttribute("data-lock", "denied");
    await expect(submit).toHaveText("Anmelden");
    await expect(submit).toBeEnabled();
    // Das Schütteln läuft am Schloss selbst (einmal, kein Dauerwackeln).
    expect(
      await submit
        .locator("svg")
        .evaluate((svg) =>
          svg.getAnimations().map((animation) => (animation as CSSAnimation).animationName),
        ),
    ).toEqual([expect.stringMatching(/deny/)]);

    // Die Übersicht antwortet hier 6 s verzögert: Solange bleibt die Anmeldeseite sicher stehen und lässt sich prüfen. Den
    // Farbübergang des Knopfes schalten wir ab – ohne Grafikkarte zieht er sich, geprüft wird hier nur die Zielfarbe.
    await page.route(/\/dashboard(\?|$)/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 6000));
      await route.continue();
    });
    await page.addStyleTag({ content: "button[data-lock] { transition: none !important; }" });
    await page.getByLabel("Passwort").fill(DEMO_PASSWORD);
    await submit.click();
    // Offen: Knopf mint mit „Entsperrt“, gesperrt; die Glasfläche leuchtet und der Glanz zieht drüber – erst danach die Übersicht.
    await expect(submit).toHaveAttribute("data-lock", "open");
    await expect(submit).toHaveText("Entsperrt");
    await expect(submit).toBeDisabled();
    await expect(submit).toHaveCSS("background-color", "rgb(110, 231, 183)");
    await expect(page.getByRole("status").filter({ hasText: "Angemeldet." })).toBeAttached();
    expect(await page.url()).toMatch(/\/anmelden$/);
    expect(
      await glass.evaluate(
        (element) =>
          element.getAnimations({ subtree: false }).length +
          (getComputedStyle(element, "::after").animationName === "none" ? 0 : 1),
      ),
    ).toBeGreaterThan(0);
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("„Bewegung reduzieren“: kein Wackeln, Schütteln oder Glanz – nur der Farbwechsel, dann sofort weiter", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "/anmelden");
    // Bewegung = CSS-Animationen im Rahmen (Farbübergänge an Feldern und Knopf bleiben erlaubt)
    const moving = () =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .filter(
              (animation) =>
                animation instanceof CSSAnimation &&
                document
                  .querySelector('[data-slot="login-stage"]')!
                  .contains((animation.effect as KeyframeEffect).target),
            ).length,
      );
    expect(await moving()).toBe(0);
    const submit = page.locator('button[type="submit"][data-lock]');
    await page.getByLabel("E-Mail-Adresse").fill(USERS.helfer);
    await page.getByLabel("Passwort").fill("falsch-falsch-falsch");
    await submit.click();
    await expect(submit).toHaveAttribute("data-lock", "denied");
    expect(await moving()).toBe(0);
    await page.getByLabel("Passwort").fill(DEMO_PASSWORD);
    await submit.click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("angemeldete Personen sehen die Anmeldung nicht, sondern landen am sicheren Rücksprungziel", async ({
    page,
  }) => {
    await login(page, USERS.helfer);
    await page.goto("/anmelden");
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/anmelden?next=%2Fkalender");
    await expect(page).toHaveURL(/\/kalender$/);
    await page.goto("/anmelden?next=https%3A%2F%2Fexample.org%2F");
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.goto("/anmelden/bestaetigen");
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  test("Hinweise nach Abmeldung, neuem Passwort und abgebrochenem Code stehen auf dem Glas", async ({
    page,
  }) => {
    const glass = page.locator('[data-stage="glass"]');
    await page.goto("/anmelden?expired=1");
    await expect(glass.getByText("Du wurdest aus Sicherheitsgründen abgemeldet")).toBeVisible();
    await page.goto("/anmelden?reset=1");
    await expect(glass.getByText("Dein Passwort wurde geändert.")).toBeVisible();
    await page.goto("/anmelden?abgelaufen=1");
    await expect(glass.getByText("Die Anmeldung wurde nicht abgeschlossen")).toBeVisible();
    await expect(glass.getByRole("link", { name: "Einladung deines Vereins" })).toHaveAttribute(
      "href",
      "/registrieren",
    );
  });

  test("Passwort vergessen und zurück: derselbe Rahmen bleibt stehen, die Seite lädt nicht neu", async ({
    page,
  }) => {
    await open(page, "/anmelden");
    await page.evaluate(() => ((window as unknown as { __rahmen: number }).__rahmen = 1));
    await page.getByRole("link", { name: "Passwort vergessen?" }).click();
    await expect(page).toHaveURL(/\/passwort-vergessen$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Passwort vergessen");
    expect(await page.evaluate(() => (window as unknown as { __rahmen?: number }).__rahmen)).toBe(
      1,
    );
    // Auch hier der weiße Hauptknopf (ohne Schloss)
    await expect(page.getByRole("button", { name: "Link anfordern" })).toHaveCSS(
      "background-color",
      "rgb(248, 250, 252)",
    );
    await page.getByRole("link", { name: "Zurück zur Anmeldung" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Anmelden");
    expect(await page.evaluate(() => (window as unknown as { __rahmen?: number }).__rahmen)).toBe(
      1,
    );
    // Neues Passwort mit ungültigem Link: ebenfalls im Rahmen
    await page.goto("/passwort-zuruecksetzen?token=ungueltig-ungueltig");
    await expect(page.locator('[data-slot="login-stage"]')).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Link ungültig oder abgelaufen",
    );
  });

  test("keine Verstöße gegen die Sicherheitsrichtlinie, keine Konsolenfehler", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (event) => {
        const list = ((window as unknown as { __csp?: string[] }).__csp ??= []);
        list.push(`${event.violatedDirective}: ${event.blockedURI || "inline"}`);
      });
    });
    await open(page, "/anmelden");
    await page.getByLabel("E-Mail-Adresse").fill(USERS.helfer);
    await page.getByLabel("Passwort").fill(DEMO_PASSWORD);
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect(
      await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp ?? []),
    ).toEqual([]);
    expect(errors).toEqual([]);
  });
});
