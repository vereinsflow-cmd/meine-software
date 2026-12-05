import Foundation

/// Warum eine Seite nicht geladen werden konnte – mit den Worten für den Hinweis „Erneut versuchen“.
nonisolated struct LoadFailure: Equatable, Sendable {
  nonisolated enum Kind: Equatable, Sendable {
    /// Das Gerät hat keine Internetverbindung.
    case offline
    /// Der Server antwortet nicht – oder statt VereinsFlow nur der vorgeschaltete Proxy mit einem Fehler.
    case serverUnreachable

    /// Ordnet einen Ladefehler der Webansicht ein. `nil`: kein Fehler, den man zeigen muss – der Aufruf wurde nur
    /// abgebrochen, weil ein neuerer ihn ersetzt hat (-999) oder weil er zum Download wurde bzw. an eine andere App ging
    /// (WebKit 102, „Frame load interrupted“).
    init?(errorDomain: String, code: Int) {
      if errorDomain == NSURLErrorDomain, code == NSURLErrorCancelled { return nil }
      if errorDomain == "WebKitErrorDomain", code == 102 { return nil }
      self = errorDomain == NSURLErrorDomain && Self.offlineCodes.contains(code) ? .offline : .serverUnreachable
    }

    /// Antworten, mit denen ein Proxy meldet, dass die Anwendung dahinter nicht läuft (z. B. während eines Updates). Alle
    /// anderen Fehlerseiten zeigt VereinsFlow selbst.
    init?(httpStatus: Int) {
      guard [502, 503, 504].contains(httpStatus) else { return nil }
      self = .serverUnreachable
    }

    private static let offlineCodes: Set<Int> = [
      NSURLErrorNotConnectedToInternet,
      NSURLErrorNetworkConnectionLost,
      NSURLErrorDataNotAllowed,
      NSURLErrorInternationalRoamingOff,
      NSURLErrorCallIsActive,
    ]
  }

  let kind: Kind
  /// Die Adresse, die beim nächsten Versuch geladen wird.
  let url: URL

  var title: String {
    switch kind {
    case .offline: "Keine Verbindung"
    case .serverUnreachable: "VereinsFlow ist gerade nicht erreichbar"
    }
  }

  var message: String {
    switch kind {
    case .offline: "Prüfe deine Internetverbindung und versuche es noch einmal."
    case .serverUnreachable: "Versuche es in ein paar Minuten noch einmal."
    }
  }

  /// Name des Symbols (SF Symbols) über dem Hinweis.
  var symbolName: String {
    switch kind {
    case .offline: "wifi.slash"
    case .serverUnreachable: "exclamationmark.triangle"
    }
  }
}
