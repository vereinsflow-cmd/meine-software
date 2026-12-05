import Foundation

/// Seite oder Datei? Eine Seite von VereinsFlow zeigt die Webansicht; alles andere (PDF, Bild, Tabelle, Kalendereintrag,
/// Datenexport …) lädt die App herunter und zeigt es in der Vorschau von iOS – dort lässt es sich sichern, weitergeben und
/// drucken, und „Fertig“ führt zurück. In der Webansicht selbst gäbe es dafür keine Bedienelemente.
nonisolated enum ResponseContent {
  static func isFile(mimeType: String?, contentDisposition: String?, canShowInWebView: Bool) -> Bool {
    if let contentDisposition,
      contentDisposition.trimmingCharacters(in: .whitespaces).lowercased().hasPrefix("attachment")
    {
      return true
    }
    guard canShowInWebView else { return true }
    guard let mimeType = mimeType?.lowercased() else { return false }
    return !pageTypes.contains(mimeType)
  }

  private static let pageTypes: Set<String> = ["text/html", "application/xhtml+xml"]
}
