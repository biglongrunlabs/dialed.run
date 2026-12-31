public import DialedDesignCore
public import DialedPlatform
public import Observation
import DialedDomain
import Foundation

/// One stay in the tabs, from where it starts.
public struct HomeVisit: Equatable, Identifiable, Sendable {
  public let id: Int
  let tab: AppTab
  let run: UUID?
}

/// Takes the runner where a notification points (`NAVIGATION`): the tabs start
/// again at that place, so whatever was open over them is gone. A form with
/// something typed in it is asked about first (iOS-1 item 7i).
@MainActor
@Observable
public final class HomeVisits {
  public private(set) var visit = HomeVisit(id: 0, tab: .feed, run: nil)
  /// Where the runner is being taken, until what is open is away.
  public private(set) var next: HomeVisit?

  private let inbox: RouteInbox
  private let drafts: Drafts

  public init(inbox: RouteInbox, drafts: Drafts) {
    self.inbox = inbox
    self.drafts = drafts
  }

  /// Whether a place waits that the runner can go to now. While something has
  /// to be finished over a form, it waits for that.
  public var isDue: Bool {
    inbox.waiting != nil && drafts.cover == nil
  }

  /// Goes to the place that waits. A runner who keeps editing stays: the run is
  /// still in the list.
  public func follow() {
    guard isDue, let route = inbox.take() else { return }
    drafts.leaveForms { [weak self] in self?.start(at: route) }
  }

  /// Nothing lies over the tabs any more, so they start again.
  public func arrive() {
    if let next {
      visit = next
    }
    next = nil
  }

  private func start(at route: DeepLinkRoute) {
    let id = (next ?? visit).id + 1
    next = switch route {
    case let .finishedRun(workout): HomeVisit(id: id, tab: .feed, run: workout)
    // The switches are on the website, which You leads to.
    case .notificationSettings: HomeVisit(id: id, tab: .you, run: nil)
    }
  }
}
