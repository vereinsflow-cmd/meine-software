import Foundation

/// Entscheidet, was mit einem Seitenaufruf geschieht.
///
/// Grundsatz: Im Fenster der App läuft nur VereinsFlow selbst (dieselbe Herkunft wie die Startadresse). Fremde Websites
/// öffnen sich im Browser-Blatt darüber, E-Mail-Adressen und Telefonnummern in der zuständigen App – alles andere gar nicht.
/// So bleibt die Anmeldung der App bei VereinsFlow, und keine fremde Seite erscheint je im Gewand der App.
nonisolated struct NavigationPolicy: Sendable {
  /// Wohin ein Aufruf zielt.
  nonisolated enum Target: Sendable {
    /// Die Seite selbst.
    case mainFrame
    /// Ein Rahmen, der in die Seite eingebettet ist.
    case subframe
    /// Ein neues Fenster (`target="_blank"`, `window.open`) – die App hat nur eines.
    case newWindow
  }

  nonisolated enum Decision: Equatable, Sendable {
    /// In der App laden.
    case allow
    /// Im Browser-Blatt über der App öffnen (fremde Website oder neues Fenster).
    case openInBrowser(URL)
    /// An die zuständige App übergeben (E-Mail, Anruf, SMS).
    case openInSystem(URL)
    /// Nicht laden.
    case block
  }

  let appOrigin: WebOrigin

  func decision(for url: URL, target: Target) -> Decision {
    guard let scheme = url.scheme?.lowercased() else { return .block }
    if Self.systemSchemes.contains(scheme) { return .openInSystem(url) }
    // Leere Seite: Damit beginnt jeder Rahmen. Als neues Fenster (`window.open("")`) gibt es sie nicht – die Seite erfährt
    // das und bietet ihren eigenen Ersatz an (z. B. „Codes kopieren“ statt des Druckfensters).
    if scheme == "about" { return target == .newWindow ? .block : .allow }
    guard let origin = WebOrigin(url) else { return .block }
    switch target {
    case .mainFrame:
      return origin == appOrigin ? .allow : .openInBrowser(url)
    case .subframe:
      // Was eine Seite einbetten darf, regelt ihre eigene Sicherheitsrichtlinie (CSP) – VereinsFlow erlaubt nur sich selbst.
      return .allow
    case .newWindow:
      return .openInBrowser(url)
    }
  }

  /// Gehört die Adresse zu VereinsFlow? Nur von dort lädt die App Dateien herunter und nur dorthin lädt sie nach einem
  /// Fehler erneut.
  func isAppURL(_ url: URL) -> Bool {
    WebOrigin(url) == appOrigin
  }

  private static let systemSchemes: Set<String> = ["mailto", "tel", "sms"]
}
