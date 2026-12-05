import Foundation

/// Mit welchem VereinsFlow-Server die App spricht.
///
/// Die App ist eine Hülle um die Web-Anwendung (wie die Android-App, siehe android/README.md): Sie lädt die Startadresse und
/// behält nur Seiten derselben Herkunft im eigenen Fenster (`NavigationPolicy`).
nonisolated struct AppEnvironment: Equatable, Sendable {
  /// Die erste Seite. Die Web-Anwendung leitet von dort selbst weiter – angemeldet zum Dashboard, sonst zur Anmeldung.
  let startURL: URL
  /// Herkunft der Startadresse: Was dazugehört, ist VereinsFlow.
  let origin: WebOrigin

  /// `nil`, wenn die Adresse keine Webadresse ist (http oder https mit Host).
  init?(startURL: URL) {
    guard let origin = WebOrigin(startURL) else { return nil }
    self.startURL = startURL
    self.origin = origin
  }

  // Beide Adressen stehen fest im Quelltext und sind gültige Webadressen – deshalb die Ausrufezeichen.

  /// Die veröffentlichte App spricht immer mit dem Produktionsserver.
  static let production = AppEnvironment(startURL: URL(string: "https://app.vereins-flow.com")!)!
  /// Entwicklung: VereinsFlow auf diesem Mac (`Start-VereinsFlow.command`). Der Simulator erreicht den Mac unter `localhost`.
  static let development = AppEnvironment(startURL: URL(string: "http://localhost:3000")!)!

  /// Umgebungsvariable, mit der ein Entwicklungs-Build einen anderen Server lädt (z. B. `http://localhost:3400`), siehe
  /// ios/README.md. Die veröffentlichte App beachtet sie nicht.
  static let overrideVariable = "VF_START_URL"

  static func resolve(isDebugBuild: Bool, processEnvironment: [String: String]) -> AppEnvironment {
    guard isDebugBuild else { return .production }
    if let text = processEnvironment[overrideVariable],
      let url = URL(string: text),
      let custom = AppEnvironment(startURL: url)
    {
      return custom
    }
    return .development
  }

  /// Die Umgebung dieser App: fest je Build-Konfiguration (Debug oder Release).
  static let current: AppEnvironment = {
    #if DEBUG
      resolve(isDebugBuild: true, processEnvironment: ProcessInfo.processInfo.environment)
    #else
      resolve(isDebugBuild: false, processEnvironment: [:])
    #endif
  }()

  /// Erkennungszeichen im User-Agent, z. B. `VereinsFlow-iOS/1.0.0`. Daran erkennt die Web-Anwendung die iPhone-App
  /// (`src/lib/app-mode.ts`) – etwa, um dort keine Anleitung „Zum Home-Bildschirm“ zu zeigen.
  static let userAgentProduct = "VereinsFlow-iOS"

  static func userAgentToken(appVersion: String?) -> String {
    "\(userAgentProduct)/\(appVersion ?? "0")"
  }
}
