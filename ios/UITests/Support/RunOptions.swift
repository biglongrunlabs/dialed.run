import UIKit
import XCTest

/// What `test-screens --size ax5 --appearance dark --reduce-motion --record`
/// asked for (`ios/scripts/lib/plan.sh`).
struct RunOptions {
  let isLargest: Bool
  let isRecording: Bool
  private let appearance: String?
  private let isMotionReduced: Bool

  static let current = RunOptions(ProcessInfo.processInfo.environment)

  init(_ environment: [String: String]) {
    isLargest = environment["DIALED_SIZE"] == "ax5"
    isRecording = environment["A11Y_RECORD"] == "1"
    appearance = environment["DIALED_APPEARANCE"]
    isMotionReduced = environment["DIALED_REDUCE_MOTION"] == "1"
  }

  /// The app as the run asked for it, on a stub scenario or on nothing, not yet
  /// launched.
  @MainActor
  func app(scenario: String? = nil) -> XCUIApplication {
    let app = XCUIApplication()
    prepare(app)
    app.launchEnvironment["DIALED_STUB_SCENARIO"] = scenario
    return app
  }

  /// Sets an app that is about to launch up as the run asked. Call it once an
  /// app: a second call would add the launch arguments again. A test that has
  /// to see one look or one size whatever the run asked for names it. The
  /// answer is the look the app will be drawn in.
  @MainActor @discardableResult
  func prepare(
    _ app: XCUIApplication, _ named: XCUIDevice.Appearance? = nil, size: String? = nil
  ) -> XCUIDevice.Appearance {
    let theme = named ?? (appearance == "dark" ? .dark : .light)
    XCUIDevice.shared.appearance = theme
    app.launchArguments += [
      "-UIPreferredContentSizeCategoryName",
      size ?? (isLargest ? "UICTContentSizeCategoryAccessibilityXXXL" : "UICTContentSizeCategoryL")
    ]
    if isMotionReduced {
      app.launchArguments.append("-reduceMotion")
    }
    return theme
  }

  /// Waits until the screen is drawn in the appearance the run asked for. The
  /// first screens after a switch can still be in the old one, and a dark run
  /// that was drawn light would pass without having looked at anything.
  @MainActor
  func waitForAppearance(of app: XCUIApplication, timeout: TimeInterval = 10) throws {
    guard let appearance else { return }
    let end = Date(timeIntervalSinceNow: timeout)
    while Self.appearance(of: app.screenshot().image) != appearance {
      guard Date() < end else { throw ScreenCheckError.wrongAppearance(appearance) }
      RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.25))
    }
  }

  /// The appearance the page is drawn in, from its left edge, where only its
  /// ground is. It reads between 70 and 85% of the way down: at the largest text
  /// a black band fills more than half the page over that, in light too.
  @MainActor
  static func appearance(of image: UIImage) -> String? {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = true
    format.preferredRange = .standard
    guard let whole = image.cgImage else { return nil }
    let height = CGFloat(whole.height)
    let part = CGRect(x: 0, y: height * 0.7, width: 2, height: height * 0.15)
    guard let edge = whole.cropping(to: part) else { return nil }
    let pixel = UIGraphicsImageRenderer(size: CGSize(width: 1, height: 1), format: format).image { _ in
      UIImage(cgImage: edge).draw(in: CGRect(x: 0, y: 0, width: 1, height: 1))
    }
    // The lowest of the pixel's bytes: its alpha is always 255.
    let lowest = (pixel.cgImage?.dataProvider?.data as Data?)?.prefix(4).min()
    return lowest.map { $0 < 128 ? "dark" : "light" }
  }
}
