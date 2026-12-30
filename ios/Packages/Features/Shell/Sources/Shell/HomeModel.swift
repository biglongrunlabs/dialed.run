public import DialedDesignCore
public import DialedDomain
public import Observation

/// The signed-in app: which tab is shown, and the page of the website open
/// over it.
@MainActor
@Observable
public final class HomeModel {
  public var tab = AppTab.feed
  public var page: WebPage?
  /// Counts the pages put away. What the runner did on one may have changed
  /// what a tab shows, so a tab asks again when this moves on.
  public private(set) var pagesClosed = 0
  public private(set) var signingOut = ControlModel()

  private let refresh: @MainActor () async -> Void
  private let leave: @MainActor () async throws -> Void

  /// `refresh` asks the server again what it says about the account, which a
  /// page of the website may have changed. `signOut` signs out on this phone, and
  /// throws where the runner is still signed in.
  public init(
    refresh: @escaping @MainActor () async -> Void,
    signOut: @escaping @MainActor () async throws -> Void
  ) {
    self.refresh = refresh
    leave = signOut
  }

  /// The website logs a run until the app does (#1972, #2005).
  public func logRun() {
    page = .logRun
  }

  public func open(_ row: WebsiteRow) {
    page = row.page
  }

  /// A page of the website was put away, on any tab.
  public func pageClosed() async {
    pagesClosed += 1
    await refresh()
  }

  public func signOut() async {
    guard signingOut.begin() else { return }
    do {
      try await leave()
      signingOut.finish()
    } catch {
      signingOut.fail(because: CopyKey.auth(.ourEndFailed).text)
    }
  }
}
