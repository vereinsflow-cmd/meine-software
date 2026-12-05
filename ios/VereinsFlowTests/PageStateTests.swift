import Foundation
import Testing

@testable import VereinsFlow

struct PageStateTests {
  private let fallback: LoadFailure
  private let offline: LoadFailure

  init() throws {
    let start = try #require(URL(string: "https://app.vereins-flow.com/"))
    let export = try #require(URL(string: "https://app.vereins-flow.com/api/members/export"))
    fallback = LoadFailure(kind: .serverUnreachable, url: start)
    offline = LoadFailure(kind: .offline, url: export)
  }

  @Test("Start: Ladeanzeige, nach der ersten Seite VereinsFlow")
  func firstPage() {
    var state = PageState()
    #expect(state.phase == .loading)
    #expect(!state.hasPage)
    state.pageFinished()
    #expect(state.phase == .page)
    #expect(state.hasPage)
  }

  @Test("Der erste Aufruf endet ohne Seite (z. B. Weiterleitung nach außen): Hinweis statt endloser Ladeanzeige")
  func firstLoadEndsWithoutPage() {
    var state = PageState()
    state.loadEndedWithoutPage(fallback: fallback)
    #expect(state.phase == .failed(fallback))
  }

  @Test("Ein Download aus der Seite heraus lässt die Seite stehen")
  func downloadKeepsPage() {
    var state = PageState()
    state.pageFinished()
    state.loadEndedWithoutPage(fallback: fallback)
    #expect(state.phase == .page)
  }

  @Test("Erneut versuchen, und der Aufruf wird zum Download: zurück zur Seite statt endloser Ladeanzeige")
  func retryBecomesDownload() {
    var state = PageState()
    state.pageFinished()
    state.loadFailed(offline)
    #expect(state.phase == .failed(offline))
    state.retry()
    #expect(state.phase == .loading)
    state.loadEndedWithoutPage(fallback: fallback)
    #expect(state.phase == .page)
  }

  @Test("Ein sichtbarer Hinweis bleibt, wenn danach noch ein Abbruch gemeldet wird")
  func failureStays() {
    var state = PageState()
    state.loadFailed(fallback)
    state.loadEndedWithoutPage(fallback: offline)
    #expect(state.phase == .failed(fallback))
  }

  @Test("Erneut versuchen mit Erfolg zeigt die Seite")
  func retrySucceeds() {
    var state = PageState()
    state.loadFailed(fallback)
    state.retry()
    state.pageFinished()
    #expect(state.phase == .page)
  }
}
