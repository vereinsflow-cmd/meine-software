import UIKit

/// Was zu sehen ist, bis VereinsFlow geladen ist: dasselbe Zeichen wie auf dem Startbild von iOS (`UILaunchScreen` in den
/// Info-Dateien unter ios/Config), an derselben Stelle – darunter kommt nur die Ladeanzeige dazu. So wirkt der Start wie aus
/// einem Guss.
final class LaunchView: UIView {
  init() {
    super.init(frame: .zero)
    backgroundColor = UIColor(resource: .launchBackground)

    let logo = UIImageView(image: UIImage(resource: .launchLogo))
    let spinner = UIActivityIndicatorView(style: .medium)
    spinner.accessibilityLabel = "VereinsFlow wird geladen"
    spinner.startAnimating()

    for subview in [logo, spinner] {
      subview.translatesAutoresizingMaskIntoConstraints = false
      addSubview(subview)
    }
    NSLayoutConstraint.activate([
      logo.centerXAnchor.constraint(equalTo: centerXAnchor),
      logo.centerYAnchor.constraint(equalTo: centerYAnchor),
      spinner.centerXAnchor.constraint(equalTo: centerXAnchor),
      spinner.topAnchor.constraint(equalTo: logo.bottomAnchor, constant: 32),
    ])
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("LaunchView wird nur im Code erzeugt.")
  }
}
