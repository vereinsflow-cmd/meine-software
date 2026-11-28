// VereinsFlow – Website, nur Startseite: Kapitel 4 „Funktionen“ („Nahaufnahme“, seit 28.11.2026) als Reiter nach
// WAI-ARIA Tabs mit automatischer Aktivierung. Klick, Pfeiltasten (auf/ab und links/rechts, am Ende im Umlauf), Pos1 und
// Ende wählen einen Bereich; mit Tab erreichbar ist nur der gewählte Reiter, danach sein Feld (tabindex 0). Das gewählte
// Feld trägt .ist-aktiv, die übrigen sind inert (kein Fokus, kein Vorlesen) und in site.css unsichtbar. Überblendet wird im
// CSS (Abschnitt 17, nur ohne „Bewegung reduzieren“ und ohne „Bewegung anhalten“) – sonst wechselt das Feld sofort. Die
// Übergänge gelten erst ab .ist-bereit, gesetzt nach dem Ereignis load (dann ist site.css sicher angewandt): Safari führt
// verzögerte Skripte mitunter aus, bevor die Stildatei greift – mit Übergängen von Anfang an liefen beim Laden alle Felder
// und Pillen einmal durch, und alle 13 Felder lägen kurz sichtbar übereinander. Klicks davor wechseln sofort.
// aria-orientation folgt der Anordnung der Pillen: am Rechner untereinander, unter 900 px umbrochen in Zeilen.
// Ohne JavaScript gibt es keine Reiter: Alle dreizehn Felder stehen untereinander (site.css Abschnitt 8, html ohne .js).
// Keine Bibliotheken, keine Netzwerkzugriffe, keine Inline-Stile.
(() => {
  const nah = document.querySelector("[data-funktionen]");
  const liste = nah?.querySelector('[role="tablist"]');
  if (!liste) return;
  const reiter = [...liste.querySelectorAll('[role="tab"]')];
  const felder = reiter.map((r) => document.getElementById(r.getAttribute("aria-controls")));
  if (!reiter.length || felder.some((f) => !f)) return;

  const waehle = (i, fokus) => {
    reiter.forEach((r, j) => {
      const an = i === j;
      r.setAttribute("aria-selected", String(an));
      r.tabIndex = an ? 0 : -1;
      felder[j].classList.toggle("ist-aktiv", an);
      felder[j].inert = !an;
    });
    if (fokus) reiter[i].focus({ preventScroll: true });
  };

  reiter.forEach((r, i) => r.addEventListener("click", () => waehle(i, false)));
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
  waehle(Math.max(0, reiter.findIndex((r) => r.getAttribute("aria-selected") === "true")), false);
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
