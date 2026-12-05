import OSLog
import SafariServices
import UIKit
import WebKit

/// Das einzige Fenster der App: VereinsFlow bildschirmfüllend in einer Webansicht.
///
/// Die App enthält VereinsFlow nicht selbst. Sie lädt die Web-Anwendung vom Server (`AppEnvironment`) und ergänzt, was eine
/// Webansicht allein nicht kann:
///
/// - einen Hinweis mit „Erneut versuchen“ statt einer weißen Seite, wenn der Server nicht erreichbar ist (`LoadFailure`),
/// - fremde Links im Browser-Blatt, E-Mail und Telefon in der zuständigen App (`NavigationPolicy`),
/// - Dateien in der Vorschau von iOS (`FilePreview`), Drucken (`PrintBridge`) und die Rückfragen der Seite,
/// - die Schrift der Statusleiste passend zur Seite (`StatusBarContrast`).
final class WebViewController: UIViewController {
  /// Ereignisse, die die App der Seite meldet – Browser lösen sie rund um den Druckdialog selbst aus.
  private enum PageEvent: String {
    case beforePrint = "beforeprint"
    case afterPrint = "afterprint"
  }

  private let environment: AppEnvironment
  private let policy: NavigationPolicy
  private let webView: WKWebView
  private let printBridge: PrintBridge
  private let launchView = LaunchView()
  private let logger = Logger(
    subsystem: Bundle.main.bundleIdentifier ?? "com.vereinsflow.app", category: "Webansicht")

  private var state = PageState()
  private var phase: PageState.Phase { state.phase }
  /// Wann iOS den Prozess der Webansicht zuletzt beendet hat – gegen endloses Neuladen.
  private var lastProcessTermination: Date?
  private var themeColorObservation: NSKeyValueObservation?
  /// Laufende Downloads und die Datei, in die sie geschrieben werden.
  private var downloadDestinations: [ObjectIdentifier: URL] = [:]
  /// Die offene Dateivorschau; `nil`, solange keine Datei gezeigt wird.
  private var filePreview: FilePreview?

  init(environment: AppEnvironment) {
    self.environment = environment
    policy = NavigationPolicy(appOrigin: environment.origin)

    let printBridge = PrintBridge()
    let configuration = WKWebViewConfiguration()
    // Erkennungszeichen an den üblichen User-Agent anhängen: aus „… Mobile/15E148“ wird „… Mobile/15E148 VereinsFlow-iOS/1.0.0“.
    let standardName = configuration.applicationNameForUserAgent ?? "Mobile/15E148"
    let appVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String
    configuration.applicationNameForUserAgent =
      "\(standardName) \(AppEnvironment.userAgentToken(appVersion: appVersion))"
    configuration.userContentController.addUserScript(PrintBridge.userScript)
    configuration.userContentController.add(printBridge, name: PrintBridge.messageName)

    self.printBridge = printBridge
    webView = WKWebView(frame: .zero, configuration: configuration)
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("WebViewController wird nur im Code erzeugt.")
  }

  // MARK: - Aufbau

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor(resource: .launchBackground)

    webView.navigationDelegate = self
    webView.uiDelegate = self
    // Wischen vom linken Rand führt zurück – wie in jeder App. Die Vorschau beim langen Druck auf Links gehört zum Browser.
    webView.allowsBackForwardNavigationGestures = true
    webView.allowsLinkPreview = false
    // Die Seite reicht bis an den Bildschirmrand und hält Statusleiste und Home-Indikator selbst frei
    // (`viewport-fit=cover`, `--safe-*` in src/app/globals.css). Rückte die Webansicht zusätzlich ein, wäre der Abstand doppelt.
    webView.scrollView.contentInsetAdjustmentBehavior = .never
    // Durchscheinend, bis die Seite ihren eigenen Grund gezeichnet hat – sonst blitzte im dunklen Design eine weiße Fläche auf.
    webView.isOpaque = false
    webView.backgroundColor = .clear
    #if DEBUG
      // Entwicklung: Die Seite lässt sich im Web-Inspektor von Safari auf dem Mac untersuchen.
      webView.isInspectable = true
    #endif

    for subview in [webView, launchView] {
      subview.translatesAutoresizingMaskIntoConstraints = false
      view.addSubview(subview)
      NSLayoutConstraint.activate([
        subview.topAnchor.constraint(equalTo: view.topAnchor),
        subview.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        subview.leadingAnchor.constraint(equalTo: view.leadingAnchor),
        subview.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      ])
    }

    printBridge.onRequest = { [weak self] in self?.printPage() }
    // Wechselt jemand in VereinsFlow zwischen „Hell“ und „Dunkel“, ändert die Seite ihre Kopfzeilenfarbe ohne neu zu laden.
    themeColorObservation = webView.observe(\.themeColor) { [weak self] _, _ in
      MainActor.assumeIsolated { self?.setNeedsStatusBarAppearanceUpdate() }
    }

    render()
    webView.load(URLRequest(url: environment.startURL))
  }

  // MARK: - Zustand

  /// Bringt die Oberfläche auf den Stand von `state`.
  private func render() {
    webView.isHidden = phase != .page
    launchView.isHidden = phase != .loading
    setNeedsUpdateContentUnavailableConfiguration()
    setNeedsStatusBarAppearanceUpdate()
  }

  override func updateContentUnavailableConfiguration(
    using state: UIContentUnavailableConfigurationState
  ) {
    guard case .failed(let failure) = phase else {
      contentUnavailableConfiguration = nil
      return
    }
    var configuration = UIContentUnavailableConfiguration.empty()
    configuration.image = UIImage(systemName: failure.symbolName)
    configuration.text = failure.title
    configuration.secondaryText = failure.message + developmentHint(for: failure)
    configuration.button = .filled()
    configuration.button.title = "Erneut versuchen"
    configuration.buttonProperties.primaryAction = UIAction { [weak self] _ in
      self?.retry(failure)
    }
    contentUnavailableConfiguration = configuration
  }

  /// Nur in Entwicklungs-Builds: nennt die Adresse, die nicht antwortet – meist läuft VereinsFlow auf dem Mac noch nicht.
  private func developmentHint(for failure: LoadFailure) -> String {
    #if DEBUG
      let server = "\(environment.origin.scheme)://\(environment.origin.host):\(environment.origin.port)"
      return "\n\nEntwicklung: Die App lädt \(server). Läuft VereinsFlow dort (Start-VereinsFlow.command)?"
    #else
      return ""
    #endif
  }

  private func retry(_ failure: LoadFailure) {
    state.retry()
    render()
    webView.load(URLRequest(url: failure.url))
  }

  /// Zeigt den Hinweis „nicht erreichbar“. Beim nächsten Versuch lädt die App die gescheiterte Seite – aber nur, wenn sie
  /// zu VereinsFlow gehört; sonst die Startseite.
  private func showFailure(_ kind: LoadFailure.Kind, failedURL: URL?) {
    let retryURL = failedURL.flatMap { policy.isAppURL($0) ? $0 : nil } ?? environment.startURL
    state.loadFailed(LoadFailure(kind: kind, url: retryURL))
    render()
  }

  private func handleLoadError(_ error: any Error) {
    let error = error as NSError
    guard let kind = LoadFailure.Kind(errorDomain: error.domain, code: error.code) else {
      // Kein Fehler, aber auch keine neue Seite (abgebrochen, Download, nach außen übergeben).
      state.loadEndedWithoutPage(
        fallback: LoadFailure(kind: .serverUnreachable, url: environment.startURL))
      render()
      return
    }
    logger.error("Seite nicht geladen: \(error.domain, privacy: .public) \(error.code)")
    showFailure(kind, failedURL: error.userInfo[NSURLErrorFailingURLErrorKey] as? URL)
  }

  // MARK: - Statusleiste

  override var preferredStatusBarStyle: UIStatusBarStyle {
    // Solange die App selbst etwas zeigt (Ladeanzeige, Hinweis), passt die Vorgabe des Geräts.
    guard phase == .page, let color = webView.themeColor else { return .default }
    var red: CGFloat = 0
    var green: CGFloat = 0
    var blue: CGFloat = 0
    guard
      color.resolvedColor(with: traitCollection)
        .getRed(&red, green: &green, blue: &blue, alpha: nil)
    else { return .default }
    return StatusBarContrast.prefersLightContent(red: red, green: green, blue: blue)
      ? .lightContent : .darkContent
  }

  // MARK: - Über der Seite: Browser-Blatt, Dateien, Drucken, Hinweise

  /// Die oberste Ansicht – darüber erscheint, was neu dazukommt (z. B. eine Datei, während das Browser-Blatt offen ist).
  private var topmostController: UIViewController {
    var top: UIViewController = self
    while let next = top.presentedViewController, !next.isBeingDismissed {
      top = next
    }
    return top
  }

  private func openInBrowser(_ url: URL) {
    let browser = SFSafariViewController(url: url)
    browser.dismissButtonStyle = .close
    topmostController.present(browser, animated: true)
  }

  private func showFile(_ file: URL) {
    if let filePreview {
      filePreview.add(file)
      return
    }
    let preview = FilePreview(file: file) { [weak self] in self?.filePreview = nil }
    filePreview = preview
    topmostController.present(preview.controller, animated: true)
  }

  private func showNotice(_ message: String) {
    let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
    alert.addAction(UIAlertAction(title: "OK", style: .default))
    topmostController.present(alert, animated: true)
  }

  private func printPage() {
    let printer = UIPrintInteractionController.shared
    let info = UIPrintInfo.printInfo()
    info.jobName = webView.title.flatMap { $0.isEmpty ? nil : $0 } ?? "VereinsFlow"
    printer.printInfo = info
    // Gedruckt wird die Seite mit ihren Druckregeln (`@media print`) – wie im Browser.
    printer.printFormatter = webView.viewPrintFormatter()
    notifyPage(of: .beforePrint)
    let presented = printer.present(animated: true) { [weak self] _, _, _ in
      self?.notifyPage(of: .afterPrint)
    }
    // Ohne Dialog käme das Ende nie – Seiten räumen aber erst danach auf (z. B. die Marke „Zweitschrift“).
    if !presented { notifyPage(of: .afterPrint) }
  }

  private func notifyPage(of event: PageEvent) {
    webView.evaluateJavaScript(
      "window.dispatchEvent(new Event('\(event.rawValue)'));", completionHandler: nil)
  }

  /// Rückfrage der Seite (`alert`, `confirm`) als Hinweisfenster. Liegt schon etwas über der Seite, gilt die Frage als
  /// verneint – ohne Antwort bliebe die Seite stehen.
  private func ask(_ message: String, offersCancel: Bool) async -> Bool {
    guard presentedViewController == nil, view.window != nil else { return false }
    return await withCheckedContinuation { continuation in
      let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
      if offersCancel {
        alert.addAction(
          UIAlertAction(title: "Abbrechen", style: .cancel) { _ in
            continuation.resume(returning: false)
          })
      }
      alert.addAction(
        UIAlertAction(title: "OK", style: .default) { _ in
          continuation.resume(returning: true)
        })
      present(alert, animated: true)
    }
  }
}

// MARK: - Seitenaufrufe

extension WebViewController: WKNavigationDelegate {
  func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction) async
    -> WKNavigationActionPolicy
  {
    guard let url = navigationAction.request.url else { return .cancel }
    // Links mit `download` (CSV-Export, Kalendereintrag …): als Datei laden – aber nur von VereinsFlow selbst.
    if navigationAction.shouldPerformDownload {
      return policy.isAppURL(url) ? .download : .cancel
    }
    switch policy.decision(for: url, target: target(of: navigationAction)) {
    case .allow:
      return .allow
    case .openInBrowser(let url):
      openInBrowser(url)
      return .cancel
    case .openInSystem(let url):
      // Gibt es keine zuständige App (etwa keine eingerichtete Mail-App), geschieht nichts – wie bei einem Link im Browser.
      _ = await UIApplication.shared.open(url)
      return .cancel
    case .block:
      logger.notice("Aufruf nicht zugelassen (Schema \(url.scheme ?? "–", privacy: .public))")
      return .cancel
    }
  }

  private func target(of navigationAction: WKNavigationAction) -> NavigationPolicy.Target {
    guard let frame = navigationAction.targetFrame else { return .newWindow }
    return frame.isMainFrame ? .mainFrame : .subframe
  }

  func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse) async
    -> WKNavigationResponsePolicy
  {
    guard navigationResponse.isForMainFrame else { return .allow }
    let response = navigationResponse.response
    let http = response as? HTTPURLResponse
    if let status = http?.statusCode, let kind = LoadFailure.Kind(httpStatus: status) {
      logger.error("Server antwortet mit \(status)")
      showFailure(kind, failedURL: response.url)
      return .cancel
    }
    let isFile = ResponseContent.isFile(
      mimeType: response.mimeType,
      contentDisposition: http?.value(forHTTPHeaderField: "Content-Disposition"),
      canShowInWebView: navigationResponse.canShowMIMEType
    )
    return isFile ? .download : .allow
  }

  func webView(
    _ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload
  ) {
    download.delegate = self
  }

  func webView(
    _ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload
  ) {
    download.delegate = self
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    let wasVisible = phase == .page
    state.pageFinished()
    guard !wasVisible else { return }
    UIView.transition(with: view, duration: 0.2, options: .transitionCrossDissolve) {
      self.render()
    }
  }

  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: any Error
  ) {
    handleLoadError(error)
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
    // Die Seite steht schon (teilweise) da. Nur solange noch die Ladeanzeige zu sehen ist, bliebe sie sonst für immer stehen.
    guard phase == .loading else { return }
    handleLoadError(error)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    // iOS hat den Prozess der Webansicht beendet (meist wegen knappem Speicher im Hintergrund) – die Seite wäre sonst leer.
    logger.notice("Webansicht wird neu geladen: Prozess beendet")
    // Stürzt der Prozess gleich wieder ab, nicht endlos neu laden – dann entscheidet „Erneut versuchen“.
    let now = Date()
    let crashedAgain = lastProcessTermination.map { now.timeIntervalSince($0) < 10 } ?? false
    lastProcessTermination = now
    if crashedAgain {
      showFailure(.serverUnreachable, failedURL: webView.url)
      return
    }
    if webView.url == nil {
      webView.load(URLRequest(url: environment.startURL))
    } else {
      webView.reload()
    }
  }
}

// MARK: - Rückfragen der Seite

extension WebViewController: WKUIDelegate {
  func webView(
    _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo
  ) async {
    _ = await ask(message, offersCancel: false)
  }

  func webView(
    _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo
  ) async -> Bool {
    await ask(message, offersCancel: true)
  }
}

// MARK: - Dateien

extension WebViewController: WKDownloadDelegate {
  func download(
    _ download: WKDownload, decideDestinationUsing response: URLResponse,
    suggestedFilename: String
  ) async -> URL? {
    // Eine Fehlerantwort (z. B. 403 oder 500) ist keine Datei – sie landete sonst als „Datei“ in der Vorschau.
    if let status = (response as? HTTPURLResponse)?.statusCode, !(200..<300).contains(status) {
      logger.error("Datei nicht geladen: Antwort \(status)")
      showNotice(Self.downloadFailedNotice)
      return nil
    }
    guard let destination = DownloadStorage.makeDestination(suggestedFilename: suggestedFilename)
    else {
      showNotice(Self.downloadFailedNotice)
      return nil
    }
    downloadDestinations[ObjectIdentifier(download)] = destination
    return destination
  }

  func download(
    _ download: WKDownload, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest
  ) async -> WKDownload.RedirectPolicy {
    // VereinsFlow liefert Dateien direkt. Eine Weiterleitung führt zur Anmeldung (Sitzung abgelaufen) oder nach außen –
    // beides ist keine Datei.
    logger.notice("Datei nicht geladen: Weiterleitung")
    showNotice(Self.downloadFailedNotice)
    return .cancel
  }

  func downloadDidFinish(_ download: WKDownload) {
    guard let file = downloadDestinations.removeValue(forKey: ObjectIdentifier(download)) else {
      return
    }
    showFile(file)
  }

  func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
    // Ohne Eintrag wurde der Download schon oben abgelehnt und gemeldet.
    guard let file = downloadDestinations.removeValue(forKey: ObjectIdentifier(download)) else {
      return
    }
    DownloadStorage.remove(file)
    let error = error as NSError
    logger.error("Datei nicht geladen: \(error.domain, privacy: .public) \(error.code)")
    showNotice(Self.downloadFailedNotice)
  }

  private static let downloadFailedNotice =
    "Die Datei konnte nicht geladen werden. Lade die Seite neu und versuche es noch einmal."
}
