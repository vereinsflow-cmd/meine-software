import WebKit

/// Drucken aus der Seite heraus.
///
/// VereinsFlow druckt mit `window.print()` (Helferplan, Zuwendungsbestätigung …). In einer eingebetteten Webansicht bewirkt
/// dieser Aufruf nichts. Ein kleines Skript ersetzt ihn deshalb durch eine Nachricht an die App, und die App öffnet den
/// Druckdialog von iOS (`WebViewController.printPage`).
final class PrintBridge: NSObject, WKScriptMessageHandler {
  static let messageName = "vereinsflowPrint"

  /// Läuft vor den Skripten der Seite und nur im Hauptfenster.
  static let userScript = WKUserScript(
    source:
      "window.print = function () { window.webkit.messageHandlers.\(messageName).postMessage(null); };",
    injectionTime: .atDocumentStart,
    forMainFrameOnly: true
  )

  /// Was geschehen soll, wenn die Seite drucken möchte.
  var onRequest: (() -> Void)?

  func userContentController(
    _ userContentController: WKUserContentController,
    didReceive message: WKScriptMessage
  ) {
    // Die Nachricht könnte auch ein eingebetteter Rahmen schicken – gedruckt wird nur auf Wunsch der Seite selbst.
    guard message.name == Self.messageName, message.frameInfo.isMainFrame else { return }
    onRequest?()
  }
}
