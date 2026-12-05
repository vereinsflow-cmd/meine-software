import UIKit

/// Das Fenster der App: eine einzige Ansicht, die VereinsFlow zeigt (`WebViewController`).
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: windowScene)
    window.rootViewController = WebViewController(environment: .current)
    window.makeKeyAndVisible()
    self.window = window
  }
}
