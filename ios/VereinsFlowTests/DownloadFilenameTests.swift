import Foundation
import Testing

@testable import VereinsFlow

struct DownloadFilenameTests {
  @Test("Gewöhnliche Namen bleiben, wie sie sind", arguments: ["Bericht 2026.pdf", "mitglieder-2026-11-30.csv", "Übungsleiter (Kopie).png"])
  func unchanged(name: String) {
    #expect(DownloadFilename.sanitized(name) == name)
  }

  @Test(
    "Ein Name führt nie aus dem Download-Ordner hinaus",
    arguments: [
      ("../../etc/passwd", "passwd"),
      ("/absolut/pfad/datei.pdf", "datei.pdf"),
      ("ordner\\datei.csv", "datei.csv"),
      ("a:b.txt", "ab.txt"),
      (".versteckt", "versteckt"),
      ("  beleg.pdf  ", "beleg.pdf"),
      ("a\u{0}b\n.txt", "ab.txt"),
    ])
  func sanitized(suggested: String, expected: String) {
    #expect(DownloadFilename.sanitized(suggested) == expected)
  }

  @Test("Ohne brauchbaren Namen heißt die Datei „Download“", arguments: ["", " ", ".", "..", "/", "..\\..", ":"])
  func fallback(suggested: String) {
    #expect(DownloadFilename.sanitized(suggested) == DownloadFilename.fallback)
  }

  @Test("Überlange Namen werden gekürzt – die Endung bleibt")
  func truncatedWithExtension() {
    let name = DownloadFilename.sanitized(String(repeating: "ä", count: 300) + ".pdf")
    #expect(name.utf8.count <= DownloadFilename.maxBytes)
    #expect(name.hasSuffix(".pdf"))
    #expect(name.hasPrefix("ää"))
  }

  @Test("Überlange Namen ohne Endung werden ebenfalls gekürzt")
  func truncatedWithoutExtension() {
    let name = DownloadFilename.sanitized(String(repeating: "x", count: 500))
    #expect(name.utf8.count == DownloadFilename.maxBytes)
  }
}

struct StatusBarContrastTests {
  @Test("Auf dunklem Grund helle Schrift")
  func dark() {
    #expect(StatusBarContrast.prefersLightContent(red: 0, green: 0, blue: 0))
    // Kopfzeile von VereinsFlow im dunklen Design (#0b0b0c) und die Nacht der Anmeldebühne (#02040b)
    #expect(StatusBarContrast.prefersLightContent(red: 11 / 255, green: 11 / 255, blue: 12 / 255))
    #expect(StatusBarContrast.prefersLightContent(red: 2 / 255, green: 4 / 255, blue: 11 / 255))
  }

  @Test("Auf hellem Grund dunkle Schrift")
  func light() {
    #expect(!StatusBarContrast.prefersLightContent(red: 1, green: 1, blue: 1))
    // Kopfzeile von VereinsFlow im hellen Design (#f4f4f6)
    #expect(!StatusBarContrast.prefersLightContent(red: 244 / 255, green: 244 / 255, blue: 246 / 255))
    #expect(!StatusBarContrast.prefersLightContent(red: 0.5, green: 0.5, blue: 0.5))
  }
}
