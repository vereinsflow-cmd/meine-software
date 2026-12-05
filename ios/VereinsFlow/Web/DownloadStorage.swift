import Foundation

/// Dateiname für einen Download – so, dass er sicher im Ordner der App landet.
nonisolated enum DownloadFilename {
  static let fallback = "Download"
  /// Dateinamen dürfen auf dem iPhone höchstens 255 Byte lang sein; etwas Abstand lässt Platz für Zusätze von iOS.
  static let maxBytes = 200

  static func sanitized(_ suggested: String) -> String {
    // Nur der letzte Pfadbestandteil: Ein Name darf nie aus dem Download-Ordner hinausführen.
    let lastComponent =
      suggested
      .split(whereSeparator: { $0 == "/" || $0 == "\\" })
      .last
      .map(String.init) ?? ""
    let allowed = lastComponent.unicodeScalars.filter { scalar in
      !CharacterSet.controlCharacters.contains(scalar) && scalar != ":"
    }
    let cleaned = String(String.UnicodeScalarView(allowed)).trimmingCharacters(in: .whitespaces)
    // „.“ und „..“ sind Ordner, und ein führender Punkt versteckt die Datei.
    let visible = String(cleaned.drop(while: { $0 == "." }))
    guard !visible.isEmpty else { return fallback }
    return truncated(visible)
  }

  /// Kürzt überlange Namen und behält dabei die Endung – an ihr erkennt iOS, was für eine Datei es ist.
  private static func truncated(_ name: String) -> String {
    guard name.utf8.count > maxBytes else { return name }
    let fileExtension = (name as NSString).pathExtension
    let keepsExtension = !fileExtension.isEmpty && fileExtension.utf8.count <= 16
    let suffix = keepsExtension ? ".\(fileExtension)" : ""
    var stem = keepsExtension ? (name as NSString).deletingPathExtension : name
    while stem.utf8.count + suffix.utf8.count > maxBytes, !stem.isEmpty {
      stem.removeLast()
    }
    return stem + suffix
  }
}

/// Ablage für heruntergeladene Dateien – nur vorübergehend, zum Ansehen und Weitergeben.
///
/// VereinsFlow speichert bewusst keine Vereinsdaten auf dem Gerät. Eine heruntergeladene Datei liegt deshalb im
/// Zwischenspeicher der App und wird gelöscht, sobald die Vorschau geschlossen ist; Reste (etwa nach einem Absturz)
/// entfernt die App beim nächsten Start.
enum DownloadStorage {
  static let directory = FileManager.default.temporaryDirectory
    .appending(path: "Downloads", directoryHint: .isDirectory)

  /// Ziel für einen Download: ein eigener Unterordner je Datei, damit gleichnamige Dateien einander nie überschreiben.
  /// `nil`, wenn sich der Ordner nicht anlegen lässt (kein Speicherplatz) – der Download wird dann abgebrochen.
  static func makeDestination(suggestedFilename: String) -> URL? {
    let folder = directory.appending(path: UUID().uuidString, directoryHint: .isDirectory)
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    } catch {
      return nil
    }
    return folder.appending(
      path: DownloadFilename.sanitized(suggestedFilename), directoryHint: .notDirectory)
  }

  // Aufräumen darf scheitern (Datei schon weg): iOS leert den Zwischenspeicher ohnehin, und der nächste Start räumt nach.

  /// Entfernt eine heruntergeladene Datei samt ihrem Unterordner.
  static func remove(_ file: URL) {
    try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
  }

  static func removeAll() {
    try? FileManager.default.removeItem(at: directory)
  }
}
