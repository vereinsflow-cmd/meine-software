import Foundation

/// Helle oder dunkle Schrift in der Statusleiste (Uhrzeit, Akku)?
///
/// VereinsFlow reicht bis unter die Statusleiste, und wer in der Anwendung „Hell“ oder „Dunkel“ fest einstellt, weicht von
/// der Einstellung des Geräts ab. Die Schrift richtet sich deshalb nach der Farbe, die die Seite für ihre Kopfzeile meldet
/// (`<meta name="theme-color">`), nicht nach dem Gerät.
nonisolated enum StatusBarContrast {
  /// `true`: Auf dieser Farbe ist helle Schrift besser lesbar als dunkle (höherer Kontrast nach WCAG).
  /// Die Farbanteile liegen zwischen 0 und 1 (sRGB).
  static func prefersLightContent(red: Double, green: Double, blue: Double) -> Bool {
    let luminance = 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
    // Kontrast zu Weiß: 1,05 / (L + 0,05); zu Schwarz: (L + 0,05) / 0,05. Weiß gewinnt, wenn (L + 0,05)² < 1,05 · 0,05.
    return (luminance + 0.05) * (luminance + 0.05) < 1.05 * 0.05
  }

  private static func linear(_ channel: Double) -> Double {
    channel <= 0.04045 ? channel / 12.92 : pow((channel + 0.055) / 1.055, 2.4)
  }
}
