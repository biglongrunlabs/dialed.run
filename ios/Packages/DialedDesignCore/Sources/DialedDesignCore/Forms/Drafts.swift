public import Observation
import DialedDomain

/// One form's place in `Drafts`. The form keeps it for as long as it is on
/// screen.
@MainActor
public final class DraftHold {
  fileprivate var hasWork = false
  /// Stops what the form began, when the runner gives it up.
  fileprivate var giveUp: () -> Void = {}

  public init() {}
}

/// What is typed on this phone and saved nowhere yet (S-12). While a form holds
/// something, the app's root lays what it has to show over it, and never takes
/// the form away.
@MainActor
@Observable
public final class Drafts {
  /// What lies over the form.
  public enum Cover: Equatable, Sendable {
    /// Log in again, on a sheet.
    case logIn
    /// Something to finish first, or a version that is too old. It covers the
    /// whole screen.
    case gate
  }

  /// Who is typing. Logging in again is still them, and signing out is not.
  public struct Typist: Sendable {
    fileprivate let era: Int
  }

  private struct Place {
    weak var hold: DraftHold?
  }

  public private(set) var cover: Cover?
  /// The forms on screen, the one in front last.
  private var places: [Place] = []
  /// Counts the times what was typed went with whoever typed it, so that
  /// nothing is ever sent for the next runner.
  private var era = 0
  private var logIns = 0
  private var waiting: [CheckedContinuation<Bool, Never>] = []
  /// The sign-in the forms on screen belong to.
  private var turn: Int?
  /// Where the runner goes if they give up what the forms hold.
  private var leaving: (() -> Void)?
  /// Whether the form in front asks if what is typed may go.
  public private(set) var isAskingToLeave = false
  private let isSignedIn: () async -> Bool

  public init(isSignedIn: @escaping () async -> Bool) {
    self.isSignedIn = isSignedIn
  }

  /// Whether a form on screen holds something that would be lost.
  public var isHeld: Bool {
    places.contains { $0.hold?.hasWork == true }
  }

  /// Whether something lies over a form now. The form stays until that goes,
  /// also when what it held was saved meanwhile.
  public var isCovering: Bool {
    cover != nil && places.contains { $0.hold != nil }
  }

  // MARK: The form's side

  /// A form is on screen, and whether it holds something now. `giveUp` is what
  /// its own Discard does, besides closing it.
  public func hold(_ hold: DraftHold, hasWork: Bool, giveUp: @escaping () -> Void = {}) {
    update(hold, hasWork: hasWork, giveUp: giveUp)
    if !places.contains(where: { $0.hold === hold }) {
      places.append(Place(hold: hold))
    }
  }

  /// What a form holds changed. One that is covered, and so has left, does not
  /// come back in front.
  public func update(_ hold: DraftHold, hasWork: Bool, giveUp: @escaping () -> Void) {
    hold.hasWork = hasWork
    hold.giveUp = giveUp
    // Also tells whoever watches `isHeld`.
    places.removeAll { $0.hold == nil }
  }

  /// A form went away. One that is only covered has not.
  public func leave(_ hold: DraftHold) {
    if cover != .gate {
      places.removeAll { $0.hold == nil || $0.hold === hold }
    }
  }

  /// Whether this form is the one to draw the cover: only what is in front can
  /// show a sheet.
  public func isInFront(_ hold: DraftHold) -> Bool {
    places.last { $0.hold != nil }?.hold === hold
  }

  /// Sends what a form holds. If the session turns out to be over, it waits
  /// for the runner to log in again and sends the same thing again, so
  /// `action` makes no new key. It throws a `CancellationError` when they sign
  /// out instead.
  ///
  /// Every request in `action` leaves under the sign-in it began with, so what
  /// belongs together goes in one `action`. One inside another is part of it.
  public func sending<Answer>(_ action: () async throws -> Answer) async throws -> Answer {
    if SignInTurn.current != nil {
      return try await action()
    }
    let (sentIn, sentAfter) = (era, logIns)
    do {
      return try await SignInTurn.$current.withValue(turn) { try await action() }
    } catch let failure as any SessionEnding where failure.endsSession {
      guard await isBack(era: sentIn, logIns: sentAfter) else { throw CancellationError() }
      return try await sending(action)
    }
  }

  public var typist: Typist {
    Typist(era: era)
  }

  /// For something sent in parts, before each: throws a `CancellationError`
  /// where whoever started it is gone.
  public func check(_ typist: Typist) throws {
    if typist.era != era {
      throw CancellationError()
    }
  }

  // MARK: Leaving for another screen

  /// Goes to a place that takes the forms away. While one holds something, the
  /// form in front asks first.
  public func leaveForms(_ depart: @escaping () -> Void) {
    guard isHeld else {
      depart()
      return
    }
    leaving = depart
    isAskingToLeave = true
  }

  /// The question closed. Its button may answer only after that, so where it
  /// leads is kept.
  public func stopAsking() {
    isAskingToLeave = false
  }

  /// The runner gives up what the forms hold.
  public func discard() {
    for hold in places.compactMap(\.hold) where hold.hasWork {
      hold.hasWork = false
      hold.giveUp()
    }
    isAskingToLeave = false
    let depart = leaving
    leaving = nil
    depart?()
  }

  private func isBack(era sentIn: Int, logIns sentAfter: Int) async -> Bool {
    // Still signed in means the refusal was of an older token. Under Log in it
    // may be someone else, so the root is waited for: it compares the accounts.
    let isStillSignedIn = await isSignedIn()
    if era != sentIn {
      return false
    }
    if logIns != sentAfter || (isStillSignedIn && cover != .logIn) {
      return true
    }
    let isBack = await withCheckedContinuation { waiting.append($0) }
    // They may have gone again before this went on.
    return isBack && era == sentIn
  }

  // MARK: The root's side

  /// Lays something over the form, or takes it away.
  public func show(_ cover: Cover?) {
    self.cover = cover
  }

  /// What is typed from now on is for the runner of this sign-in.
  public func belong(to turn: Int?) {
    self.turn = turn
  }

  /// The same runner is back, and what waited is sent.
  public func loggedInAgain() {
    logIns += 1
    answer(true)
  }

  /// Whoever typed it is gone, and it goes with them.
  public func abandon() {
    era += 1
    places = []
    leaving = nil
    isAskingToLeave = false
    answer(false)
  }

  private func answer(_ isBack: Bool) {
    let waited = waiting
    waiting = []
    for form in waited {
      form.resume(returning: isBack)
    }
  }
}
