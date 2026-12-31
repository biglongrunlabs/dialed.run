public import DialedDesignCore
public import DialedDomain
public import Foundation
public import Observation

/// The signed-in app: which tab is shown, and the page of the website open
/// over it.
@MainActor
@Observable
public final class HomeModel {
  public var tab: AppTab
  public var page: WebPage?
  /// Whether Log a run is over the tabs.
  public var isLoggingRun = false
  /// The run Log a run opens at. None for the list.
  public private(set) var runToLog: UUID?
  /// Counts the pages put away. What the runner did on one may have changed
  /// what a tab shows, so a tab asks again when this moves on.
  public private(set) var pagesClosed = 0
  public private(set) var signingOut = ControlModel()

  private var firstRun: UUID?
  private let logsRunsHere: Bool
  private let refresh: @MainActor () async -> Void
  private let leave: @MainActor () async throws -> Void

  /// `refresh` asks the server again what it says about the account, which a
  /// page of the website may have changed. `signOut` signs out on this phone, and
  /// throws where the runner is still signed in. Without `logsRunsHere` the
  /// website logs a run, until the app can send one (#1916). `visit` is where
  /// the runner starts.
  public init(
    logsRunsHere: Bool, visit: HomeVisit,
    refresh: @escaping @MainActor () async -> Void,
    signOut: @escaping @MainActor () async throws -> Void
  ) {
    self.logsRunsHere = logsRunsHere
    self.refresh = refresh
    leave = signOut
    tab = visit.tab
    firstRun = visit.run
  }

  /// The tabs are on screen. Nothing can be shown over them before, so the run
  /// this visit is for opens now, once.
  public func appeared() {
    if let run = firstRun {
      firstRun = nil
      logRun(run)
    }
  }

  public func logRun() {
    if logsRunsHere {
      isLoggingRun = true
    } else {
      page = .logRun
    }
  }

  /// The feed's line was pressed, which names one run.
  public func logRun(_ workout: UUID) {
    runToLog = workout
    isLoggingRun = true
  }

  /// A run logged there changes what the tabs show, as a page can.
  public func closeLogRun() async {
    isLoggingRun = false
    runToLog = nil
    await pageClosed()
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
