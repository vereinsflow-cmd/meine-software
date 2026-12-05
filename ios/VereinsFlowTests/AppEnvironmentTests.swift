import Foundation
import Testing

@testable import VereinsFlow

struct AppEnvironmentTests {
  @Test("Die veröffentlichte App lädt immer den Produktionsserver über HTTPS – auch wenn die Umgebungsvariable gesetzt ist")
  func releaseIgnoresOverride() {
    let environment = AppEnvironment.resolve(
      isDebugBuild: false,
      processEnvironment: [AppEnvironment.overrideVariable: "http://localhost:3400"]
    )
    #expect(environment == .production)
    #expect(environment.startURL.absoluteString == "https://app.vereins-flow.com")
    #expect(environment.origin.scheme == "https")
  }

  @Test("Entwicklung: ohne Angabe VereinsFlow auf dem eigenen Mac")
  func debugDefault() {
    let environment = AppEnvironment.resolve(isDebugBuild: true, processEnvironment: [:])
    #expect(environment == .development)
    #expect(environment.startURL.absoluteString == "http://localhost:3000")
  }

  @Test("Entwicklung: Die Umgebungsvariable wählt einen anderen Server")
  func debugOverride() {
    let environment = AppEnvironment.resolve(
      isDebugBuild: true,
      processEnvironment: [AppEnvironment.overrideVariable: "http://localhost:3400"]
    )
    #expect(environment.startURL.absoluteString == "http://localhost:3400")
    #expect(environment.origin.port == 3400)
  }

  @Test(
    "Entwicklung: Eine unbrauchbare Angabe wird übergangen",
    arguments: ["", "vereinsflow", "file:///etc/passwd", "mailto:a@b.example"])
  func debugInvalidOverride(value: String) {
    let environment = AppEnvironment.resolve(
      isDebugBuild: true,
      processEnvironment: [AppEnvironment.overrideVariable: value]
    )
    #expect(environment == .development)
  }

  @Test("Erkennungszeichen im User-Agent")
  func userAgentToken() {
    #expect(AppEnvironment.userAgentToken(appVersion: "1.0.0") == "VereinsFlow-iOS/1.0.0")
    #expect(AppEnvironment.userAgentToken(appVersion: nil) == "VereinsFlow-iOS/0")
  }
}
