import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/session-cookie";

/**
 * Proxy (früher "Middleware") – läuft vor jeder Seite. Aufgaben:
 *  1. Content-Security-Policy mit frischem Nonce je Anfrage (Schutz vor XSS).
 *  2. Request-ID zur Zuordnung von Protokolleinträgen.
 *  3. Optimistische Weiterleitung nicht angemeldeter Besucher auf die Anmeldeseite.
 *
 * WICHTIG: Punkt 3 prüft nur, ob ein Cookie vorhanden ist – NICHT, ob die Sitzung gültig ist.
 * Die eigentliche Prüfung (Sitzung, Verein, Berechtigung) passiert serverseitig in jeder Seite,
 * Server Action und Route (`requirePageContext`, `requireTenantContext`). Der Proxy ist nur eine Komfortschicht.
 */

const PUBLIC_PATHS = [
  "/anmelden",
  // Zweiter Schritt mit Zwei-Faktor: noch ohne Sitzung (die Seite prüft das Zwischenstands-Cookie selbst).
  "/anmelden/bestaetigen",
  "/registrieren",
  "/passwort-vergessen",
  "/passwort-zuruecksetzen",
  "/impressum",
  "/datenschutzerklaerung",
  // Anleitung zur Kontolöschung: Google Play verlangt sie ohne Anmeldung (ihre Adresse steht in der Play Console). Reiner Text
  // ohne Vereins- oder Personendaten.
  "/konto-loeschen",
  // App-Ansicht: Der Service Worker wird schon auf der Anmeldeseite registriert (eine Weiterleitung ließe die Registrierung
  // scheitern), die Offline-Seite lädt er bei der Installation ohne Anmeldung vor, und Android prüft die Verknüpfung mit der
  // App ebenfalls ohne Cookie. Alle drei enthalten keine Vereins- oder Personendaten.
  "/sw.js",
  "/offline.html",
  "/.well-known/assetlinks.json",
  // Ersteinrichtung der leeren lokalen Version – die Seite selbst prüft, ob sie noch offen ist (sonst → Anmeldung).
  "/einrichten",
];
// „/beitreten/<Schlüssel>“: Antrag „Mitglied werden“ über den QR-Code des Vereins – gerade für Menschen ohne Konto.
// „/rundschreiben/abmelden/<Schlüssel>“: Abmeldelink aus Rundschreiben-Mails an Mitglieder ohne Konto (ADR-0031).
const PUBLIC_PREFIXES = ["/einladung/", "/beitreten/", "/rundschreiben/abmelden/"];

function isPublic(pathname: string): boolean {
  return (
    PUBLIC_PATHS.includes(pathname) || PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

function buildCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV === "development";
  const directives = [
    "default-src 'self'",
    // 'strict-dynamic': Skripte, die ein vertrauenswürdiges (mit Nonce versehenes) Skript nachlädt, sind erlaubt.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Stile: eigene Stylesheets sowie Inline-Stile (<style>-Elemente und style-Attribute) sind erlaubt. Bibliotheken wie Sonner
    // (Meldungen) und Radix (Scroll-Sperre bei geöffneten Dialogen) fügen ihre Stile zur Laufzeit als <style>-Element ein und
    // können keinen Nonce tragen; mit einem strengen style-src blieben Meldungen ungestaltet und Dialoge ohne Scroll-Sperre –
    // das fällt nur im Produktionsbetrieb auf (siehe tests/prod-smoke). Die entscheidende Grenze gegen XSS ist script-src
    // (Nonce + 'strict-dynamic'); Inline-Stile sind dagegen ein geringes Risiko, zumal die Anwendung keine HTML-Einschleusung zulässt.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    // Service Worker (public/sw.js) nur von der eigenen Adresse. Ohne diese Angabe gälte für ihn script-src – und dort hebt
    // 'strict-dynamic' das 'self' auf, der Browser würde die Registrierung blockieren. Das Manifest ebenfalls nur von hier
    // (sonst über default-src 'self' abgedeckt, hier ausdrücklich, damit es nicht an default-src hängt).
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ];
  return directives.join("; ");
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (!isPublic(pathname) && !request.cookies.has(SESSION_COOKIE_NAME)) {
    const loginUrl = new URL("/anmelden", request.url);
    // Nur interne Pfade als Rücksprungziel – verhindert Open-Redirects.
    if (pathname !== "/" && pathname.startsWith("/") && !pathname.startsWith("//")) {
      loginUrl.searchParams.set("next", `${pathname}${search}`);
    }
    return NextResponse.redirect(loginUrl);
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = buildCsp(nonce);
  const requestId = crypto.randomUUID();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-request-id", requestId);
  // Next.js liest den Nonce aus dem CSP-Header der Anfrage und versieht damit die eigenen Skripte.
  requestHeaders.set("Content-Security-Policy", csp);
  // Aufgerufene Seite – Seiten kennen ihren Pfad sonst nicht. Genutzt, um während der Einrichtung eines neuen Vereins
  // nur den Assistenten zu zeigen (`server/tenancy/setup-gate.ts`). Das ist Benutzerführung, keine Rechteprüfung.
  requestHeaders.set("x-vf-pathname", pathname);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("x-request-id", requestId);
  return response;
}

export const config = {
  matcher: [
    // Nicht für API-Routen (eigene Authentifizierung), statische Dateien und Prefetches. Dazu gehören App-Symbole und das
    // Web-App-Manifest: Browser laden sie ohne Anmelde-Cookie – eine Weiterleitung zur Anmeldung ließe sie ins Leere laufen.
    {
      source:
        "/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
