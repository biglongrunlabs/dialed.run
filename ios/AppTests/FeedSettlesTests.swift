@testable import Dialed
import FeedFeatureUI
import Shell
import ShellFeatureUI
import SwiftUI
import Synchronization
import Testing
import UIKit

/// The feed of a signed-in runner, as the app shows it (design 429). At each
/// place down it the feed is read again, with a signal and without, and
/// covered, and each time the app has to answer again.
///
/// It is read all the way, as an assistive technology reads it. A lazy column
/// freezes only when it is. SwiftUI has nothing to read until the simulator's
/// own reading is on, which `ios/scripts/test-hosted` turns on.
///
/// A layout that never settles keeps the main thread for good, so no test of it
/// would end. The watch ends the app instead, which fails the test.
@MainActor
struct FeedSettlesTests {
  @Test func `the feed comes to rest wherever it is read again`() async throws {
    let watch = MainThreadWatch(patience: .seconds(20))
    defer { watch.stop() }
    let root = CompositionRoot(environment: ["DIALED_STUB_SCENARIO": "feedLong"])
    let model = root.rootModel()
    let home = root.homeModel(root.homeVisits(root: model).visit, root: model)
    let scene = try #require(
      UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
    )
    let window = UIWindow(windowScene: scene)
    window.rootViewController = UIHostingController(rootView: signedIn(root, home))
    window.makeKeyAndVisible()
    defer { window.isHidden = true }
    let feed = try await feed(in: window)

    var offset = -feed.adjustedContentInset.top
    var stops = 0
    var heard = 0
    while offset <= feed.contentSize.height - feed.bounds.height {
      watch.place = "\(offset) points down"
      feed.setContentOffset(CGPoint(x: 0, y: offset), animated: false)
      heard += try await rest(window, watch)
      for _ in ["no signal", "signal"] {
        await home.pageClosed()
        heard += try await rest(window, watch)
      }
      let page = UIViewController()
      page.view.backgroundColor = .systemBackground
      window.rootViewController?.present(page, animated: false)
      heard += try await rest(window, watch)
      window.rootViewController?.dismiss(animated: false)
      heard += try await rest(window, watch)
      offset += 200
      stops += 1
    }
    #expect(stops > 20, "stops down the feed")
    #expect(heard > stops, "Nothing was read. Run this with ios/scripts/test-hosted.")
  }

  private func signedIn(_ root: CompositionRoot, _ home: HomeModel) -> some View {
    let model = root.rootModel()
    return HomeView(model: home) { _, home in
      FeedView(
        model: root.feedModel(root: model) { _ in } openTheCall: {}, pagesClosed: home.pagesClosed, looks: 0
      ) { run in
        root.entryModel(run, root: model)
      }
    } logRun: { _ in
      EmptyView()
    }
    .environment(\.scenePhase, .active)
  }

  /// The feed's scroll view, once its runs are in it.
  private func feed(in window: UIWindow) async throws -> UIScrollView {
    for _ in 0 ..< 100 {
      if let feed = scrollViews(in: window).first(where: { $0.contentSize.height > 4000 }) {
        return feed
      }
      try await Task.sleep(for: .milliseconds(100))
    }
    return try #require(nil as UIScrollView?, "the runs did not come")
  }

  private func scrollViews(in view: UIView) -> [UIScrollView] {
    [view as? UIScrollView].compactMap(\.self) + view.subviews.flatMap(scrollViews)
  }

  /// Time for what changed to be laid out, and then every element read. Says
  /// how many had something to say.
  private func rest(_ window: UIWindow, _ watch: MainThreadWatch) async throws -> Int {
    try await Task.sleep(for: .milliseconds(250))
    let heard = readElements(of: window)
    watch.answered()
    return heard
  }

  private func readElements(of element: NSObject) -> Int {
    let isHeard = element.isAccessibilityElement && !element.accessibilityFrame.isEmpty
      && element.accessibilityLabel?.isEmpty == false
    let count = element.accessibilityElementCount()
    let children = count == NSNotFound
      ? [] : (0 ..< count).compactMap { element.accessibilityElement(at: $0) as? NSObject }
    let views = (element as? UIView)?.subviews ?? []
    return (children + views).map(readElements).reduce(isHeard ? 1 : 0, +)
  }
}

/// Ends the app when the main thread has not answered for `patience`.
private final class MainThreadWatch: Sendable {
  private struct State {
    var place = "the start"
    var last = ContinuousClock.now
    var isOver = false
  }

  private let state = Mutex(State())

  init(patience: Duration) {
    Thread.detachNewThread { [self] in
      while true {
        Thread.sleep(forTimeInterval: 1)
        let now = state.withLock(\.self)
        if now.isOver {
          return
        }
        precondition(
          ContinuousClock.now - now.last <= patience, "The feed never came to rest at \(now.place)."
        )
      }
    }
  }

  var place: String {
    get { state.withLock(\.place) }
    set { state.withLock { $0.place = newValue } }
  }

  func answered() {
    state.withLock { $0.last = .now }
  }

  func stop() {
    state.withLock { $0.isOver = true }
  }
}
