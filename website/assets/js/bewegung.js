// VereinsFlow – Website, nur Startseite: Bewegung – die Explosion (Kapitel 1) und das große Telefon (Kapitel 6) laufen von
// selbst ab, sobald man zu ihnen scrollt; Aussage (2) und Metall-Zahlen (4, 5, 6, 8, 9) folgen dem Scrollen. Die Bewegung
// selbst steht in site.css (Abschnitt 17: Keyframes, nur transform und opacity). Dieses Skript
//   - führt die beiden Zeit-Bühnen (ein gemeinsamer Baustein, unten): Ihre CSS-Animationen sind in site.css angehalten
//     (Ausgangslage) und laufen, einmal angestoßen, auf der Zeitleiste des Dokuments ab – auf dem Compositor, ohne Arbeit
//     je Bild hier. Je Bühne zwei Schwellen der Leseposition (gleich ob Mausrad, Trackpad, Tastatur oder Finger): jenseits
//     der einen läuft sie in die Endlage, diesseits der anderen rückwärts in die Ausgangslage; zwischen den beiden
//     Schwellen bleibt alles, wie es ist (kein Flattern). Ein Richtungswechsel mitten im Ablauf kehrt nur die Richtung
//     um, vom aktuellen Stand aus. Die Seite selbst scrollt dabei nie, Eingaben werden nicht abgefangen. Wird die Seite
//     mitten geladen (Neuladen mit wiederhergestellter Leseposition, Sprungmarke) oder springt man weit hinter die Bühne,
//     steht sie gleich in der Endlage, ohne Ablauf.
//       Explosion (2,5 s): Steht die Seite oben, liegt sie zerlegt; über 20 px Leseposition setzt sie sich zusammen,
//       zurück ganz oben (unter 4 px) läuft sie rückwärts auseinander.
//       Telefon (2,4 s): Ist der Raum des Telefons (.tf-raum) zur Hälfte im Fenster, richtet es sich auf, der Bildschirm
//       wechselt zur Schichtliste, danach klappt das Feld der Glocke auf. Ist er wieder fast ganz unter dem Fensterrand
//       (weniger als ein Zehntel zu sehen), läuft es rückwärts in die Ausgangslage (bzw. springt dorthin, wenn es nicht
//       mehr zu sehen ist) und läuft beim nächsten Hinscrollen erneut ab. Steht es beim Laden schon zur Hälfte im
//       Fenster (sehr hohe Fenster, Neuladen oder Sprungmarke beim Telefon), wartet es in der Ausgangslage und läuft kurz
//       nach dem Laden bzw. mit der ersten Eingabe ab,
//   - meldet, wann die Explosion zerlegt in Ruhe liegt (.ist-zerlegt an der Strecke, Ablauf beendet): Nur dann hebt die
//     Maus in site.css einzelne Ebenen heraus (Abschnitt 17, „Herausheben“; reine CSS-Sache, hier kein Zeigerereignis),
//   - dekodiert die Bilder der Explosion vorab (img.decode) und die des Telefons, sobald es nahe ist (sonst würde beim
//     Einblenden nachgerastert), und gibt will-change nur Bühnen nahe am Fenster (.ist-nah, IntersectionObserver),
//   - führt ohne scroll-driven animations (Firefox, ältere Safari) Aussage und Metall-Zahlen nach dem Scrollstand:
//     site.css hält sie mit 1 s Dauer an, hier wird je Bild currentTime = Fortschritt × 1 s gesetzt – gebündelt in
//     requestAnimationFrame, mit passiven Scroll-Ereignissen, aus zwischengespeicherter Lage der Bühnen (neu gemessen,
//     wenn sich Fenster oder Seitenhöhe ändern) und nur für Bühnen nahe am Fenster; keine Layout-Abfrage je Bild,
//   - hält die Leseposition, wenn „Bewegung anhalten“ (html.ist-ruhig, Ereignis vf:ruhe aus site.js) oder „Bewegung
//     reduzieren“ zur Laufzeit wechseln: Die Strecken klappen ein bzw. auf, die Seite springt dabei nicht (Safari kennt
//     kein Scroll-Anchoring; Chromium und Firefox würden es nur ungefähr halten).
// Ohne JavaScript, mit „Bewegung reduzieren“ und mit „Bewegung anhalten“ steht alles in der Endlage (site.css). Keine
// Bibliotheken, keine Netzwerkzugriffe; Werte nur per CSSOM (die Content-Security-Policy verbietet Inline-Stile).
(() => {
  const root = document.documentElement;
  const strecken = [...document.querySelectorAll("[data-explosion], [data-telefon]")];
  if (!strecken.length) return;
  const weniger = window.matchMedia("(prefers-reduced-motion: reduce)");
  const breit = window.matchMedia("(min-width: 900px)");
  // wie @supports in site.css: Zeitleiste und Spanne
  const sd = Boolean(window.CSS && CSS.supports && CSS.supports("(animation-timeline: view()) and (animation-range: contain 0% contain 100%)"));
  const DAUER = 1000; // ms – Dauer der angehaltenen Scroll-Animationen in site.css
  const an = () => !weniger.matches && !root.classList.contains("ist-ruhig");
  // CSS-Animationen eines Elements samt Nachfahren und Pseudo-Elementen (::after der Ebenen)
  const cssAnimationen = (el) => (el && el.getAnimations ? el.getAnimations({ subtree: true }).filter((a) => "animationName" in a) : []);

  // Bühnen = die bewegten Bereiche. Explosion und Telefon laufen auf der Zeit (unten); ihre Strecken halten die Bühne
  // gepinnt (Explosion immer, Telefon ab 900 px) und werden trotzdem gemessen (Schwellen, Umschalten, Sprünge). Aussage
  // und Metall-Zahlen laufen mit einer Zeitleiste über „cover“ (vom Eintreten bis zum Verlassen).
  const buehnen = [...document.querySelectorAll("[data-explosion], [data-aussage], [data-telefon], .metall")].map((el) => ({
    el,
    zeit: el.matches("[data-explosion], [data-telefon]"),
    oben: 0,
    hoch: 0,
    buehne: 0,
    raumOben: 0,
    raumHoch: 0,
    anims: [],
    p: -1,
    nah: false,
  }));
  const zuStrecke = new Map(buehnen.map((b) => [b.el, b]));
  let aktiv = an();
  let kopf = 52;
  let fenster = window.innerHeight;
  let letzteY = window.scrollY;

  // ---- Lage messen: beim Start, wenn sich Fenster oder Seitenhöhe ändern und nach dem Umschalten (nie beim Scrollen) ----
  const messen = () => {
    kopf = parseFloat(getComputedStyle(root).getPropertyValue("--kopf-h")) || 52;
    fenster = window.innerHeight;
    const y = window.scrollY;
    for (const b of buehnen) {
      const r = b.el.getBoundingClientRect();
      b.oben = r.top + y;
      b.hoch = r.height;
      const st = strecken.includes(b.el) ? b.el.firstElementChild.getBoundingClientRect() : r;
      b.buehne = st.height;
      // Raum des Telefons: Lage in der Bühne (gepinnt verschiebt sich beides gleich), Bühne ungepinnt oben in der Strecke
      const raum = b.el.querySelector(".tf-raum");
      if (raum) {
        const rr = raum.getBoundingClientRect();
        b.raumOben = b.oben + rr.top - st.top;
        b.raumHoch = rr.height;
      }
      b.p = -1;
      b.anims = aktiv && !sd && !b.zeit ? cssAnimationen(b.el) : [];
    }
    letzteY = y;
  };

  // Fortschritt 0 … 1 einer Bühne beim Scrollstand y (wie die Zeitleisten in site.css: „cover“, die Kopfleiste abgezogen)
  const fortschritt = (b, y) => {
    const a = b.oben - fenster;
    const e = b.oben + b.hoch - kopf;
    return e > a ? Math.min(1, Math.max(0, (y - a) / (e - a))) : 1;
  };

  // ---- Ohne scroll-driven animations: je Bild die Zeit der angehaltenen Animationen setzen (nicht die Zeit-Bühnen) ----
  let geplant = 0;
  const zeichnen = () => {
    geplant = 0;
    if (!aktiv || sd) return;
    const y = window.scrollY;
    for (const b of buehnen) {
      if (!b.nah || b.zeit) continue;
      const p = fortschritt(b, y);
      if (Math.abs(p - b.p) < 0.0002) continue;
      b.p = p;
      for (const a of b.anims) a.currentTime = p * DAUER;
    }
  };
  const anfordern = () => {
    if (!geplant && aktiv && !sd) geplant = window.requestAnimationFrame(zeichnen);
  };

  // ---- Zeit-Bühnen (Explosion, Telefon): je Bühne ihre Animationen, das Ziel (0 = Ausgangslage, 1 = Endlage) und ob sie
  // dorthin abläuft (laufen: true) oder gleich dort steht (false); „nachher“ wird nach jedem Anwenden gerufen ----
  const zeitBuehne = (b, nachher) => (b ? { b, anims: [], ziel: 0, laufen: false, nachher } : null);
  const zDauer = (a) => (a.effect ? a.effect.getComputedTiming().endTime : 0);
  const rueckwaerts = (a) => Boolean(a.effect) && a.effect.getTiming().direction === "reverse";
  const zRichtung = (a, rueck) => {
    if (a.effect && rueckwaerts(a) !== rueck) a.effect.updateTiming({ direction: rueck ? "reverse" : "normal" });
  };
  // Stand im Sinne des Hinlaufs (0 = Ausgangslage … Dauer = Endlage), gleich in welcher Richtung sie läuft; eine laufende
  // Animation wird mit der Zeit „jetzt“ aus ihrer Startzeit gerechnet (dieselbe Zeit wie beim Neustart unten)
  const zStand = (a, jetzt) => {
    const d = zDauer(a);
    const laeuft = a.playState === "running" && a.startTime !== null;
    const t = Math.min(d, Math.max(0, laeuft ? (jetzt - a.startTime) * a.playbackRate : (a.currentTime ?? 0)));
    return rueckwaerts(a) ? d - t : t;
  };
  // Die Animationen holen. WebKit legt sie mitunter erst nach dem Start dieses Skripts an, nach dem Umschalten und bei
  // einem Wechsel über 900 px (Explosion: Beschriftung ↔ Legende; Telefon: tf-telefon ↔ tf-telefon-schmal) entstehen
  // neue: Sie übernehmen Stand und Richtung der übrigen bzw. stehen am Ziel – alles bleibt im Gleichschritt.
  const zHolen = (z) => {
    if (!z) return;
    if (!aktiv) {
      z.anims = [];
      return;
    }
    const vorher = new Set(z.anims);
    const ref = z.anims.find((a) => a.playState !== "idle");
    z.anims = cssAnimationen(z.b.el);
    for (const a of z.anims) {
      if (vorher.has(a)) continue;
      if (ref && ref.playState === "running" && ref.startTime !== null) {
        zRichtung(a, rueckwaerts(ref));
        a.playbackRate = 1;
        a.startTime = ref.startTime;
      } else {
        const stand = ref ? zStand(ref, performance.now()) : z.ziel ? zDauer(a) : 0;
        a.pause();
        zRichtung(a, false);
        a.currentTime = Math.min(zDauer(a), stand);
      }
    }
  };
  // Ans Ziel: ablaufen – vom aktuellen Stand aus; läuft sie gerade in die andere Richtung, kehrt sie nur um – oder gleich
  // dort stehen (Laden, Sprung, Umschalten). Rückwärts heißt: dieselbe Animation mit direction: reverse, vorwärts
  // abgespielt (playbackRate 1) – mit negativer playbackRate läge die Startzeit in der Zukunft, und Chromium spielte sie
  // dann nicht auf dem Compositor ab (gemessen: 13 statt 150 Bilder). Gestartet wird über eine gemeinsame Startzeit aus
  // performance.now() (die Zeitleiste des Dokuments hat denselben Nullpunkt): Alle Teile laufen exakt im Gleichschritt,
  // beim Umkehren geht die Bewegung genau dort weiter, wo sie ist, und WebKit kann nicht mit seiner zwischengespeicherten,
  // veralteten Zeit der Zeitleiste rechnen (mit play() sprang der Ablauf dort beim Start um die Ruhezeit davor nach vorn).
  const zAnwenden = (z) => {
    if (!z) return;
    zHolen(z);
    const jetzt = performance.now();
    const rueck = !z.ziel;
    for (const a of z.anims) {
      const d = zDauer(a);
      if (!z.laufen) {
        a.pause();
        zRichtung(a, false);
        a.currentTime = z.ziel ? d : 0;
        continue;
      }
      if (a.playState === "running" && a.startTime !== null && rueckwaerts(a) === rueck) continue;
      const stand = zStand(a, jetzt);
      if (z.ziel ? stand >= d : stand <= 0) continue;
      zRichtung(a, rueck);
      a.playbackRate = 1;
      a.startTime = jetzt - (rueck ? d - stand : stand);
    }
    if (z.nachher) z.nachher();
  };

  // Vor der ersten Eingabe (Rad, Finger, Taste, Zeiger) und bis kurz nach dem Laden scrollt nur der Browser selbst
  // (Leseposition wiederherstellen, Sprungmarke): dann gleich ans Ziel, ohne Ablauf. Ein Telefon, das dabei im Fenster
  // steht, wartet in der Ausgangslage und läuft ab, sobald frei.
  let frei = false;
  const freigeben = () => {
    if (frei) return;
    frei = true;
    tfPruefen();
  };
  for (const typ of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(typ, freigeben, { capture: true, passive: true, once: true });

  // ---- Explosion (Kapitel 1): Ziel 0 = zerlegt, 1 = zusammengesetzt ----
  const AB = 20; // px: weiter unten setzt sie sich zusammen
  const OBEN = 4; // px: darüber (ganz oben) läuft sie auseinander – dazwischen bleibt das Ziel (Hysterese)
  // Zerlegt in Ruhe (Ziel 0, Ablauf beendet): .ist-zerlegt an der Strecke – erst dann hebt die Maus Ebenen heraus
  // (site.css Abschnitt 17). Läuft sie gerade auseinander, wird nach der restlichen Zeit noch einmal nachgesehen; mit dem
  // Ziel 1 (oder ohne Bewegung) fällt die Klasse sofort weg.
  let ruheUhr = 0;
  const exRuhe = () => {
    window.clearTimeout(ruheUhr);
    ruheUhr = 0;
    if (!ex) return;
    if (!aktiv || ex.ziel) {
      ex.b.el.classList.remove("ist-zerlegt");
      return;
    }
    const jetzt = performance.now();
    const rest = ex.anims.reduce((m, a) => Math.max(m, zStand(a, jetzt)), 0);
    if (rest <= 0) ex.b.el.classList.add("ist-zerlegt");
    else ruheUhr = window.setTimeout(exRuhe, rest + 40);
  };
  const ex = zeitBuehne(
    buehnen.find((b) => b.el.matches("[data-explosion]")),
    exRuhe,
  );
  // beim Scrollen: nur die Schwellen vergleichen (keine Layout-Abfrage), nur beim Überschreiten etwas tun
  const exPruefen = () => {
    if (!aktiv || !ex) return;
    const y = window.scrollY;
    const ziel = y > AB ? 1 : y < OBEN ? 0 : ex.ziel;
    if (ziel === ex.ziel) return;
    ex.ziel = ziel;
    // noch beim Laden oder weit hinter die Bühne gesprungen (sie ist nicht mehr zu sehen): gleich ans Ziel
    ex.laufen = frei && y + kopf < ex.b.oben + ex.b.hoch;
    zAnwenden(ex);
  };
  // Leseposition einer Sprungmarke (der Browser springt womöglich erst nach diesem Skript dorthin), sonst null
  const sprungY = () => {
    let id = "";
    try {
      id = decodeURIComponent(window.location.hash.slice(1));
    } catch {
      return null;
    }
    const ziel = id ? document.getElementById(id) : null;
    return ziel ? ziel.getBoundingClientRect().top + window.scrollY - kopf - 16 : null;
  };
  // Zustand aus der Leseposition, ohne Ablauf (Start; nach dem Umschalten). Beim Start zählt auch eine Sprungmarke, deren
  // Ziel unterhalb der Schwelle liegt.
  const exStart = (mitSprung) => {
    if (!ex) return;
    const sprung = mitSprung ? sprungY() : null;
    ex.ziel = window.scrollY > AB || (sprung !== null && sprung > AB) ? 1 : 0;
    ex.laufen = false;
    ex.anims = [];
    zAnwenden(ex);
  };

  // ---- Telefon (Kapitel 6): Ziel 0 = gedreht (Tagesablauf, Glocke zu), 1 = gerade (Schichtliste, Glocke auf) ----
  const tf = zeitBuehne(buehnen.find((b) => b.el.matches("[data-telefon]")));
  const HIN = 0.5; // Anteil des Raums des Telefons über dem Fensterrand: ab hier läuft es ab
  const ZURUECK = 0.1; // darunter (fast ganz unter dem Fensterrand) läuft es rückwärts – dazwischen bleibt das Ziel
  // zu sehen: der Raum ragt über den unteren Fensterrand, und die Strecke ist noch nicht unter der Kopfleiste verschwunden
  const tfSichtbar = (y) => y + fenster > tf.b.raumOben && y + kopf < tf.b.oben + tf.b.hoch;
  // beim Scrollen (und nach dem Messen): nur die Schwellen vergleichen; „direkt“ = ohne Ablauf (Start, Umschalten)
  const tfPruefen = (y = window.scrollY, direkt = false) => {
    if (!aktiv || !tf) return;
    const drin = y + fenster - tf.b.raumOben; // wie weit der Raum über dem unteren Fensterrand steht
    const ziel = drin > HIN * tf.b.raumHoch ? 1 : drin < ZURUECK * tf.b.raumHoch ? 0 : tf.ziel;
    if (ziel === tf.ziel) return;
    const sichtbar = tfSichtbar(y);
    // noch nicht frei, aber im Fenster: in der Ausgangslage warten (freigeben prüft erneut und lässt es ablaufen)
    if (ziel && sichtbar && !frei && !direkt) return;
    tf.ziel = ziel;
    // nach einem Sprung weit darüber hinweg bzw. zurück, wenn es nicht mehr zu sehen ist: gleich ans Ziel
    tf.laufen = frei && sichtbar && !direkt;
    zAnwenden(tf);
  };
  const tfStart = (mitSprung) => {
    if (!tf) return;
    // Beim Laden beginnt es gedreht. Nach dem Umschalten bzw. Drucken stand es gerade (Endlage): liegt die Leseposition
    // im Band zwischen den Schwellen, bleibt es gerade, statt sichtbar in die Ausgangslage zu springen
    tf.ziel = !mitSprung && window.scrollY + fenster - tf.b.raumOben >= ZURUECK * tf.b.raumHoch ? 1 : 0;
    tf.laufen = false;
    tf.anims = [];
    zAnwenden(tf);
    const sprung = mitSprung ? sprungY() : null;
    tfPruefen(sprung ?? window.scrollY, !mitSprung);
  };
  const zeitStart = (mitSprung) => {
    exStart(mitSprung);
    tfStart(mitSprung);
  };
  const zeitHolen = () => {
    zHolen(ex);
    zHolen(tf);
  };

  // Nach dem Laden: frei für den Ablauf, und einmal nachsehen, ob (in WebKit) inzwischen Animationen entstanden sind
  const nachLaden = () =>
    window.setTimeout(() => {
      freigeben();
      zeitHolen();
    }, 300);
  if (document.readyState === "complete") nachLaden();
  else window.addEventListener("load", nachLaden, { once: true });
  if (breit.addEventListener) breit.addEventListener("change", zeitHolen);
  else if (breit.addListener) breit.addListener(zeitHolen);

  // ---- Bilder vorab dekodieren (einmal je Bild) ----
  const dekodiert = new WeakSet();
  const dekodieren = (el) => {
    for (const img of el.querySelectorAll("img")) {
      if (dekodiert.has(img) || !img.decode) continue;
      dekodiert.add(img);
      img.decode().catch(() => {});
    }
  };

  // ---- Nähe: will-change (.ist-nah) und Rückfall nur für Bühnen im oder nahe am Fenster ----
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(
      (eintraege) => {
        for (const e of eintraege) {
          const b = zuStrecke.get(e.target);
          b.nah = e.isIntersecting;
          b.p = -1;
          b.el.classList.toggle("ist-nah", b.nah);
          if (b.nah && aktiv) dekodieren(b.el);
        }
        anfordern();
      },
      { rootMargin: "50% 0px 50% 0px" },
    );
    for (const b of buehnen) io.observe(b.el);
  } else {
    for (const b of buehnen) b.nah = true;
  }

  // ---- Umschalten zur Laufzeit ohne Sprung. Zwischen den Strecken ist das Layout in beiden Zuständen gleich; in einer
  // Strecke bleibt die Bühne, wo sie war: eingeklappt steht sie oben, aufgeklappt am Ende ihres Wegs (Endlage, wie
  // vorher zu sehen). Gerechnet wird mit der Lage vor dem Umschalten und dem letzten Scrollstand – beim Messen danach
  // hat Chromium womöglich schon selbst verschoben. ----
  const abbilden = (y, alt) => {
    const d = y + kopf;
    let i = -1;
    alt.forEach((a, k) => {
      if (a.oben <= d) i = k;
    });
    if (i < 0) return y;
    const a = alt[i];
    const n = zuStrecke.get(strecken[i]);
    const o = d - a.oben;
    if (o >= a.hoch) return n.oben + n.hoch + (o - a.hoch) - kopf;
    const inBuehne = Math.min(Math.max(0, o - (a.hoch - a.buehne)), n.buehne);
    return n.oben + (n.hoch - n.buehne) + inBuehne - kopf;
  };
  const umschalten = () => {
    const jetzt = an();
    if (jetzt === aktiv) return;
    const alt = strecken.map((el) => {
      const b = zuStrecke.get(el);
      return { oben: b.oben, hoch: b.hoch, buehne: b.buehne };
    });
    const y = letzteY;
    aktiv = jetzt;
    messen();
    const ziel = Math.max(0, Math.round(abbilden(y, alt)));
    if (Math.abs(ziel - window.scrollY) >= 1) window.scrollTo(0, ziel);
    letzteY = window.scrollY;
    // die Animationen der Zeit-Bühnen sind neu (bzw. weg): Zustand aus der neuen Leseposition, ohne Ablauf
    zeitStart(false);
    if (aktiv) {
      for (const b of buehnen) if (b.nah) dekodieren(b.el);
      zeichnen();
    }
  };
  document.addEventListener("vf:ruhe", umschalten);
  if (weniger.addEventListener) weniger.addEventListener("change", umschalten);
  else if (weniger.addListener) weniger.addListener(umschalten);

  // ---- Ereignisse ----
  window.addEventListener(
    "scroll",
    () => {
      letzteY = window.scrollY;
      exPruefen();
      tfPruefen();
      anfordern();
    },
    { passive: true },
  );
  // nach dem Messen auch die Schwellen des Telefons (seine Lage hängt am Layout, nicht nur am Scrollstand). Hat
  // „Bewegung reduzieren“ schon gewirkt, ehe sein Ereignis kam (Chromium legt mitunter zuerst das neue Layout an und
  // meldet die Größe hier), erst umschalten – mit der Lage von vorher; neu gemessen hätte umschalten nichts mehr zu
  // verschieben, die Leseposition spränge um die eingeklappte Strecke (seit 29.11.2026).
  const neuMessen = () => {
    if (an() !== aktiv) {
      umschalten();
      return;
    }
    messen();
    tfPruefen();
    anfordern();
  };
  let messenGeplant = 0;
  const spaeterMessen = () => {
    if (messenGeplant) return;
    messenGeplant = window.requestAnimationFrame(() => {
      messenGeplant = 0;
      neuMessen();
    });
  };
  window.addEventListener("resize", spaeterMessen);
  window.addEventListener("orientationchange", spaeterMessen);
  window.addEventListener("pageshow", spaeterMessen);
  // nach dem Drucken (dort entfallen die Animationen): Zeit-Bühnen wieder in den Zustand der Leseposition, ohne Ablauf
  window.addEventListener("afterprint", () => zeitStart(false));
  // Seitenhöhe ändert sich (Fragen aufgeklappt, Bilder geladen): nach dem Layout messen – dann ist es frisch
  if ("ResizeObserver" in window) new ResizeObserver(neuMessen).observe(document.body);

  messen();
  zeitStart(true);
  if (aktiv && ex) dekodieren(ex.b.el);
  zeichnen();
})();
