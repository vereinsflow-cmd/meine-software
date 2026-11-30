// VereinsFlow – Website, nur Startseite: Kapitel 4 „Funktionen“ („Nahaufnahme“, seit 28.11.2026) als Reiter nach
// WAI-ARIA Tabs mit automatischer Aktivierung. Klick, Pfeiltasten (auf/ab und links/rechts, am Ende im Umlauf), Pos1 und
// Ende wählen einen Bereich; mit Tab erreichbar ist nur der gewählte Reiter, danach sein Feld (tabindex 0). Das gewählte
// Feld trägt .ist-aktiv, die übrigen sind inert (kein Fokus, kein Vorlesen) und in site.css unsichtbar. Überblendet wird im
// CSS (Abschnitt 17, nur ohne „Bewegung reduzieren“ und ohne „Bewegung anhalten“) – sonst wechselt das Feld sofort. Die
// Übergänge gelten erst ab .ist-bereit, gesetzt nach dem Ereignis load (dann ist site.css sicher angewandt): Safari führt
// verzögerte Skripte mitunter aus, bevor die Stildatei greift – mit Übergängen von Anfang an liefen beim Laden alle Felder
// und Pillen einmal durch, und alle 13 Felder lägen kurz sichtbar übereinander. Klicks davor wechseln sofort.
// aria-orientation folgt der Anordnung der Pillen: am Rechner untereinander, unter 900 px umbrochen in Zeilen.
// Bilder erst beim Wählen (seit 29.11.2026, Befund T-01): Beim Start wandern src und srcset der Bilder (auch <source>) in
// den nicht gewählten Feldern nach data-src/data-srcset – sonst lüde der Browser beim Hinscrollen auch die Bilder der zwölf
// unsichtbaren Felder (am Handy gut 0,5 MB). Ihre Maße bleiben (width/height), die Bühne wird nicht niedriger. Vorgeladen
// wird, sobald der Zeiger auf einen Reiter kommt oder er den Fokus bekommt. Beim Wählen wechseln Reiter, aria-selected,
// tabindex und Fokus sofort; das Feld wechselt erst, wenn seine Bilder dekodiert sind (höchstens 300 ms) – so blendet nie
// ein leeres Bild auf. Sind sie schon da, wechselt es im selben Augenblick wie bisher. Ist ein Bild nach 300 ms noch
// nicht da (langsames Netz), steht es bis zum Laden unsichtbar (.ist-ladend) und blendet dann ein (site.css Abschnitt 17).
// Vor dem Drucken (alle Felder untereinander) kommen alle Bilder zurück.
// Ohne JavaScript gibt es keine Reiter: Alle dreizehn Felder stehen untereinander, mit allen Bildern (site.css Abschnitt 8,
// html ohne .js). Keine Bibliotheken, keine eigenen Netzwerkzugriffe, keine Inline-Stile.
(() => {
  const nah = document.querySelector("[data-funktionen]");
  const liste = nah?.querySelector('[role="tablist"]');
  if (!liste) return;
  const reiter = [...liste.querySelectorAll('[role="tab"]')];
  const felder = reiter.map((r) => document.getElementById(r.getAttribute("aria-controls")));
  if (!reiter.length || felder.some((f) => !f)) return;

  // Bilder eines Felds zurückstellen (Start) bzw. laden (Wählen, Vorladen, Drucken); in der Reihenfolge des Dokuments, also
  // <source> vor <img> und srcset vor src – der Browser wählt dann einmal die passende Datei
  const bilderVon = (feld) => [...feld.querySelectorAll("img, source")];
  const zurueckstellen = (feld) => {
    for (const el of bilderVon(feld)) {
      for (const a of ["srcset", "src"]) {
        if (!el.hasAttribute(a)) continue;
        el.dataset[a] = el.getAttribute(a);
        el.removeAttribute(a);
      }
    }
  };
  const laden = (feld) => {
    for (const el of bilderVon(feld)) {
      if (!("src" in el.dataset) && !("srcset" in el.dataset)) continue;
      if (el instanceof HTMLImageElement) el.loading = "eager";
      for (const a of ["srcset", "src"]) {
        if (!(a in el.dataset)) continue;
        el.setAttribute(a, el.dataset[a]);
        delete el.dataset[a];
      }
    }
  };
  // Warten, bis die Bilder des Felds dekodiert sind (höchstens 300 ms); null = alles schon da, sofort wechseln
  const HOECHSTENS = 300;
  const dekodiert = (feld) => {
    const offen = [...feld.querySelectorAll("img")].filter((img) => !(img.complete && img.naturalWidth > 0));
    if (!offen.length) return null;
    return Promise.race([Promise.all(offen.map((img) => img.decode().catch(() => {}))), new Promise((fertig) => setTimeout(fertig, HOECHSTENS))]);
  };

  // Bilder, die beim Wechsel noch laden: bis dahin unsichtbar statt halb gezeichnet
  const spaeteBilder = (feld) => {
    for (const img of feld.querySelectorAll("img")) {
      if (img.complete && img.naturalWidth > 0) continue;
      img.classList.add("ist-ladend");
      const da = () => img.classList.remove("ist-ladend");
      img.addEventListener("load", da, { once: true });
      img.addEventListener("error", da, { once: true });
    }
  };

  const reiterSetzen = (i) =>
    reiter.forEach((r, j) => {
      r.setAttribute("aria-selected", String(i === j));
      r.tabIndex = i === j ? 0 : -1;
    });
  const feldZeigen = (i) =>
    felder.forEach((f, j) => {
      f.classList.toggle("ist-aktiv", i === j);
      f.inert = i !== j;
    });
  let wahl = 0; // zählt die Wahlen mit: Nur die letzte zeigt ihr Feld, wenn ihre Bilder fertig sind
  const waehle = (i, fokus) => {
    reiterSetzen(i);
    if (fokus) reiter[i].focus({ preventScroll: true });
    laden(felder[i]);
    const nr = ++wahl;
    const warten = dekodiert(felder[i]);
    if (!warten) feldZeigen(i);
    else
      warten.then(() => {
        if (nr !== wahl) return;
        spaeteBilder(felder[i]);
        feldZeigen(i);
      });
  };

  reiter.forEach((r, i) => {
    r.addEventListener("click", () => waehle(i, false));
    r.addEventListener("pointerenter", () => laden(felder[i]));
    r.addEventListener("focus", () => laden(felder[i]));
  });
  liste.addEventListener("keydown", (e) => {
    const jetzt = reiter.indexOf(document.activeElement);
    if (jetzt < 0 || e.altKey || e.ctrlKey || e.metaKey) return;
    let n = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") n = (jetzt + 1) % reiter.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") n = (jetzt - 1 + reiter.length) % reiter.length;
    else if (e.key === "Home") n = 0;
    else if (e.key === "End") n = reiter.length - 1;
    if (n === null) return;
    e.preventDefault();
    waehle(n, true);
  });

  const schmal = window.matchMedia("(max-width: 899px)");
  const ausrichten = () => liste.setAttribute("aria-orientation", schmal.matches ? "horizontal" : "vertical");
  schmal.addEventListener("change", ausrichten);
  ausrichten();
  felder.forEach((f) => {
    f.tabIndex = 0;
  });
  // Start: der gewählte Reiter aus dem HTML; die Bilder der übrigen Felder zurückstellen (die des gewählten laden wie
  // bisher erst beim Hinscrollen, loading=lazy)
  const start = Math.max(0, reiter.findIndex((r) => r.getAttribute("aria-selected") === "true"));
  felder.forEach((f, j) => j !== start && zurueckstellen(f));
  reiterSetzen(start);
  feldZeigen(start);
  window.addEventListener("beforeprint", () => felder.forEach(laden));
  // Übergänge erst nach load und einem Bild: Stil und Lage aller Felder vorher berechnen (offsetHeight), damit beim
  // Setzen von .ist-bereit kein Übergang beginnt
  const bereit = () =>
    requestAnimationFrame(() => {
      void nah.offsetHeight;
      nah.classList.add("ist-bereit");
    });
  if (document.readyState === "complete") bereit();
  else window.addEventListener("load", bereit, { once: true });
})();
