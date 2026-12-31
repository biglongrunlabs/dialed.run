import UIKit

/// What lies over the app's first screen: sheets, covers, and what is over those.
public enum Covers {
  /// Puts all of it away at once, and returns when it is gone. A view that is
  /// taken off the screen while something it opened is up leaves that there,
  /// empty, and nothing else can be shown until it goes. It throws once its task
  /// is cancelled.
  public static func putAway() async throws {
    let roots = UIApplication.shared.connectedScenes
      .compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }
    // One that is closing already cannot be closed again, so it is waited for.
    for _ in 0 ..< 100 where roots.contains(where: { $0.presentedViewController != nil }) {
      for root in roots where root.presentedViewController?.isBeingDismissed == false {
        root.dismiss(animated: false)
      }
      try await Task.sleep(for: .milliseconds(20))
    }
  }
}
