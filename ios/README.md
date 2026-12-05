# iPhone-App (Xcode-Projekt)

Die iPhone-App ist eine **Hülle um die Web-Anwendung** – dasselbe Prinzip wie die [Android-App](../android/README.md): Sie zeigt
`https://app.vereins-flow.com` bildschirmfüllend in einer Webansicht (WKWebView), ohne Adresszeile, mit eigenem Symbol. Die App
enthält VereinsFlow nicht selbst – Updates der Web-Anwendung sind sofort in der App, ohne neue Store-Version. Ohne laufenden
Server zeigt sie einen Hinweis mit „Erneut versuchen“.

| Wert              | Stand                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------- |
| Bundle-ID         | `com.vereinsflow.app` (in App Store Connect später nicht mehr änderbar)                           |
| Version           | 1.0.0 (Build 1) – `MARKETING_VERSION` und `CURRENT_PROJECT_VERSION` in den Build-Einstellungen    |
| Mindestversion    | iOS 17                                                                                            |
| Geräte            | nur iPhone (`TARGETED_DEVICE_FAMILY = 1`), Hoch- und Querformat                                   |
| Sprache           | Deutsch (wie die Web-Anwendung)                                                                   |
| Gebaut mit        | Xcode 27, Swift 6 – ohne fremde Pakete                                                            |
| Startsymbol       | aus dem Logo-Paket (`docs/brand/vereinsflow-logo-paket/04-app-ios`), siehe [Symbole](#symbole)    |
| Erkennungszeichen | User-Agent endet auf `VereinsFlow-iOS/<Version>` – daran erkennt die Web-Anwendung die iPhone-App |

Das iPad ist bewusst (noch) nicht dabei: Unterstützt eine veröffentlichte App einmal das iPad, lässt sich das nicht mehr
zurücknehmen. Zum Einschalten genügt `TARGETED_DEVICE_FAMILY = "1,2"` – dann verlangt der App Store auch iPad-Screenshots.

## Was die App über die Webansicht hinaus tut

| Aufgabe                         | Wie                                                                                                                                                                                |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nur VereinsFlow im Fenster      | `NavigationPolicy`: Seiten derselben Herkunft bleiben in der App; fremde Websites und neue Fenster öffnen sich im Browser-Blatt darüber, E-Mail und Telefon in der zuständigen App |
| Server nicht erreichbar         | `LoadFailure`: Hinweis „Keine Verbindung“ bzw. „nicht erreichbar“ mit „Erneut versuchen“ statt einer weißen Seite                                                                  |
| Dateien (Export, PDF, Kalender) | werden heruntergeladen und in der Vorschau von iOS gezeigt (Teilen: sichern, weitergeben, drucken); nach dem Schließen gelöscht – es bleiben keine Vereinsdaten auf dem Gerät      |
| Drucken                         | `PrintBridge`: `window.print()` der Seite öffnet den Druckdialog von iOS (AirPrint), gedruckt wird mit den Druckregeln der Seite                                                   |
| Rückfragen der Seite            | `alert` und `confirm` erscheinen als Hinweisfenster                                                                                                                                |
| Statusleiste                    | Schrift hell oder dunkel nach der Farbe, die die Seite für ihre Kopfzeile meldet (`theme-color`) – auch wenn in VereinsFlow „Hell“ oder „Dunkel“ fest gewählt ist                  |
| Start                           | Startbild mit dem Zeichen, danach dieselbe Ansicht mit Ladeanzeige, bis VereinsFlow geladen ist                                                                                    |
| Foto aufnehmen beim Hochladen   | Texte für Kamera, Mikrofon und „In Fotos sichern“ stehen in den Build-Einstellungen (`INFOPLIST_KEY_NS…UsageDescription`)                                                          |

Ränder für Statusleiste, Kamera-Aussparung und Home-Indikator hält die Web-Anwendung selbst frei (`viewport-fit=cover`,
`--safe-*` in `src/app/globals.css`); die Webansicht reicht deshalb bis an den Bildschirmrand.

**Push-Benachrichtigungen gibt es in der iPhone-App noch nicht.** Web-Push (wie im Browser und in der Android-App) funktioniert
in einer Webansicht nicht; nötig ist Apples Push-Dienst (APNs) als weiterer Versandweg im Server. Bis dahin lässt die
Web-Anwendung den Push-Schalter im Profil weg, wenn sie in der iPhone-App läuft (`isIosAppUserAgent` in `src/lib/app-mode.ts`).
Benachrichtigungen in der Anwendung und per E-Mail funktionieren wie überall.

## Im Simulator ausprobieren

Voraussetzung: Xcode. Ein Apple-Entwicklerkonto braucht es dafür nicht.

1. VereinsFlow auf dem Mac starten (`Start-VereinsFlow.command` bzw. `npm run dev:all`) – es läuft dann unter
   `http://localhost:3000`.
2. `ios/VereinsFlow.xcodeproj` in Xcode öffnen, oben ein iPhone als Ziel wählen und auf ▶ drücken (⌘R).

Der Entwicklungs-Build (Debug) lädt `http://localhost:3000`; der Simulator erreicht den Mac unter `localhost`. Ein anderer Server
lässt sich über die Umgebungsvariable `VF_START_URL` wählen: in Xcode unter _Product → Scheme → Edit Scheme → Run → Arguments_
den vorbereiteten Eintrag einschalten und anpassen. Die veröffentlichte App (Release) beachtet die Variable nicht und lädt immer
`https://app.vereins-flow.com`.

Auf der Kommandozeile:

```bash
cd ios
xcodebuild -project VereinsFlow.xcodeproj -scheme VereinsFlow \
  -destination 'platform=iOS Simulator,name=iPhone 18 Pro' -derivedDataPath build build   # App bauen
xcodebuild -project VereinsFlow.xcodeproj -scheme VereinsFlow \
  -destination 'platform=iOS Simulator,name=iPhone 18 Pro' -derivedDataPath build test    # Tests
```

Die Tests (`VereinsFlowTests`, Swift Testing) prüfen die Regeln ohne Oberfläche: welche Adressen in der App bleiben, welcher
Server geladen wird, wann ein Ladefehler gezeigt wird, Dateinamen von Downloads und die Schrift der Statusleiste.

**Auf einem echten iPhone** ist die App noch nicht ausprobiert. Dafür braucht es in Xcode ein Team unter _Signing &
Capabilities_ (mit kostenloser Apple-ID läuft die App jeweils 7 Tage) und einen Server, den das iPhone erreicht – `localhost`
ist dort das iPhone selbst.

## Aufbau

| Ordner / Datei                 | Inhalt                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VereinsFlow/App/`             | Einstieg (`AppDelegate`, `SceneDelegate`) und `AppEnvironment` (welcher Server, Erkennungszeichen)                                                           |
| `VereinsFlow/Web/`             | `WebViewController` (die eine Ansicht der App) und ihre Bausteine                                                                                            |
| `VereinsFlow/Assets.xcassets/` | Startsymbol, Akzentfarbe (Vereinsblau), Startbild (Zeichen und Grund, hell und dunkel)                                                                       |
| `Config/Info-*.plist`          | Startbild; nur im Debug zusätzlich die Erlaubnis, den eigenen Mac ohne HTTPS zu laden. Alle übrigen Angaben erzeugt Xcode aus den Build-Einstellungen        |
| `VereinsFlowTests/`            | Tests                                                                                                                                                        |
| `VereinsFlow.xcodeproj/`       | Projekt. Die Ordner `VereinsFlow` und `VereinsFlowTests` sind mit dem Dateisystem verbunden: Neue Dateien dort gehören ohne Eintrag in der Projektdatei dazu |

## Symbole

`Assets.xcassets/AppIcon.appiconset` ist eine Kopie von `docs/brand/vereinsflow-logo-paket/04-app-ios/AppIcon.appiconset` (für
kleine Größen eigene, vereinfachte Fassungen des Zeichens – siehe `LIESMICH.md` im Logo-Paket). Das Zeichen des Startbilds
(`LaunchLogo`, 120 pt) stammt aus `01-logo/png/vereinsflow-symbol.png` (hell) und `vereinsflow-symbol-weiss.png` (dunkel),
verkleinert mit `sips -Z` auf 120, 240 und 360 px. Ändert sich das Logo, beides neu erzeugen.

## Bis zum App Store fehlt

- **Server mit HTTPS** unter `app.vereins-flow.com` – wie bei der Android-App die Voraussetzung für alles Weitere
  ([deploy/README.md](../deploy/README.md)).
- **Apple Developer Program** (99 US$ pro Jahr; als Einzelperson ohne D-U-N-S-Nummer, mindestens 18 Jahre) – für TestFlight, den
  App Store und die Push-Schlüssel. Danach in Xcode das Team eintragen.
- **Push über APNs** (Server und App) – eigener Arbeitsschritt, braucht das Entwicklerkonto.
- **App Review**: Datenschutzerklärung der Plattform, Demo-Zugang für die Prüfer, Angaben zur App-Privatsphäre, Screenshots.
  Apple lehnt Apps ab, die nur eine Website verpacken (Richtlinie 4.2) – Druck, Dateivorschau, eigene Fehleranzeige und vor allem
  Push sind die Antwort darauf; eine Garantie gibt es nicht.
- **Universal Links** (Links aus E-Mails öffnen die App): Datei `apple-app-site-association` auf dem Server und die Fähigkeit
  „Associated Domains“ – ebenfalls erst mit Entwicklerkonto.
- **Gerätetest** auf einem echten iPhone gegen den Server.
