import Foundation

/// Herkunft einer Webadresse: Schema, Host und Port – das, woran auch ein Browser „dieselbe Website“ festmacht.
nonisolated struct WebOrigin: Hashable, Sendable {
  let scheme: String
  let host: String
  let port: Int

  /// `nil`, wenn die Adresse keine Webadresse ist (anderes Schema als http oder https, oder ohne Host).
  init?(_ url: URL) {
    guard let scheme = url.scheme?.lowercased(),
      let standardPort = Self.standardPorts[scheme],
      let host = url.host(percentEncoded: false)?.lowercased(),
      !host.isEmpty
    else { return nil }
    self.scheme = scheme
    self.host = host
    port = url.port ?? standardPort
  }

  private static let standardPorts = ["http": 80, "https": 443]
}
