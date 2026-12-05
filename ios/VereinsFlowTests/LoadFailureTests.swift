import Foundation
import Testing

@testable import VereinsFlow

struct LoadFailureTests {
  @Test("Abgebrochene Aufrufe sind keine Fehler")
  func cancelled() {
    #expect(LoadFailure.Kind(errorDomain: NSURLErrorDomain, code: NSURLErrorCancelled) == nil)
    // „Frame load interrupted“: Der Aufruf wurde zum Download oder ging an eine andere App.
    #expect(LoadFailure.Kind(errorDomain: "WebKitErrorDomain", code: 102) == nil)
  }

  @Test(
    "Ohne Internet: „Keine Verbindung“",
    arguments: [
      NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost, NSURLErrorDataNotAllowed,
    ])
  func offline(code: Int) {
    #expect(LoadFailure.Kind(errorDomain: NSURLErrorDomain, code: code) == .offline)
  }

  @Test(
    "Server antwortet nicht: „nicht erreichbar“",
    arguments: [
      NSURLErrorCannotConnectToHost, NSURLErrorTimedOut, NSURLErrorCannotFindHost,
      NSURLErrorSecureConnectionFailed, NSURLErrorServerCertificateUntrusted,
    ])
  func serverUnreachable(code: Int) {
    #expect(LoadFailure.Kind(errorDomain: NSURLErrorDomain, code: code) == .serverUnreachable)
  }

  @Test("Unbekannte Fehler zeigen ebenfalls den Hinweis – nie eine leere Seite")
  func unknownError() {
    #expect(LoadFailure.Kind(errorDomain: "WebKitErrorDomain", code: 101) == .serverUnreachable)
    #expect(LoadFailure.Kind(errorDomain: "Irgendwas", code: 1) == .serverUnreachable)
  }

  @Test("Fehler des vorgeschalteten Proxys zählen als „nicht erreichbar“", arguments: [502, 503, 504])
  func proxyError(status: Int) {
    #expect(LoadFailure.Kind(httpStatus: status) == .serverUnreachable)
  }

  @Test("Alle anderen Antworten zeigt VereinsFlow selbst", arguments: [200, 302, 401, 403, 404, 500])
  func ownResponses(status: Int) {
    #expect(LoadFailure.Kind(httpStatus: status) == nil)
  }

  @Test("Jeder Hinweis hat Überschrift, Erklärung und Symbol", arguments: [LoadFailure.Kind.offline, .serverUnreachable])
  func texts(kind: LoadFailure.Kind) throws {
    let failure = LoadFailure(kind: kind, url: try #require(URL(string: "https://app.vereins-flow.com/")))
    #expect(!failure.title.isEmpty)
    #expect(!failure.message.isEmpty)
    #expect(!failure.symbolName.isEmpty)
  }

  @Test("Ohne Internet steht dort dasselbe wie auf der Offline-Seite der Web-Anwendung")
  func offlineTitle() throws {
    let url = try #require(URL(string: "https://app.vereins-flow.com/"))
    #expect(LoadFailure(kind: .offline, url: url).title == "Keine Verbindung")
  }
}

struct ResponseContentTests {
  @Test("Seiten zeigt die Webansicht", arguments: ["text/html", "TEXT/HTML", "application/xhtml+xml"])
  func pages(mimeType: String) {
    #expect(!ResponseContent.isFile(mimeType: mimeType, contentDisposition: nil, canShowInWebView: true))
    #expect(
      !ResponseContent.isFile(
        mimeType: mimeType, contentDisposition: "inline", canShowInWebView: true))
  }

  @Test(
    "Alles andere ist eine Datei für die Vorschau – auch was die Webansicht anzeigen könnte",
    arguments: ["application/pdf", "image/png", "text/calendar", "text/csv", "application/json", "text/plain"])
  func files(mimeType: String) {
    #expect(ResponseContent.isFile(mimeType: mimeType, contentDisposition: nil, canShowInWebView: true))
  }

  @Test(
    "„attachment“ ist immer eine Datei",
    arguments: ["attachment", "attachment; filename=\"mitglieder.csv\"", " Attachment; filename=x.html"])
  func attachments(contentDisposition: String) {
    #expect(
      ResponseContent.isFile(
        mimeType: "text/html", contentDisposition: contentDisposition, canShowInWebView: true))
  }

  @Test("Was die Webansicht nicht anzeigen kann, ist eine Datei")
  func notShowable() {
    #expect(
      ResponseContent.isFile(
        mimeType: "application/zip", contentDisposition: nil, canShowInWebView: false))
  }

  @Test("Ohne Angabe zur Art gilt die Antwort als Seite")
  func unknownType() {
    #expect(!ResponseContent.isFile(mimeType: nil, contentDisposition: nil, canShowInWebView: true))
  }
}
