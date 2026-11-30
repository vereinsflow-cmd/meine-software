// Browserprüfung der Startseite (Gestaltung „Pro“ seit 16.11.2026; bis dahin B4): startet einen eigenen kleinen Server
// mit den Headern aus _headers (Content-Security-Policy wie auf dem Webspace) und prüft in Chromium, WebKit und „Chromium
// ohne scroll-driven Animationen“ (nachgestellt: die @supports-Abfragen und CSS.supports verneint), je mit und ohne
// „Bewegung reduzieren“, in sieben Fenstergrößen (320 × 568 bis 1920 × 1080):
//   - keine Meldungen in der Konsole, keine Verstöße gegen die Content-Security-Policy, keine Skriptfehler
//   - kein seitliches Scrollen
//   - beim Durchscrollen hat jedes Kapitel genau einen Eintrag mit aria-current in der Kopfleiste, und dieser Eintrag
//     gehört zum Kapitel (data-navi enthält die Nummer aus data-kapitel)
//   - nach dem Durchscrollen ist alles Eingeblendete da (.erscheint.ist-da) und jedes Gerät in Ruhe (.is-rest; bei
//     „Bewegung reduzieren“: keine Animation an den Geräten)
//   - Layout-Verschiebung (CLS, nur Chromium) höchstens 0,01
//   - genau eine Überschrift h1
//   - kein Text läuft aus seinem Kasten oder aus dem Fenster (je Element gemessen – html und body haben overflow-x: clip,
//     das Dokument allein zeigte einen abgeschnittenen Text nicht); ebenso auf Impressum, Datenschutz und Fehlerseite
//   - Explosion (seit 26.11.2026 selbstlaufend, auf der Zeit): oben zerlegt (Stapel gedreht, Beschriftung bzw. Legende
//     sichtbar, Laptop und „Alles greift ineinander.“ unsichtbar); nach einem kleinen Scrollen (60 px) läuft sie von
//     selbst: nach 1 s wirklich dazwischen (Beschriftung aus, Stapel zwischen zerlegt und frontal, alle Teile im
//     Gleichschritt, Bühne klebt unter der Kopfleiste), nach dem Ende zusammengesetzt (Stapel frontal, Laptop und Kopf B
//     sichtbar, Ebenen aus; Dauer 2,4–2,8 s), hinter der kurzen Strecke gelöst (Bühne fährt mit der Seite, Endlage
//     bleibt); zurück ganz oben läuft sie rückwärts (nach 1 s dazwischen) und liegt wieder zerlegt da; Richtungswechsel
//     mitten im Ablauf: kehrt vom aktuellen Stand um (kein Neustart, kein Sprung: Zeitschritt je Bild höchstens zwei
//     Bilder über dem Bildabstand); Laden mitten auf der Seite (Sprungmarke #funktionen, Neuladen mit
//     wiederhergestellter Leseposition): sofort zusammengesetzt, nichts läuft; an jeder Stelle kein seitliches Scrollen,
//     oben, dazwischen und am Ende kein Text außerhalb von Fenster oder Kasten
//   - Telefon (seit 29.11.2026 selbstlaufend, auf der Zeit; Rechner und Handy): vor der Schwelle (40 % seines Raums
//     .tf-raum über dem unteren Fensterrand) gedreht, Bildschirm A, Feld der Glocke aus, nichts läuft; über der Schwelle
//     (60 %) läuft es von selbst: nach 0,7 s alle drei Teile im Gleichschritt vorwärts, wirklich dazwischen (aufrichtend,
//     Bildschirm im Überblenden, Glocke noch zu); je Bild mitgeschrieben: die Glocke öffnet erst, wenn das Telefon fast
//     gerade steht, Telefon und Feld der Glocke verdecken nie die Textspalte (am Handy: stehen unter dem Text); danach
//     gerade, Schichtliste, Feld sichtbar (Dauer 2,2–2,6 s); am Rechner klebt die Bühne in der kurzen Strecke unter der
//     Kopfleiste und löst sich dahinter mit der Endlage; zwischen den Schwellen (30 %) bleibt alles, wie es ist; fast
//     ganz unter dem Fensterrand (5 %) läuft es rückwärts in die Ausgangslage und beim nächsten Hinscrollen erneut ab;
//     Sprung weit darüber bzw. darunter: gleich in Ausgangs- bzw. Endlage, nichts läuft; Laden mitten auf der Seite
//     (Sprungmarke #finanzen, Neuladen in Kapitel 8 – unterhalb des Telefons): sofort in der Endlage, nichts läuft;
//     Sprungmarke #unterwegs: steht der Raum dort zur Hälfte im Fenster, wartet es in der Ausgangslage und läuft kurz
//     nach dem Laden ab (sonst – kleine Fenster, der Text füllt sie – bleibt es gedreht, nichts läuft)
//   - Bewegung beim Scrollen (seit Bau 2) an mehreren Stellen jeder Zeitleiste, berechnet wie in site.css (cover, die
//     Kopfleiste abgezogen): Aussage: Wörter hellen nacheinander auf; Metall-„13“: neigt sich zwischen Ein- und Auslaufen;
//       an jeder Stelle kein seitliches Scrollen, an den Zwischenstufen kein Text außerhalb von Fenster oder Kasten
//   - „Bewegung reduzieren“: Endlage überall, keine Animation an den Bühnen, Strecken eingeklappt (kein leerer Weg)
// Dazu einmal je Browser: ohne JavaScript (Endlage, Strecken eingeklappt; Kapitel 4 ohne Reiter, alle 13 Felder
// sichtbar) und das Umschalten zur Laufzeit – „Bewegung anhalten“ an fünf Stellen (Explosion mitten im Weg, Kapitel 4,
// Telefon mitten im Weg, Kapitel 8, Fußzeile) und wieder fortsetzen, „Bewegung reduzieren“ an und aus: Die Leseposition
// springt nicht (Anker höchstens 2 px versetzt), die Strecken klappen ein bzw. auf; geklickt wird der Schalter in der
// Fußzeile, und alle Schalter (seit 29.11.2026 auch der im Menü) zeigen danach denselben Zustand (aria-pressed, Text).
// Dazu je Browser die Reiter in Kapitel 4 (seit 28.11.2026, „Nahaufnahme“) in 320, 390 und 1440 px: 13 Reiter und 13
// Felder, ARIA (tablist/tab/tabpanel, aria-controls ↔ aria-labelledby, Überschrift = Name des Reiters, aria-orientation
// je Breite), genau ein gewählter Reiter mit tabindex 0 und genau sein Feld sichtbar (die übrigen unsichtbar und inert);
// jeder der 13 Bereiche per Klick gewählt: kein seitliches Scrollen, kein Text außerhalb von Fenster oder Kasten;
// Tastatur: Pfeiltasten (mit Umlauf), Pos1/Ende, sichtbarer Fokus, Tab vom Reiter ins Feld und zurück; mit Bewegung
// blendet das Feld über, mit „Bewegung reduzieren“ und mit „Bewegung anhalten“ wechselt es sofort (keine Übergänge).
// Dazu ohne Browser: kein style= im HTML, Größe der Skripte und der Stildatei im Paket (bereinigt wie von
// tools/paket.mjs, roh und gepackt) – über dem Ziel ist ein Fehler.
//   node tools/b4-pruefen.mjs            alle Fälle (dauert einige Minuten)
//   node tools/b4-pruefen.mjs schnell    nur 390 und 1440 px
// Playwright kommt aus dem Hauptordner des Repositories (VF_APP_DIR, Standard: ein Ordner höher).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { bereinigeCss, bereinigeJs } from "./paket.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const schnell = process.argv.includes("schnell");
const APP_DIR = process.env.VF_APP_DIR ?? path.resolve(root, "..");
const pw = createRequire(path.join(APP_DIR, "package.json"))("playwright");
let fehler = 0;
const melde = (ok, text) => {
  console.log(`${ok ? "ok  " : "FEHL"} ${text}`);
  if (!ok) fehler++;
};

// --- ohne Browser ---
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
melde(!/\sstyle="/.test(html), "index.html ohne style=-Attribute");
// Ziele für das, was auf den Webspace kommt (bereinigt) und was übertragen wird (gzip, wie mod_deflate)
// Skripte im Paket seit 22.10.2026 80 statt 72 KB (damals mit Kamerafahrt und Lichtfluss); gezählt werden alle Skripte in
// assets/js/
const ZIEL = { jsPaket: 80, jsGzip: 26, cssPaket: 215, cssGzip: 45 };
const kb = (n) => n / 1024;
const jsQuellen = fs
  .readdirSync(path.join(root, "assets/js"))
  .filter((f) => f.endsWith(".js"))
  .sort()
  .map((f) => [f, fs.readFileSync(path.join(root, "assets/js", f), "utf8")]);
const jsPaket = jsQuellen.map(([f, t]) => bereinigeJs(t, f));
const jsRoh = jsQuellen.reduce((a, [, t]) => a + Buffer.byteLength(t), 0);
const jsBer = jsPaket.reduce((a, t) => a + Buffer.byteLength(t), 0);
const jsGz = jsPaket.reduce((a, t) => a + zlib.gzipSync(t).length, 0);
console.log(`     Skripte: ${kb(jsRoh).toFixed(1)} KB Quelltext, im Paket ${kb(jsBer).toFixed(1)} KB, gepackt ${kb(jsGz).toFixed(1)} KB (Ziel ≤ ${ZIEL.jsPaket} / ${ZIEL.jsGzip} KB)`);
melde(kb(jsBer) <= ZIEL.jsPaket && kb(jsGz) <= ZIEL.jsGzip, "Größe der Skripte im Paket");
const css = fs.readFileSync(path.join(root, "assets/css/site.css"), "utf8");
const cssPaket = bereinigeCss(css, "site.css");
const cssGz = zlib.gzipSync(cssPaket).length;
console.log(`     Stildatei: ${kb(css.length).toFixed(0)} KB Quelltext, im Paket ${kb(cssPaket.length).toFixed(0)} KB, gepackt ${kb(cssGz).toFixed(0)} KB (Ziel ≤ ${ZIEL.cssPaket} / ${ZIEL.cssGzip} KB)`);
melde(kb(cssPaket.length) <= ZIEL.cssPaket && kb(cssGz) <= ZIEL.cssGzip, "Größe der Stildatei im Paket");

// Text, der aus dem Fenster oder aus einem abschneidenden Kasten läuft (im Browser ausgeführt): je Textstück die Zeilen
// (Range.getClientRects) gegen das Fenster und gegen den nächsten Vorfahren mit overflow ≠ visible – so fällt auch ein
// Wort auf, das html/body (overflow-x: clip) still abschneiden. Unsichtbares (Deckkraft 0, aria-hidden, sr-only) zählt nicht.
function textUeberlauf() {
  const aus = [];
  const vw = document.documentElement.clientWidth;
  const sichtbar = (el) => (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true);
  const kanten = new Map();
  const schneider = (el) => {
    if (kanten.has(el)) return kanten.get(el);
    let e = el.parentElement;
    while (e && e !== document.body && e !== document.documentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowX !== "visible") break;
      e = e.parentElement;
    }
    const r = e && e !== document.body && e !== document.documentElement ? e.getBoundingClientRect() : null;
    kanten.set(el, r);
    return r;
  };
  const gang = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const gemeldet = new Set();
  for (let t = gang.nextNode(); t; t = gang.nextNode()) {
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || el.closest('[aria-hidden="true"], .sr-only, [hidden], .menue, .notify-trap, svg, script, style') || !sichtbar(el)) continue;
    if (el.getBoundingClientRect().width <= 1) continue; // nur für Screenreader (1 px breit, ausgeschnitten)
    const range = document.createRange();
    range.selectNodeContents(t);
    const kasten = schneider(el);
    for (const r of range.getClientRects()) {
      if (!r.width) continue;
      const name = `„${t.textContent.trim().slice(0, 28)}“`;
      let fehler = "";
      if (r.right > vw + 1 || r.left < -1) fehler = `außerhalb des Fensters (${Math.round(r.left)}–${Math.round(r.right)} von ${vw})`;
      else if (kasten && (r.right > kasten.right + 1 || r.left < kasten.left - 1)) fehler = `abgeschnitten (${Math.round(r.left)}–${Math.round(r.right)}, Kasten ${Math.round(kasten.left)}–${Math.round(kasten.right)})`;
      if (fehler && !gemeldet.has(name)) {
        gemeldet.add(name);
        aus.push(`${name} ${fehler}`);
      }
    }
  }
  return aus;
}

// Zustand der Bühnen (im Browser ausgeführt): Deckkraft und Abweichung der Matrix von „gerade“ (größter Betrag der
// Differenz zur Einheitsmatrix, ohne Verschiebung), Lage der Bühnen, Deckkraft der Wörter, Matrix der Metall-„13“.
// Der Stapel der Explosion darf unter 900 px (seit 29.11.2026) in der Endlage gleichmäßig in der Ebene skaliert sein
// (--ex-ke, der Laptop rückt dort per scale an seinen Platz): gemessen wird dann gegen diesen Maßstab (frontal, ohne
// Drehung und Scherung, Tiefe 1), ein Maßstab außerhalb 0,8–1,6 zählt als Abweichung; ab 900 px muss er 1 sein.
function zustand() {
  const q = (s) => document.querySelector(s);
  const op = (s) => (q(s) ? Number(getComputedStyle(q(s)).opacity) : null);
  const abw = (s) => {
    const t = q(s) ? getComputedStyle(q(s)).transform : "none";
    if (t === "none") return 0;
    const m = new DOMMatrixReadOnly(t);
    return Math.max(...[m.m11 - 1, m.m12, m.m13, m.m14, m.m21, m.m22 - 1, m.m23, m.m24, m.m31, m.m32, m.m33 - 1, m.m34].map(Math.abs));
  };
  const top = (s) => (q(s) ? q(s).getBoundingClientRect().top : null);
  const breit = innerWidth >= 900;
  const abwStapel = () => {
    const t = getComputedStyle(q(".ex-stapel")).transform;
    if (t === "none") return 0;
    const m = new DOMMatrixReadOnly(t);
    const k = breit ? 1 : m.m11;
    const ausser = k < 0.8 || k > 1.6 ? Math.abs(k - 1) : 0;
    return Math.max(ausser, ...[m.m11 - k, m.m12, m.m13, m.m14, m.m21, m.m22 - k, m.m23, m.m24, m.m31, m.m32, m.m33 - 1, m.m34].map(Math.abs));
  };
  const anims = (s) => [...document.querySelectorAll(s)].reduce((n, e) => n + e.getAnimations({ subtree: true }).filter((a) => "animationName" in a).length, 0);
  return {
    stapel: abwStapel(),
    marken: op(breit ? ".ex-marken" : ".ex-legende"),
    kopfB: op(".ex-kopf-b"),
    rechner: op(".rechner"),
    ebene: op(".ex-e3 .ex-bild"),
    buehne: top(".ex-buehne"),
    telefon: abw(".telefon"),
    bildB: op(".telefon-bild-b"),
    glocke: op(".glockenfeld"),
    tfBuehne: top(".tf-buehne"),
    // Lage von Telefon und Feld der Glocke (mit Drehung) gegenüber der Textspalte
    tel: (() => {
      const r = q(".telefon").getBoundingClientRect();
      const g = q(".glockenfeld").getBoundingClientRect();
      const t = q(".tf-text").getBoundingClientRect();
      return { links: Math.min(r.left, Number(getComputedStyle(q(".glockenfeld")).opacity) > 0.01 ? g.left : Infinity), oben: r.top, textRechts: t.right, textUnten: t.bottom };
    })(),
    worte: [...document.querySelectorAll(".aw")].map((e) => Number(getComputedStyle(e).opacity)),
    metall: getComputedStyle(q(".metall-13 .metall-koerper")).transform,
    exWeg: q(".ex-strecke").offsetHeight - q(".ex-buehne").offsetHeight,
    tfWeg: q(".tf-strecke").offsetHeight - q(".tf-buehne").offsetHeight,
    anims: anims(".k01, .k02, .k06, .metall"),
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  };
}

// Scrollstand zum Fortschritt p einer Zeitleiste (wie site.css: Kopfleiste 52 px abgezogen; gepinnt = contain, sonst cover)
function stelle([sel, art, p]) {
  const el = document.querySelector(sel);
  const r = el.getBoundingClientRect();
  const top = r.top + scrollY;
  const k = 52;
  const H = innerHeight;
  let [a, e] = art === "contain" ? [top - k, top + r.height - H] : [top - H, top + r.height - k];
  if (art === "contain" && r.height < H - k) [a, e] = [e, a];
  return Math.round(a + p * (e - a));
}

// Endlage (bei „Bewegung reduzieren“, „Bewegung anhalten“ und ohne JavaScript): Liste der Abweichungen
function endlageFehler(z) {
  const f = [];
  if (z.stapel > 0.002 || z.kopfB < 0.98 || z.rechner < 0.98 || z.ebene > 0.02 || z.marken > 0.02) f.push(`Explosion nicht zusammengesetzt (${JSON.stringify({ stapel: z.stapel, kopfB: z.kopfB, rechner: z.rechner, ebene: z.ebene, marken: z.marken })})`);
  if (z.telefon > 0.002 || z.bildB < 0.98 || z.glocke < 0.98) f.push(`Telefon nicht in der Endlage (${JSON.stringify({ telefon: z.telefon, bildB: z.bildB, glocke: z.glocke })})`);
  if (Math.min(...z.worte) < 0.98) f.push("Aussage nicht hell");
  if (z.exWeg > 1 || z.tfWeg > 1) f.push(`Strecken nicht eingeklappt (Explosion +${z.exWeg} px, Telefon +${z.tfWeg} px)`);
  if (z.anims) f.push(`${z.anims} Animationen an den Bühnen`);
  return f;
}

// Neue Seite mit denselben Bedingungen wie in der Matrix (CSP-Meldungen, ohne scroll-driven nachgestellt)
async function neueSeite(browser, ohneSd, kontext) {
  const ctx = await browser.newContext(kontext);
  const page = await ctx.newPage();
  const meldungen = [];
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type())) meldungen.push(m.text());
  });
  page.on("pageerror", (e) => meldungen.push(`Skriptfehler: ${e.message}`));
  if (ohneSd) await ohneScrollDriven(page);
  await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`)));
  return { ctx, page, meldungen };
}

async function ohneScrollDriven(page) {
  await page.route("**/assets/css/site.css*", async (route) => {
    const r = await route.fetch();
    route.fulfill({ response: r, body: (await r.text()).replaceAll("animation-timeline: view()", "animation-timeline: gibt-es-nicht()") });
  });
  await page.addInitScript(() => {
    const echt = CSS.supports.bind(CSS);
    CSS.supports = (...a) => (String(a.join(" ")).includes("animation-timeline") ? false : echt(...a));
  });
}

const dreiBilder = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));

// Bewegung an Stellen der Zeitleisten (mit Bewegung): Liste der Abweichungen
async function bewegungPruefen(page, w) {
  const f = [];
  const breit = w >= 900;
  const an = async (sel, art, p, ueberlauf = false) => {
    await page.evaluate((y) => window.scrollTo(0, y), await page.evaluate(stelle, [sel, art, p]));
    await dreiBilder(page);
    await page.waitForTimeout(60);
    const z = await page.evaluate(zustand);
    if (z.sw > z.cw) f.push(`${sel} bei ${Math.round(p * 100)} %: seitliches Scrollen (${z.sw} > ${z.cw})`);
    if (ueberlauf) {
      const u = await page.evaluate(textUeberlauf);
      if (u.length) f.push(`${sel} bei ${Math.round(p * 100)} %: Text läuft über: ${u.slice(0, 3).join("; ")}`);
    }
    return z;
  };
  // Explosion (auf der Zeit; Laden mitten auf der Seite am Ende dieser Prüfung)
  await explosionPruefen(page, f);
  let z;
  // Telefon (auf der Zeit)
  await telefonPruefen(page, f, breit);
  // Aussage
  z = await an("[data-aussage]", "cover", 0.05);
  if (!(z.worte[0] < 0.3 && z.worte.at(-1) < 0.3)) f.push(`Aussage am Anfang nicht dunkel (${z.worte[0]}, ${z.worte.at(-1)})`);
  z = await an("[data-aussage]", "cover", 0.3, true);
  if (!(z.worte[0] > 0.98 && z.worte.at(-1) < 0.3)) f.push(`Aussage hellt nicht nacheinander auf (erstes Wort ${z.worte[0]}, letztes ${z.worte.at(-1)})`);
  z = await an("[data-aussage]", "cover", 0.6);
  if (Math.min(...z.worte) < 0.98) f.push(`Aussage am Ende nicht hell (${Math.min(...z.worte)})`);
  // Metall-„13“: Neigung zwischen Ein- und Auslaufen
  const m0 = (await an(".metall-13", "cover", 0.2)).metall;
  const m1 = (await an(".metall-13", "cover", 0.8)).metall;
  const a = new DOMMatrixReadOnlyLite(m0);
  const b = new DOMMatrixReadOnlyLite(m1);
  if (a.abstand(b) < 0.02) f.push(`Metall-„13“ neigt sich nicht (${m0} / ${m1})`);
  await mittenLaden(page, f);
  return f;
}

// Zustand der Animationen der Explosion: Anzahl, wie viele laufen, je Animation der Stand im Sinne des Zusammenbaus
// (0 zerlegt … Dauer zusammengesetzt) und die Richtung (rückwärts läuft sie mit direction: reverse), Dauer
function exAnimationen() {
  const a = document.querySelector("[data-explosion]").getAnimations({ subtree: true }).filter((x) => "animationName" in x);
  const d = a.length ? a[0].effect.getComputedTiming().endTime : 0;
  const rueck = (x) => x.effect.getTiming().direction === "reverse" || x.playbackRate < 0;
  return { n: a.length, laeuft: a.filter((x) => x.playState === "running").length, t: a.map((x) => (rueck(x) ? d - x.currentTime : x.currentTime)), r: a.map((x) => (rueck(x) ? -1 : 1)), d };
}
// warten, bis an der Explosion nichts mehr läuft (höchstens 4 s)
async function exWarten(page, max = 4000) {
  const t0 = Date.now();
  let s = await page.evaluate(exAnimationen);
  while (s.laeuft && Date.now() - t0 < max) {
    await page.waitForTimeout(80);
    s = await page.evaluate(exAnimationen);
  }
  return s;
}
const zerlegt = (z) => z.stapel > 0.3 && z.marken > 0.95 && z.kopfB < 0.05 && z.rechner < 0.05 && z.ebene > 0.9;
const zusammen = (z) => z.stapel < 0.002 && z.rechner > 0.98 && z.kopfB > 0.98 && z.ebene < 0.02 && z.marken < 0.02;
const kurz = (z) => JSON.stringify({ stapel: +z.stapel.toFixed(3), marken: +z.marken.toFixed(2), kopfB: +z.kopfB.toFixed(2), rechner: +z.rechner.toFixed(2), ebene: +z.ebene.toFixed(2) });

// Explosion, selbstlaufend: oben zerlegt → kleines Scrollen → läuft von selbst → zusammengesetzt → gelöst → oben
// rückwärts → zerlegt; Richtungswechsel mitten im Ablauf
async function explosionPruefen(page, f) {
  const kopf = 52;
  const nah = (a, b, t = 1.5) => a !== null && Math.abs(a - b) <= t;
  const hin = async (y, warten, ueberlauf, wo) => {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    if (warten) await page.waitForTimeout(warten);
    await dreiBilder(page);
    const z = await page.evaluate(zustand);
    if (z.sw > z.cw) f.push(`Explosion ${wo}: seitliches Scrollen (${z.sw} > ${z.cw})`);
    if (ueberlauf) {
      const u = await page.evaluate(textUeberlauf);
      if (u.length) f.push(`Explosion ${wo}: Text läuft über: ${u.slice(0, 3).join("; ")}`);
    }
    return z;
  };
  const gleichschritt = (s) => Math.max(...s.t) - Math.min(...s.t) <= 2 && new Set(s.r).size === 1;
  await hin(0, 0, false, "oben");
  await exWarten(page);
  let z = await hin(0, 0, true, "oben");
  if (!zerlegt(z)) f.push(`Explosion oben nicht zerlegt (${kurz(z)})`);
  const start = z.stapel;
  // kleines Stück scrollen: der Zusammenbau läuft von selbst
  z = await hin(60, 1000, true, "nach 1 s");
  let s = await page.evaluate(exAnimationen);
  if (!(s.laeuft === s.n && s.n > 30 && s.t[0] > 700 && s.t[0] < 1700 && s.r[0] === 1)) f.push(`Explosion läuft nach kleinem Scrollen nicht von selbst (${s.laeuft}/${s.n} laufen, Zeit ${Math.round(s.t[0])} ms, Richtung ${s.r[0]})`);
  if (!gleichschritt(s)) f.push(`Explosion nicht im Gleichschritt (Zeiten ${Math.round(Math.min(...s.t))}–${Math.round(Math.max(...s.t))} ms)`);
  if (!(z.marken < 0.02 && z.stapel > 0.02 && z.stapel < start - 0.05)) f.push(`Explosion nach 1 s nicht dazwischen (${kurz(z)})`);
  if (!nah(z.buehne, kopf)) f.push(`Bühne der Explosion klebt nicht unter der Kopfleiste (oben ${z.buehne})`);
  s = await exWarten(page);
  z = await hin(60, 0, true, "am Ende");
  if (s.laeuft || !zusammen(z)) f.push(`Explosion am Ende nicht zusammengesetzt (${kurz(z)}, laufen noch ${s.laeuft})`);
  if (!nah(z.buehne, kopf)) f.push(`Bühne der Explosion am Ende nicht unter der Kopfleiste (oben ${z.buehne})`);
  if (s.d < 2400 || s.d > 2800) f.push(`Dauer der Explosion ${s.d} ms (erwartet 2,4–2,8 s)`);
  // hinter die kurze Strecke: gelöst, Endlage bleibt
  const y125 = await page.evaluate(stelle, ["[data-explosion]", "contain", 1.25]);
  z = await hin(y125, 80, false, "gelöst");
  if (!(z.buehne < kopf - 20 && zusammen(z))) f.push(`Explosion danach nicht gelöst oder nicht in der Endlage (oben ${z.buehne}, ${kurz(z)})`);
  // zurück ganz nach oben: läuft rückwärts auseinander
  z = await hin(0, 1000, true, "rückwärts nach 1 s");
  s = await page.evaluate(exAnimationen);
  if (!(s.laeuft === s.n && s.r[0] === -1 && s.t[0] > 800 && s.t[0] < 1700)) f.push(`Explosion läuft oben nicht rückwärts (${s.laeuft}/${s.n} laufen, Zeit ${Math.round(s.t[0])} ms, Richtung ${s.r[0]})`);
  if (!(z.kopfB < 0.05 && z.stapel > 0.004 && z.stapel < start - 0.05)) f.push(`Explosion rückwärts nach 1 s nicht dazwischen (${kurz(z)})`);
  await exWarten(page);
  z = await hin(0, 0, true, "oben (wieder)");
  if (!zerlegt(z)) f.push(`Explosion oben nicht wieder zerlegt (${kurz(z)})`);
  // Richtungswechsel mitten im Ablauf: je Bild die Zeit der Animation – sie kehrt um, ohne Sprung und ohne Neustart
  await page.evaluate((y) => window.scrollTo(0, y), 60);
  await page.waitForTimeout(800);
  const spur = await page.evaluate(
    () =>
      new Promise((fertig) => {
        const a = document.querySelector(".ex-stapel").getAnimations()[0];
        const d = a.effect.getComputedTiming().endTime;
        const werte = [];
        const t0 = performance.now();
        let gewechselt = false;
        const bild = (t) => {
          const rueck = a.effect.getTiming().direction === "reverse" || a.playbackRate < 0;
          werte.push([t, rueck ? d - a.currentTime : a.currentTime, rueck ? -1 : 1]);
          if (!gewechselt && performance.now() - t0 > 150) {
            gewechselt = true;
            window.scrollTo(0, 0);
          }
          if (performance.now() - t0 < 700) requestAnimationFrame(bild);
          else fertig(werte);
        };
        requestAnimationFrame(bild);
      }),
  );
  const schritte = spur.slice(1).map(([t, ct], i) => ({ dt: t - spur[i][0], dct: ct - spur[i][1] }));
  const groesster = Math.max(...schritte.map((x) => Math.abs(x.dct) - x.dt));
  const vor = spur.filter(([, , r]) => r === 1).length;
  const zurueck = spur.filter(([, , r]) => r === -1).length;
  const tUm = Math.max(...spur.map(([, ct]) => ct));
  if (!(vor >= 3 && zurueck >= 3)) f.push(`Richtungswechsel: keine Umkehr (${vor} Bilder vorwärts, ${zurueck} rückwärts)`);
  if (groesster > 2 * 16.7) f.push(`Richtungswechsel mit Sprung (Zeitschritt bis ${Math.round(groesster)} ms über dem Bildabstand)`);
  if (!(tUm > 600 && tUm < 1400 && spur.at(-1)[1] < tUm - 200)) f.push(`Richtungswechsel nicht vom aktuellen Stand (Umkehr bei ${Math.round(tUm)} ms, zuletzt ${Math.round(spur.at(-1)[1])} ms)`);
  s = await exWarten(page);
  z = await hin(0, 0, false, "nach dem Richtungswechsel");
  if (s.laeuft || !zerlegt(z)) f.push(`Explosion nach dem Richtungswechsel nicht wieder zerlegt (${kurz(z)})`);
  return z;
}

// Zustand der Animationen des Telefons (wie exAnimationen): Anzahl, wie viele laufen, je Animation der Stand im Sinne des
// Hinlaufs (0 gedreht … Dauer gerade), Richtung, Dauer
function tfAnimationen() {
  const a = document.querySelector("[data-telefon]").getAnimations({ subtree: true }).filter((x) => "animationName" in x);
  const d = a.length ? a[0].effect.getComputedTiming().endTime : 0;
  const rueck = (x) => x.effect.getTiming().direction === "reverse" || x.playbackRate < 0;
  return { n: a.length, laeuft: a.filter((x) => x.playState === "running").length, t: a.map((x) => (rueck(x) ? d - x.currentTime : x.currentTime)), r: a.map((x) => (rueck(x) ? -1 : 1)), d };
}
// warten, bis am Telefon nichts mehr läuft (höchstens 4 s)
async function tfWarten(page, max = 4000) {
  const t0 = Date.now();
  let s = await page.evaluate(tfAnimationen);
  while (s.laeuft && Date.now() - t0 < max) {
    await page.waitForTimeout(80);
    s = await page.evaluate(tfAnimationen);
  }
  return s;
}
// Scrollstand, bei dem der Raum des Telefons (.tf-raum) um den Anteil seiner Höhe über dem unteren Fensterrand steht –
// gerechnet mit der ungepinnten Bühne (oben in der Strecke), wie bewegung.js
function tfStelle(anteil) {
  const s = document.querySelector("[data-telefon]");
  const b = s.firstElementChild.getBoundingClientRect();
  const r = s.querySelector(".tf-raum").getBoundingClientRect();
  return Math.round(s.getBoundingClientRect().top + scrollY + r.top - b.top + anteil * r.height - innerHeight);
}

// Telefon, selbstlaufend: vor der Schwelle gedreht → über die Schwelle → läuft von selbst (je Bild mitgeschrieben) →
// gerade → (Rechner) gepinnt und gelöst → Hysterese → rückwärts → erneut → Sprünge
async function telefonPruefen(page, f, breit) {
  const kopf = 52;
  const nah = (a, b, t = 1.5) => a !== null && Math.abs(a - b) <= t;
  const hin = async (y, warten, ueberlauf, wo) => {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    if (warten) await page.waitForTimeout(warten);
    await dreiBilder(page);
    const z = await page.evaluate(zustand);
    if (z.sw > z.cw) f.push(`Telefon ${wo}: seitliches Scrollen (${z.sw} > ${z.cw})`);
    if (ueberlauf) {
      const u = await page.evaluate(textUeberlauf);
      if (u.length) f.push(`Telefon ${wo}: Text läuft über: ${u.slice(0, 3).join("; ")}`);
    }
    return z;
  };
  // Text nie vom Telefon verdeckt: am Rechner bleibt es rechts der Textspalte, am Handy unter dem Text
  const verdeckt = (tel, wo) => {
    if (breit ? tel.links < tel.textRechts - 1 : tel.oben < tel.textUnten - 1) f.push(`Telefon verdeckt ${wo} den Text (${JSON.stringify(tel)})`);
  };
  const gedreht = (z) => z.telefon > (breit ? 0.2 : 0.05) && z.bildB < 0.02 && z.glocke < 0.02;
  const gerade = (z) => z.telefon < 0.002 && z.bildB > 0.98 && z.glocke > 0.98;
  const kurzT = (z) => JSON.stringify({ telefon: +z.telefon.toFixed(3), bildB: +z.bildB.toFixed(2), glocke: +z.glocke.toFixed(2) });
  const gleichschritt = (s) => s.n === 3 && Math.max(...s.t) - Math.min(...s.t) <= 2 && new Set(s.r).size === 1;
  const stelle40 = await page.evaluate(tfStelle, 0.4);
  // vor der Schwelle: Ausgangslage, nichts läuft
  let z = await hin(stelle40, 300, true, "vor der Schwelle");
  let s = await page.evaluate(tfAnimationen);
  if (s.n !== 3 || s.laeuft || !gedreht(z)) f.push(`Telefon vor der Schwelle nicht in der Ausgangslage (${kurzT(z)}, ${s.laeuft}/${s.n} laufen)`);
  verdeckt(z.tel, "am Anfang");
  const start = z.telefon;
  // über die Schwelle: läuft von selbst. Im Browser je Bild mitschreiben (Abweichung von gerade, Deckkraft von Glocke und
  // Bildschirm B, Lage gegenüber der Textspalte) und nach 0,7 s den Stand der Animationen festhalten
  const spur = await page.evaluate(
    (y) =>
      new Promise((fertig) => {
        const q = (sel) => document.querySelector(sel);
        // wie tfAnimationen (die Content-Security-Policy erlaubt hier kein eval)
        const animStand = () => {
          const a = q("[data-telefon]").getAnimations({ subtree: true }).filter((x) => "animationName" in x);
          const d = a.length ? a[0].effect.getComputedTiming().endTime : 0;
          const rueck = (x) => x.effect.getTiming().direction === "reverse" || x.playbackRate < 0;
          return { n: a.length, laeuft: a.filter((x) => x.playState === "running").length, t: a.map((x) => (rueck(x) ? d - x.currentTime : x.currentTime)), r: a.map((x) => (rueck(x) ? -1 : 1)), d };
        };
        const abw = () => {
          const t = getComputedStyle(q(".telefon")).transform;
          if (t === "none") return 0;
          const m = new DOMMatrixReadOnly(t);
          return Math.max(...[m.m11 - 1, m.m12, m.m13, m.m14, m.m21, m.m22 - 1, m.m23, m.m24, m.m31, m.m32, m.m33 - 1, m.m34].map(Math.abs));
        };
        const lage = () => {
          const r = q(".telefon").getBoundingClientRect();
          const g = q(".glockenfeld").getBoundingClientRect();
          const t = q(".tf-text").getBoundingClientRect();
          return { links: Math.min(r.left, Number(getComputedStyle(q(".glockenfeld")).opacity) > 0.01 ? g.left : Infinity), oben: r.top, textRechts: t.right, textUnten: t.bottom };
        };
        const bilder = [];
        let mitte = null;
        window.scrollTo(0, y);
        const t0 = performance.now();
        const bild = () => {
          const t = performance.now() - t0;
          const z = { t, telefon: abw(), glocke: Number(getComputedStyle(q(".glockenfeld")).opacity), bildB: Number(getComputedStyle(q(".telefon-bild-b")).opacity), tel: lage() };
          bilder.push(z);
          if (!mitte && t >= 700) mitte = { z, s: animStand() };
          if (t < 3000) requestAnimationFrame(bild);
          else fertig({ bilder, mitte });
        };
        requestAnimationFrame(bild);
      }),
    await page.evaluate(tfStelle, 0.6),
  );
  const { mitte } = spur;
  s = mitte.s;
  if (!(s.laeuft === s.n && gleichschritt(s) && s.r[0] === 1 && s.t[0] > 550 && s.t[0] < 1100)) f.push(`Telefon läuft über der Schwelle nicht von selbst bzw. nicht im Gleichschritt (${s.laeuft}/${s.n} laufen, Zeiten ${s.t.map(Math.round).join("/")} ms, Richtung ${s.r[0]})`);
  if (!(mitte.z.telefon > 0.002 && mitte.z.telefon < start * 0.5 && mitte.z.bildB > 0.02 && mitte.z.bildB < 0.98 && mitte.z.glocke < 0.02)) f.push(`Telefon nach 0,7 s nicht dazwischen (${kurzT(mitte.z)}, Anfang ${start.toFixed(3)})`);
  const auf = spur.bilder.find((b) => b.glocke > 0.01);
  if (!auf || auf.telefon > 0.02 || auf.t < 1100) f.push(`Feld der Glocke öffnet, bevor das Telefon gerade steht (${auf ? `nach ${Math.round(auf.t)} ms bei Abweichung ${auf.telefon.toFixed(3)}` : "gar nicht"})`);
  for (const b of spur.bilder) verdeckt(b.tel, `nach ${Math.round(b.t)} ms`);
  s = await tfWarten(page);
  z = await hin(await page.evaluate(tfStelle, 0.6), 0, true, "am Ende");
  if (s.laeuft || !gerade(z)) f.push(`Telefon am Ende nicht gerade (${kurzT(z)}, laufen noch ${s.laeuft})`);
  if (s.d < 2200 || s.d > 2600) f.push(`Dauer des Telefons ${s.d} ms (erwartet 2,2–2,6 s)`);
  verdeckt(z.tel, "am Ende");
  if (breit) {
    // kurze Strecke: Bühne klebt unter der Kopfleiste, dahinter gelöst – die Endlage bleibt
    z = await hin(await page.evaluate(stelle, ["[data-telefon]", "contain", 0.5]), 80, true, "gepinnt");
    if (!nah(z.tfBuehne, kopf)) f.push(`Bühne des Telefons klebt nicht unter der Kopfleiste (oben ${z.tfBuehne})`);
    if (!gerade(z)) f.push(`Telefon gepinnt nicht in der Endlage (${kurzT(z)})`);
    z = await hin(await page.evaluate(stelle, ["[data-telefon]", "contain", 1.25]), 80, false, "gelöst");
    s = await page.evaluate(tfAnimationen);
    if (!(z.tfBuehne < kopf - 20 && gerade(z) && !s.laeuft)) f.push(`Telefon danach nicht gelöst oder nicht in der Endlage (oben ${z.tfBuehne}, ${kurzT(z)})`);
  }
  // zwischen den Schwellen: alles bleibt, wie es ist
  z = await hin(await page.evaluate(tfStelle, 0.3), 300, false, "zwischen den Schwellen");
  s = await page.evaluate(tfAnimationen);
  if (s.laeuft || !gerade(z)) f.push(`Telefon zwischen den Schwellen nicht ruhig in der Endlage (${kurzT(z)}, ${s.laeuft} laufen)`);
  // fast ganz unter dem Fensterrand: läuft rückwärts in die Ausgangslage
  z = await hin(await page.evaluate(tfStelle, 0.05), 600, false, "rückwärts");
  s = await page.evaluate(tfAnimationen);
  if (!(s.laeuft === s.n && s.n === 3 && s.r[0] === -1 && s.t[0] > 1400 && s.t[0] < 2100)) f.push(`Telefon läuft unten nicht rückwärts (${s.laeuft}/${s.n} laufen, Stand ${Math.round(s.t[0])} ms, Richtung ${s.r[0]})`);
  s = await tfWarten(page);
  z = await hin(await page.evaluate(tfStelle, 0.05), 0, false, "rückwärts am Ende");
  if (s.laeuft || !gedreht(z)) f.push(`Telefon nach dem Rückwärtslauf nicht in der Ausgangslage (${kurzT(z)})`);
  // erneut hin: läuft wieder ab
  z = await hin(await page.evaluate(tfStelle, 0.6), 400, false, "erneut");
  s = await page.evaluate(tfAnimationen);
  if (!(s.laeuft === s.n && s.r[0] === 1)) f.push(`Telefon läuft beim nächsten Hinscrollen nicht erneut ab (${s.laeuft}/${s.n} laufen, Richtung ${s.r[0]})`);
  s = await tfWarten(page);
  z = await hin(await page.evaluate(tfStelle, 0.6), 0, false, "erneut am Ende");
  if (s.laeuft || !gerade(z)) f.push(`Telefon nach dem erneuten Ablauf nicht gerade (${kurzT(z)})`);
  // Sprünge: weit darüber → gleich gedreht, weit darunter (Kapitel 8) → gleich gerade, nichts läuft
  z = await hin(await page.evaluate(tfStelle, -1.5), 0, false, "Sprung darüber");
  s = await page.evaluate(tfAnimationen);
  if (s.laeuft || !gedreht(z)) f.push(`Telefon nach Sprung weit darüber nicht gleich in der Ausgangslage (${kurzT(z)}, ${s.laeuft} laufen)`);
  z = await hin(await page.evaluate(() => Math.round(document.querySelector(".k08").getBoundingClientRect().top + scrollY)), 0, false, "Sprung darunter");
  s = await page.evaluate(tfAnimationen);
  if (s.laeuft || !gerade(z)) f.push(`Telefon nach Sprung weit darunter nicht gleich in der Endlage (${kurzT(z)}, ${s.laeuft} laufen)`);
}

// Laden mitten auf der Seite (Sprungmarke, Neuladen mit wiederhergestellter Leseposition): Explosion sofort
// zusammengesetzt, ohne Ablauf. Telefon: liegt es darunter (#funktionen, Kapitel 4), gedreht; liegt die Leseposition
// darunter (#finanzen, Kapitel 8), sofort gerade – je ohne Ablauf; steht es beim Laden im Fenster (#unterwegs), wartet es
// gedreht und läuft kurz nach dem Laden ab. Danach wieder die Startseite oben.
async function mittenLaden(page, f) {
  const neuladen = (sel) => async () => {
    await page.goto(URL0, { waitUntil: "load" });
    await page.evaluate((s) => window.scrollTo(0, Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY)), sel);
    await page.waitForTimeout(600); // WebKit merkt sich die Leseposition erst nach einer Weile (150 ms: noch nicht)
    await page.reload({ waitUntil: "load" });
  };
  // wirklich laden (von der Startseite aus wäre es nur ein Sprung im selben Dokument)
  const sprungLaden = async (marke) => {
    await page.goto("about:blank");
    await page.goto(URL0 + marke, { waitUntil: "load" });
  };
  const gedreht = (z) => z.telefon > 0.05 && z.bildB < 0.02 && z.glocke < 0.02;
  const gerade = (z) => z.telefon < 0.002 && z.bildB > 0.98 && z.glocke > 0.98;
  const kurzT = (z) => JSON.stringify({ telefon: +z.telefon.toFixed(3), bildB: +z.bildB.toFixed(2), glocke: +z.glocke.toFixed(2) });
  for (const [wo, laden, erwartet] of [
    ["Sprungmarke #funktionen", () => page.goto(URL0 + "#funktionen", { waitUntil: "load" }), "gedreht"],
    ["Neuladen mitten auf der Seite", neuladen(".k04"), "gedreht"],
    ["Sprungmarke #finanzen", () => sprungLaden("#finanzen"), "gerade"],
    ["Neuladen hinter dem Telefon", neuladen(".k08"), "gerade"],
    ["Sprungmarke #unterwegs", () => sprungLaden("#unterwegs"), "ablauf"],
  ]) {
    await laden();
    await dreiBilder(page);
    // #unterwegs: läuft nur ab, wenn der Raum des Telefons dort zur Hälfte im Fenster steht (in kleinen Fenstern füllt
    // der Text das Fenster – dann bleibt es gedreht, bis man weiterscrollt)
    const tf = erwartet === "ablauf" && !(await page.evaluate((s) => scrollY > s, await page.evaluate(tfStelle, 0.5))) ? "gedreht" : erwartet;
    const s1 = await page.evaluate(exAnimationen);
    const t1 = await page.evaluate(tfAnimationen);
    const z1 = await page.evaluate(zustand);
    await page.waitForTimeout(400);
    const s2 = await page.evaluate(exAnimationen);
    const t2 = await page.evaluate(tfAnimationen);
    const z = await page.evaluate(zustand);
    const y = await page.evaluate(() => scrollY);
    if (y < 200) f.push(`${wo}: Leseposition ${y} px (erwartet mitten auf der Seite)`);
    if (s1.laeuft || s2.laeuft || !zusammen(z) || Math.min(...s2.t) < s2.d) f.push(`${wo}: nicht sofort zusammengesetzt (${s1.laeuft}/${s2.laeuft} laufen, ${kurz(z)})`);
    if (tf === "ablauf") {
      // beim Laden gedreht und ruhig, kurz danach (frei nach 300 ms) läuft es, am Ende gerade
      if (t1.laeuft || !gedreht(z1)) f.push(`${wo}: Telefon wartet beim Laden nicht gedreht (${kurzT(z1)}, ${t1.laeuft} laufen)`);
      if (t2.laeuft !== t2.n || t2.r[0] !== 1) f.push(`${wo}: Telefon läuft kurz nach dem Laden nicht ab (${t2.laeuft}/${t2.n} laufen)`);
      const t3 = await tfWarten(page);
      const z3 = await page.evaluate(zustand);
      if (t3.laeuft || !gerade(z3)) f.push(`${wo}: Telefon nach dem Ablauf nicht gerade (${kurzT(z3)})`);
    } else if (t1.laeuft || t2.laeuft || !(tf === "gerade" ? gerade(z1) && gerade(z) : gedreht(z1) && gedreht(z))) {
      f.push(`${wo}: Telefon nicht sofort ${tf} (${t1.laeuft}/${t2.laeuft} laufen, ${kurzT(z)})`);
    }
  }
  await page.goto(URL0, { waitUntil: "load" });
}

// Matrix aus der berechneten transform-Angabe (matrix(…) oder matrix3d(…)) – im Node-Prozess, ohne DOM
class DOMMatrixReadOnlyLite {
  constructor(t) {
    const z = (t.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
    this.w = t.startsWith("matrix3d") ? z : z.length === 6 ? [z[0], z[1], 0, 0, z[2], z[3], 0, 0, 0, 0, 1, 0, z[4], z[5], 0, 1] : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  }
  abstand(o) {
    return Math.max(...this.w.slice(0, 12).map((x, i) => Math.abs(x - o.w[i])));
  }
}

// Umschalten zur Laufzeit ohne Sprung: „Bewegung anhalten“ an mehreren Stellen und wieder fortsetzen, dann „Bewegung
// reduzieren“ an und aus. Anker: die Bühne (in einer Strecke) bzw. ein Element des Kapitels; erlaubt sind 2 px.
async function umschaltenPruefen(browser, name, ohneSd, w, h) {
  const breit = w >= 900;
  const { ctx, page, meldungen } = await neueSeite(browser, ohneSd, { viewport: { width: w, height: h }, reducedMotion: "no-preference", hasTouch: w < 768 });
  const f = [];
  await page.goto(URL0, { waitUntil: "load" });
  await page.waitForTimeout(700);
  const ankerTop = (sel) => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top, sel);
  const knopf = () => page.evaluate(() => document.querySelector(".fuss [data-ruhe-knopf]").click());
  // alle Schalter „Bewegung anhalten“ (Fußzeile und Menü) im selben Zustand wie html.ist-ruhig
  const schalterGleich = () =>
    page.evaluate(() => {
      const ruhig = document.documentElement.classList.contains("ist-ruhig");
      const k = [...document.querySelectorAll("[data-ruhe-knopf]")];
      return k.length >= 2 && k.every((x) => x.getAttribute("aria-pressed") === String(ruhig) && x.querySelector("[data-ruhe-label]").textContent === (ruhig ? "Bewegung fortsetzen" : "Bewegung anhalten"));
    });
  const stellen = [
    ["Explosion (Mitte)", () => page.evaluate(stelle, ["[data-explosion]", "contain", 0.5]), ".ex-buehne"],
    ["Kapitel 4", () => page.evaluate(() => document.querySelector(".k04").getBoundingClientRect().top + scrollY + 260), ".k04 .fn-nah"],
    ...(breit ? [["Telefon (Mitte)", () => page.evaluate(stelle, ["[data-telefon]", "contain", 0.5]), ".tf-buehne"]] : []),
    ["Kapitel 8", () => page.evaluate(() => document.querySelector(".k08").getBoundingClientRect().top + scrollY + 120), ".k08 .datenblatt"],
    ["Fußzeile", () => page.evaluate(() => document.documentElement.scrollHeight), ".fuss [data-ruhe-knopf]"],
  ];
  for (const [ort, y, anker] of stellen) {
    await page.evaluate((yy) => window.scrollTo(0, yy), await y());
    await dreiBilder(page);
    await page.waitForTimeout(80);
    const vorher = await ankerTop(anker);
    await knopf();
    await dreiBilder(page);
    await page.waitForTimeout(80);
    const ruhig = await ankerTop(anker);
    if (!(await schalterGleich())) f.push(`${ort}: Schalter „Bewegung anhalten“ nach dem Anhalten nicht alle gleich`);
    const z = await page.evaluate(zustand);
    const end = endlageFehler(z);
    if (end.length) f.push(`${ort}, angehalten: ${end.join(", ")}`);
    if (Math.abs(ruhig - vorher) > 2) f.push(`${ort}: Sprung beim Anhalten (${Math.round(vorher)} → ${Math.round(ruhig)} px)`);
    await knopf();
    await dreiBilder(page);
    await page.waitForTimeout(80);
    const wieder = await ankerTop(anker);
    if (!(await schalterGleich())) f.push(`${ort}: Schalter „Bewegung anhalten“ nach dem Fortsetzen nicht alle gleich`);
    const z2 = await page.evaluate(zustand);
    if (Math.abs(wieder - ruhig) > 2) f.push(`${ort}: Sprung beim Fortsetzen (${Math.round(ruhig)} → ${Math.round(wieder)} px)`);
    if (z2.exWeg < 100 || (breit && z2.tfWeg < 100)) f.push(`${ort}: Strecken nach dem Fortsetzen nicht aufgeklappt`);
    if (!z2.anims) f.push(`${ort}: nach dem Fortsetzen keine Animationen`);
  }
  // „Bewegung reduzieren“ zur Laufzeit (Kapitel 4)
  await page.evaluate((yy) => window.scrollTo(0, yy), await stellen[1][1]());
  await dreiBilder(page);
  const vorher = await ankerTop(".k04 .fn-nah");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await dreiBilder(page);
  await page.waitForTimeout(120);
  const reduziert = await ankerTop(".k04 .fn-nah");
  const zr = await page.evaluate(zustand);
  if (Math.abs(reduziert - vorher) > 2) f.push(`„Bewegung reduzieren“ an: Sprung (${Math.round(vorher)} → ${Math.round(reduziert)} px)`);
  if (endlageFehler(zr).length) f.push(`„Bewegung reduzieren“ an: ${endlageFehler(zr).join(", ")}`);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await dreiBilder(page);
  await page.waitForTimeout(120);
  const wieder = await ankerTop(".k04 .fn-nah");
  if (Math.abs(wieder - reduziert) > 2) f.push(`„Bewegung reduzieren“ aus: Sprung (${Math.round(reduziert)} → ${Math.round(wieder)} px)`);
  if (meldungen.length) f.push(`Konsole: ${[...new Set(meldungen)].join(" | ")}`);
  await ctx.close();
  return [!f.length, `${name}${ohneSd ? " ohne scroll-driven" : ""} · Umschalten zur Laufzeit · ${w}×${h}${f.length ? ": " + f.slice(0, 6).join(" · ") : ": ohne Sprung (Anhalten an " + stellen.length + " Stellen, Fortsetzen, Bewegung reduzieren an/aus)"}`];
}

// Kapitel 4 · Reiter (im Browser ausgeführt): Aufbau und Zustand – Anzahl, ARIA-Verweise, gewählter Reiter, sichtbare
// und inerte Felder
function reiterZustand() {
  const sichtbar = (el) => (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : getComputedStyle(el).visibility !== "hidden" && Number(getComputedStyle(el).opacity) > 0.01);
  const liste = document.querySelector('.k04 [role="tablist"]');
  const reiter = liste ? [...liste.querySelectorAll('[role="tab"]')] : [];
  const felder = [...document.querySelectorAll('.k04 [role="tabpanel"]')];
  const fehler = [];
  reiter.forEach((r, i) => {
    const f = document.getElementById(r.getAttribute("aria-controls"));
    if (!f || f !== felder[i]) fehler.push(`Reiter ${i + 1}: aria-controls zeigt nicht auf Feld ${i + 1}`);
    else {
      if (f.getAttribute("aria-labelledby") !== r.id) fehler.push(`Feld ${i + 1}: aria-labelledby ≠ Reiter`);
      const h3 = f.querySelector("h3")?.textContent.replaceAll("\u00ad", "").trim();
      if (h3 !== r.textContent.trim()) fehler.push(`Feld ${i + 1}: Überschrift „${h3}“ ≠ Reiter „${r.textContent.trim()}“`);
    }
    if (r.tagName !== "BUTTON") fehler.push(`Reiter ${i + 1} ist kein button`);
  });
  const gewaehlt = reiter.map((r, i) => (r.getAttribute("aria-selected") === "true" ? i : -1)).filter((i) => i >= 0);
  return {
    reiter: reiter.length,
    felder: felder.length,
    fehler,
    gewaehlt,
    tabindex: reiter.map((r) => r.tabIndex),
    sichtbar: felder.map((f, i) => (sichtbar(f) ? i : -1)).filter((i) => i >= 0),
    inert: felder.map((f, i) => (f.inert ? i : -1)).filter((i) => i >= 0),
    feldTab: felder.map((f) => f.tabIndex),
    richtung: liste?.getAttribute("aria-orientation"),
    fokus: [...reiter, ...felder].indexOf(document.activeElement),
    fokusRing: document.activeElement && document.activeElement.matches(":focus-visible") ? getComputedStyle(document.activeElement).outlineStyle !== "none" && parseFloat(getComputedStyle(document.activeElement).outlineWidth) >= 2 : false,
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  };
}

// Kapitel 4 · Reiter: je Breite Aufbau, jeder Bereich per Klick, Tastatur, Fokus, Überblenden bzw. sofortiger Wechsel
async function reiterPruefen(browser, name, w, h) {
  const f = [];
  const { ctx, page, meldungen } = await neueSeite(browser, false, { viewport: { width: w, height: h }, reducedMotion: "no-preference", hasTouch: w < 768 });
  await page.goto(URL0 + "#funktionen", { waitUntil: "load" });
  await page.waitForTimeout(300);
  const z0 = await page.evaluate(reiterZustand);
  // Stand nach dem Wählen von i (0-basiert): genau dieser Reiter gewählt und mit Tab erreichbar, genau sein Feld sichtbar
  const genau = (z, i, wo) => {
    const ok = z.gewaehlt.length === 1 && z.gewaehlt[0] === i && z.tabindex.every((t, j) => t === (j === i ? 0 : -1)) && z.sichtbar.length === 1 && z.sichtbar[0] === i && z.inert.length === z.felder - 1 && !z.inert.includes(i) && z.feldTab[i] === 0;
    if (!ok) f.push(`${wo}: erwartet Bereich ${i + 1} (gewählt ${z.gewaehlt.map((x) => x + 1)}, tabindex ${z.tabindex.join("")}, sichtbar ${z.sichtbar.map((x) => x + 1)}, inert ${z.inert.length})`);
    if (z.sw > z.cw) f.push(`${wo}: seitliches Scrollen (${z.sw} > ${z.cw})`);
  };
  if (z0.reiter !== 13 || z0.felder !== 13) f.push(`${z0.reiter} Reiter, ${z0.felder} Felder (erwartet 13 und 13)`);
  f.push(...z0.fehler);
  if (z0.richtung !== (w >= 900 ? "vertical" : "horizontal")) f.push(`aria-orientation ${z0.richtung}`);
  genau(z0, 0, "beim Laden");
  // jeden Bereich per Klick wählen (nach dem Überblenden): genau sein Feld, kein Text außerhalb von Fenster oder Kasten
  for (let i = 0; i < 13; i++) {
    await page.locator(`.k04 [role="tab"] >> nth=${i}`).click();
    await page.waitForTimeout(750);
    genau(await page.evaluate(reiterZustand), i, `Klick auf Bereich ${i + 1}`);
    const u = await page.evaluate(textUeberlauf);
    if (u.length) f.push(`Bereich ${i + 1}: Text läuft über: ${u.slice(0, 3).join("; ")}`);
  }
  // Tastatur: Fokus auf Bereich 5, dann Pfeiltasten (mit Umlauf), Pos1/Ende; der Fokus folgt der Wahl und ist sichtbar
  await page.locator('.k04 [role="tab"] >> nth=4').click();
  await page.waitForTimeout(50);
  for (const [taste, ziel] of [["ArrowDown", 5], ["ArrowRight", 6], ["ArrowUp", 5], ["ArrowLeft", 4], ["End", 12], ["ArrowDown", 0], ["ArrowUp", 12], ["Home", 0]]) {
    await page.keyboard.press(taste);
    await page.waitForTimeout(750); // nach dem Überblenden
    const z = await page.evaluate(reiterZustand);
    genau(z, ziel, `Taste ${taste}`);
    if (z.fokus !== ziel) f.push(`Taste ${taste}: Fokus auf ${z.fokus + 1} statt Reiter ${ziel + 1}`);
    if (!z.fokusRing) f.push(`Taste ${taste}: kein sichtbarer Fokus`);
  }
  // Tab vom gewählten Reiter ins Feld, Umschalt+Tab zurück
  await page.keyboard.press("Tab");
  let z = await page.evaluate(reiterZustand);
  if (z.fokus !== 13) f.push(`Tab vom Reiter: Fokus nicht im gewählten Feld (${z.fokus})`);
  await page.keyboard.press("Shift+Tab");
  z = await page.evaluate(reiterZustand);
  if (z.fokus !== 0) f.push(`Umschalt+Tab: Fokus nicht zurück auf dem gewählten Reiter (${z.fokus})`);
  // Wechsel: mit Bewegung blendet das Feld über; mit „Bewegung anhalten“ und „Bewegung reduzieren“ sofort
  const wechsel = (i) =>
    page.evaluate((i) => {
      const r = document.querySelectorAll('.k04 [role="tab"]')[i];
      r.click();
      const feld = document.getElementById(r.getAttribute("aria-controls"));
      const uebergaenge = feld.closest(".fn-buehne").getAnimations({ subtree: true }).length;
      return { uebergaenge, deckkraft: Number(getComputedStyle(feld).opacity), sichtbar: getComputedStyle(feld).visibility };
    }, i);
  // (vor jedem Umschalten warten, bis die Übergänge davor zu Ende sind – längster 0,9 s)
  let s = await wechsel(4);
  if (!s.uebergaenge) f.push("mit Bewegung: kein Überblenden beim Wechsel");
  await page.waitForTimeout(1100);
  await page.evaluate(() => document.querySelector(".fuss [data-ruhe-knopf]").click());
  await page.waitForTimeout(100);
  s = await wechsel(6);
  if (s.uebergaenge || s.deckkraft < 1 || s.sichtbar !== "visible") f.push(`„Bewegung anhalten“: Wechsel nicht sofort (${JSON.stringify(s)})`);
  await page.evaluate(() => document.querySelector(".fuss [data-ruhe-knopf]").click());
  await page.waitForTimeout(1100);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(100);
  s = await wechsel(8);
  if (s.uebergaenge || s.deckkraft < 1 || s.sichtbar !== "visible") f.push(`„Bewegung reduzieren“: Wechsel nicht sofort (${JSON.stringify(s)})`);
  genau(await page.evaluate(reiterZustand), 8, "„Bewegung reduzieren“");
  if (meldungen.length) f.push(`Konsole: ${[...new Set(meldungen)].join(" | ")}`);
  await ctx.close();
  return [!f.length, `${name} · Kapitel 4, Reiter · ${w}×${h}${f.length ? ": " + f.slice(0, 6).join(" · ") : ": 13 Reiter und 13 Felder, ARIA, jeder Bereich per Klick ohne Überlauf, Tastatur und Fokus, Überblenden bzw. sofortiger Wechsel"}`];
}

// --- Server mit den Headern aus _headers ---
function header() {
  const out = {};
  let drin = false;
  for (const z of fs.readFileSync(path.join(root, "_headers"), "utf8").split(/\r?\n/)) {
    if (/^\S/.test(z) && !z.startsWith("#")) drin = z.trim() === "/*";
    else if (drin && /^\s+[\w-]+:/.test(z)) {
      const [n, ...rest] = z.trim().split(":");
      if (n.toLowerCase() !== "strict-transport-security") out[n] = rest.join(":").trim();
    }
  }
  return out;
}
const TYPEN = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const H = header();
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(404, H).end();
    return;
  }
  res.writeHead(200, { ...H, "Content-Type": `${TYPEN[path.extname(f)] ?? "application/octet-stream"}; charset=utf-8`, "Cache-Control": "no-store" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const URL0 = `http://127.0.0.1:${server.address().port}/`;

// 1024 × 720 (seit Bau 2): die niedrigste Rechnerhöhe aus dem Bauplan – das gepinnte Telefon muss dort in Zwischenstufen
// neben dem Text Platz haben
const GROESSEN = schnell ? [[390, 844], [1440, 900]] : [[320, 568], [390, 844], [768, 1024], [1024, 768], [1024, 720], [1440, 900], [1920, 1080]];
const BROWSER = [["chromium", false], ["webkit", false], ["chromium", true]];

try {
  for (const [name, ohneSd] of BROWSER) {
    let browser;
    try {
      browser = await pw[name].launch();
    } catch {
      console.log(`(${name} nicht installiert – übersprungen)`);
      continue;
    }
    for (const bewegung of ["no-preference", "reduce"]) {
      for (const [w, h] of GROESSEN) {
        const mobil = w < 768;
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: bewegung, hasTouch: mobil, isMobile: mobil && name === "chromium" });
        const page = await ctx.newPage();
        const meldungen = [];
        page.on("console", (m) => {
          if (["error", "warning"].includes(m.type())) meldungen.push(m.text());
        });
        page.on("pageerror", (e) => meldungen.push(`Skriptfehler: ${e.message}`));
        if (ohneSd) await ohneScrollDriven(page);
        await page.addInitScript(() => {
          window.__cls = 0;
          document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`));
          try {
            new PerformanceObserver((l) => {
              for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
            }).observe({ type: "layout-shift", buffered: true });
          } catch {
            // WebKit kennt layout-shift nicht
          }
        });
        await page.goto(URL0, { waitUntil: "load" });
        await page.waitForTimeout(900);
        // Durchscrollen in Schritten (IntersectionObserver und Animationen laufen mit)
        const hoehe = await page.evaluate(() => document.documentElement.scrollHeight);
        const kapitelFehler = [];
        for (let y = 0; y <= hoehe; y += Math.round(h * 0.4)) {
          await page.evaluate((y) => window.scrollTo(0, y), y);
          await page.waitForTimeout(45);
          const s = await page.evaluate(() => {
            const k = document.querySelector("[data-kopf]")?.dataset.kapitel;
            const aktiv = [...document.querySelectorAll(".kopf-leiste [data-navi][aria-current]")];
            return { k, navi: aktiv.length, eintrag: aktiv.map((a) => a.dataset.navi).join("/"), passt: aktiv.every((a) => a.dataset.navi.split(" ").includes(k)) };
          });
          if (s.navi !== 1 || !s.passt) kapitelFehler.push(`${y}px: Kapitel ${s.k}, ${s.navi} Einträge (${s.eintrag})`);
        }
        await page.waitForTimeout(bewegung === "reduce" ? 300 : 4600);
        const z = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          cw: document.documentElement.clientWidth,
          offen: document.querySelectorAll(".erscheint:not(.ist-da)").length,
          // mit Bewegung: in Ruhe (.is-rest); bei „Bewegung reduzieren“ laufen an den Geräten gar keine Animationen
          geraete: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? [...document.querySelectorAll(".showcase")].filter((s) => s.getAnimations({ subtree: true }).length).map((s) => s.dataset.geraet)
            : [...document.querySelectorAll(".showcase")].filter((s) => !s.classList.contains("is-rest")).map((s) => s.dataset.geraet),
          h1: document.querySelectorAll("h1").length,
          cls: window.__cls,
        }));
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(bewegung === "reduce" ? 100 : 600);
        await exWarten(page); // oben läuft die Explosion rückwärts auseinander
        z.ueberlauf = await page.evaluate(textUeberlauf);
        z.bewegung = bewegung === "reduce" ? endlageFehler(await page.evaluate(zustand)) : await bewegungPruefen(page, w);
        const fall = `${name}${ohneSd ? " ohne scroll-driven" : ""} · ${bewegung === "reduce" ? "Bewegung reduziert" : "mit Bewegung"} · ${w}×${h}`;
        const probleme = [];
        if (meldungen.length) probleme.push(`Konsole: ${[...new Set(meldungen)].join(" | ")}`);
        if (z.sw > z.cw) probleme.push(`seitliches Scrollen (${z.sw} > ${z.cw})`);
        if (kapitelFehler.length) probleme.push(`Kapitel: ${kapitelFehler.slice(0, 3).join("; ")}`);
        if (z.offen) probleme.push(`${z.offen} × .erscheint nicht eingeblendet`);
        if (z.geraete.length) probleme.push(`Geräte nicht in Ruhe: ${z.geraete.join(", ")}`);
        if (z.h1 !== 1) probleme.push(`${z.h1} × h1`);
        if (z.cls > 0.01) probleme.push(`CLS ${z.cls.toFixed(4)}`);
        if (z.ueberlauf.length) probleme.push(`Text läuft über: ${z.ueberlauf.slice(0, 4).join("; ")}`);
        if (z.bewegung.length) probleme.push(`Bewegung: ${z.bewegung.slice(0, 5).join("; ")}`);
        melde(!probleme.length, `${fall}${probleme.length ? ": " + probleme.join(" · ") : ""}`);
        await ctx.close();
      }
    }
    // Unterseiten: Konsole, CSP und Text im Kasten (schmal bis breit)
    if (!ohneSd) {
      for (const seite of ["ueber-uns.html", "impressum.html", "datenschutz.html", "404.html"]) {
        for (const w of schnell ? [320, 390, 1440] : [320, 360, 390, 768, 1024, 1440]) {
          const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
          const page = await ctx.newPage();
          const meldungen = [];
          page.on("console", (m) => {
            if (["error", "warning"].includes(m.type())) meldungen.push(m.text());
          });
          page.on("pageerror", (e) => meldungen.push(`Skriptfehler: ${e.message}`));
          await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`)));
          await page.goto(URL0 + seite, { waitUntil: "load" });
          await page.waitForTimeout(150);
          const ueberlauf = await page.evaluate(textUeberlauf);
          const probleme = [...(meldungen.length ? [`Konsole: ${[...new Set(meldungen)].join(" | ")}`] : []), ...(ueberlauf.length ? [`Text läuft über: ${ueberlauf.slice(0, 4).join("; ")}`] : [])];
          melde(!probleme.length, `${name} · ${seite} · ${w} px${probleme.length ? ": " + probleme.join(" · ") : ""}`);
          await ctx.close();
        }
      }
    }
    // Ohne JavaScript und Umschalten zur Laufzeit (je Browser einmal, Rechner und Handy)
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      if (!ohneSd) {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, javaScriptEnabled: false, reducedMotion: "no-preference" });
        const page = await ctx.newPage();
        await page.goto(URL0, { waitUntil: "load" });
        await page.waitForTimeout(200);
        const z = await page.evaluate(zustand);
        const f = endlageFehler(z);
        if (z.sw > z.cw) f.push(`seitliches Scrollen (${z.sw} > ${z.cw})`);
        // Kapitel 4: ohne Skript keine Reiter, alle 13 Felder (mit Überschrift) sichtbar
        const r = await page.evaluate(reiterZustand);
        const listeAus = await page.evaluate(() => getComputedStyle(document.querySelector('.k04 [role="tablist"]')).display === "none");
        if (r.felder !== 13 || r.sichtbar.length !== 13 || !listeAus) f.push(`Kapitel 4: ${r.sichtbar.length} von ${r.felder} Feldern sichtbar, Reiter ${listeAus ? "ausgeblendet" : "sichtbar"}`);
        melde(!f.length, `${name} · ohne JavaScript · ${w}×${h}: Endlage, Strecken eingeklappt, Kapitel 4 alle 13 Felder${f.length ? ": " + f.join(" · ") : ""}`);
        await ctx.close();
      }
      melde(...(await umschaltenPruefen(browser, name, ohneSd, w, h)));
    }
    if (!ohneSd) for (const [w, h] of [[320, 568], [390, 844], [1440, 900]]) melde(...(await reiterPruefen(browser, name, w, h)));
    await browser.close();
  }
} finally {
  server.close();
}
console.log(fehler ? `\n${fehler} Fehler` : "\nAlle Prüfungen bestanden.");
process.exit(fehler ? 1 : 0);
