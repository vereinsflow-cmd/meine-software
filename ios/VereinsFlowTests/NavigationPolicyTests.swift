import Foundation
import Testing

@testable import VereinsFlow

/// Im Fenster der App läuft nur VereinsFlow selbst – alles andere öffnet sich außerhalb oder gar nicht.
struct NavigationPolicyTests {
  private let policy: NavigationPolicy

  init() throws {
    let appURL = try #require(URL(string: "https://vereins-flow.app"))
    let appOrigin = try #require(WebOrigin(appURL))
    policy = NavigationPolicy(appOrigin: appOrigin)
  }

  @Test(
    "Seiten von VereinsFlow bleiben in der App",
    arguments: [
      "https://vereins-flow.app/",
      "https://vereins-flow.app/dashboard?reiter=finanzen#oben",
      "https://Vereins-Flow.APP:443/profil",
    ])
  func appPages(address: String) throws {
    let url = try #require(URL(string: address))
    #expect(policy.decision(for: url, target: .mainFrame) == .allow)
    #expect(policy.isAppURL(url))
  }

  @Test(
    "Fremde Websites öffnen sich im Browser-Blatt – auch solche, die VereinsFlow nur ähneln",
    arguments: [
      "https://vereins-flow.com/",
      "https://www.bundesbank.de/de/aufgaben",
      "https://vereins-flow.app.beispiel.example/anmelden",
      "https://vereins-flow.app@beispiel.example/anmelden",
      "https://vereins-flow.app:8443/",
      "http://vereins-flow.app/",
    ])
  func foreignPages(address: String) throws {
    let url = try #require(URL(string: address))
    #expect(policy.decision(for: url, target: .mainFrame) == .openInBrowser(url))
    #expect(!policy.isAppURL(url))
  }

  @Test("Ein neues Fenster gibt es nicht: Auch eigene Seiten öffnen sich dann im Browser-Blatt")
  func newWindow() throws {
    let own = try #require(URL(string: "https://vereins-flow.app/datenschutzerklaerung"))
    let foreign = try #require(URL(string: "https://www.geonames.org"))
    #expect(policy.decision(for: own, target: .newWindow) == .openInBrowser(own))
    #expect(policy.decision(for: foreign, target: .newWindow) == .openInBrowser(foreign))
  }

  @Test(
    "E-Mail, Anruf und SMS gehen an die zuständige App",
    arguments: ["mailto:vorstand@tsv-musterstadt.example", "tel:+4930123456", "sms:+4930123456"])
  func systemLinks(address: String) throws {
    let url = try #require(URL(string: address))
    for target in [NavigationPolicy.Target.mainFrame, .subframe, .newWindow] {
      #expect(policy.decision(for: url, target: target) == .openInSystem(url))
    }
  }

  @Test(
    "Alles andere wird nicht geladen",
    arguments: [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "data:text/html,hallo",
      "blob:https://vereins-flow.app/5b0d6b1e",
      "ftp://vereins-flow.app/datei",
      "itms-apps://apps.apple.com/app/id1",
      "vereinsflow://dashboard",
    ])
  func blocked(address: String) throws {
    let url = try #require(URL(string: address))
    for target in [NavigationPolicy.Target.mainFrame, .subframe, .newWindow] {
      #expect(policy.decision(for: url, target: target) == .block)
    }
    #expect(!policy.isAppURL(url))
  }

  @Test("Die leere Seite ist erlaubt – aber nicht als neues Fenster")
  func blankPage() throws {
    let blank = try #require(URL(string: "about:blank"))
    #expect(policy.decision(for: blank, target: .mainFrame) == .allow)
    #expect(policy.decision(for: blank, target: .subframe) == .allow)
    #expect(policy.decision(for: blank, target: .newWindow) == .block)
    #expect(!policy.isAppURL(blank))
  }

  @Test("Eingebettete Rahmen regelt die Sicherheitsrichtlinie der Seite, nicht die App")
  func subframes() throws {
    let foreign = try #require(URL(string: "https://beispiel.example/eingebettet"))
    #expect(policy.decision(for: foreign, target: .subframe) == .allow)
  }
}

struct WebOriginTests {
  @Test("Schema, Host und Port – ohne Angabe gilt der übliche Port")
  func parts() throws {
    let origin = try webOrigin(of: "https://Vereins-Flow.App/pfad")
    #expect(origin.scheme == "https")
    #expect(origin.host == "vereins-flow.app")
    #expect(origin.port == 443)
    #expect(try webOrigin(of: "http://localhost:3000").port == 3000)
    #expect(try webOrigin(of: "http://localhost").port == 80)
  }

  private func webOrigin(of address: String) throws -> WebOrigin {
    let url = try #require(URL(string: address))
    return try #require(WebOrigin(url))
  }

  @Test("Der ausdrücklich genannte übliche Port ist dieselbe Herkunft")
  func standardPort() throws {
    #expect(try webOrigin(of: "https://vereins-flow.app") == webOrigin(of: "https://vereins-flow.app:443"))
  }

  @Test(
    "Keine Herkunft ohne Webadresse",
    arguments: ["mailto:a@b.example", "file:///etc/passwd", "about:blank", "https:///pfad", "vereinsflow"])
  func notAWebAddress(address: String) throws {
    let url = try #require(URL(string: address))
    #expect(WebOrigin(url) == nil)
  }
}
