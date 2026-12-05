import Foundation

/// Was die App gerade zeigt – und wie sich das mit den Rückmeldungen der Webansicht ändert. Reine Logik ohne Oberfläche,
/// damit sich jeder Ablauf prüfen lässt (VereinsFlowTests/PageStateTests.swift).
nonisolated struct PageState: Equatable, Sendable {
  nonisolated enum Phase: Equatable, Sendable {
    /// Die erste Seite lädt, oder ein neuer Versuch läuft: Zeichen und Ladeanzeige.
    case loading
    /// VereinsFlow ist zu sehen.
    case page
    /// Die Seite ließ sich nicht laden: Hinweis mit „Erneut versuchen“.
    case failed(LoadFailure)
  }

  private(set) var phase = Phase.loading
  /// Ob die Webansicht schon einmal eine Seite fertig geladen hat. Sie steht dann weiter darunter, auch wenn gerade die
  /// Ladeanzeige oder ein Hinweis zu sehen ist.
  private(set) var hasPage = false

  /// Eine Seite ist fertig geladen.
  mutating func pageFinished() {
    hasPage = true
    phase = .page
  }

  /// Eine Seite ließ sich nicht laden.
  mutating func loadFailed(_ failure: LoadFailure) {
    phase = .failed(failure)
  }

  /// Ein Aufruf endete ohne neue Seite: Er wurde abgebrochen, zum Download oder ging an den Browser bzw. eine andere App.
  /// Läuft gerade die Ladeanzeige, bliebe sie sonst für immer stehen – dann zurück zur vorhandenen Seite oder, wenn es noch
  /// keine gibt (erster Aufruf), zum Hinweis `fallback`. Eine sichtbare Seite und ein sichtbarer Hinweis bleiben.
  mutating func loadEndedWithoutPage(fallback: LoadFailure) {
    guard phase == .loading else { return }
    phase = hasPage ? .page : .failed(fallback)
  }

  /// „Erneut versuchen“.
  mutating func retry() {
    phase = .loading
  }
}
