import QuickLook

/// Zeigt heruntergeladene Dateien in der Vorschau von iOS – mit „Teilen“ zum Sichern, Weitergeben und Drucken – und löscht
/// sie, sobald die Vorschau geschlossen wird (`DownloadStorage`).
final class FilePreview: NSObject, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
  let controller = QLPreviewController()
  private var files: [URL]
  private let onDismiss: () -> Void

  init(file: URL, onDismiss: @escaping () -> Void) {
    files = [file]
    self.onDismiss = onDismiss
    super.init()
    controller.dataSource = self
    controller.delegate = self
  }

  /// Eine weitere Datei, die fertig wurde, während die Vorschau schon offen ist: Sie kommt dazu und wird gezeigt.
  func add(_ file: URL) {
    files.append(file)
    controller.reloadData()
    controller.currentPreviewItemIndex = files.count - 1
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
    files.count
  }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int)
    -> any QLPreviewItem
  {
    files[index] as NSURL
  }

  func previewControllerDidDismiss(_ controller: QLPreviewController) {
    files.forEach(DownloadStorage.remove)
    onDismiss()
  }
}
