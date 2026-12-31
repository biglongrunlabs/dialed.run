public import DialedDomain
public import DialedPlatform
public import DialedRunStore
public import Foundation
public import Observation

/// Log a run (iOS-1 item 10f): the runs from Apple Health that are ready to
/// log, and the pages that come before Apple's two questions.
@MainActor
@Observable
public final class LogRunModel {
  /// Entering a run by hand is offered beside every one of them.
  public enum Content: Equatable, Sendable {
    case loading
    /// This device has no Apple Health.
    case byHandOnly
    case offerHealth
    /// None yet, or Health is off: iOS never says which.
    case noneYet
    case ready([RunRow])
  }

  public let screen = ScreenID.logRun
  public private(set) var content = Content.loading
  /// The page of ours that is open, before the question Apple asks.
  public private(set) var question: HealthSetupStep?
  /// The page of the website that is open over this screen.
  public var page: WebPage?

  private var isAsking = false
  /// The phone could not say yet, as before it knows who is signed in.
  private var isUnanswered = false
  /// The looks at Apple Health that ended while this was on screen.
  private var looks = 0
  private let health: any HealthAccess
  private let notifications: any NotificationAccess
  private let store: any RunStore
  private let unit: @Sendable () async -> DistanceUnit
  private let clock: any Clock
  private let zone: TimeZone
  private let lookForRuns: @Sendable () async -> Void

  /// `unit` is the runner's own, asked for with each list. `lookForRuns` reads
  /// what is new in Apple Health into the store.
  public init(
    health: any HealthAccess, notifications: any NotificationAccess, store: any RunStore,
    unit: @escaping @Sendable () async -> DistanceUnit, clock: any Clock, zone: TimeZone,
    lookForRuns: @escaping @Sendable () async -> Void
  ) {
    self.health = health
    self.notifications = notifications
    self.store = store
    self.unit = unit
    self.clock = clock
    self.zone = zone
    self.lookForRuns = lookForRuns
  }

  /// The screen appeared, the app came to the front, or a page of the website
  /// closed.
  public func load() async {
    let before = looks
    guard let setup = try? await health.setup() else {
      isUnanswered = true
      // One that ended meanwhile found nobody waiting for it.
      if looks != before {
        await looked()
      }
      return
    }
    isUnanswered = false
    let isFirst = content == .loading
    switch setup {
    case .unavailable: content = .byHandOnly
    case .notAsked: content = .offerHealth
    case .asked:
      if isFirst {
        // Setting up was cut short between the two questions.
        question = await nextQuestion()
      }
      await listRuns()
    }
  }

  /// A look at Apple Health ended. One follows as soon as the phone knows who
  /// is signed in, so what could not be answered is asked again.
  public func looked() async {
    looks += 1
    if isUnanswered {
      await load()
    }
  }

  public func setUp() async {
    question = await nextQuestion()
  }

  /// Continue: Apple asks, and then comes the next page or the list.
  public func proceed() async {
    guard let asked = question, !isAsking else { return }
    isAsking = true
    defer { isAsking = false }
    switch asked {
    case .health:
      try? await health.ask()
      // The first look sets where the runs start from, so it does not wait
      // for the next page: a run finished before it would never be found.
      await lookForRuns()
    case .notifications: try? await notifications.ask()
    }
    let next = await nextQuestion()
    // The same one again means Apple could not ask it. The page has no way
    // out but Continue, so it closes.
    question = next == asked ? nil : next
    if question == nil {
      await load()
    }
  }

  public func enterByHand() {
    page = .runByHand
  }

  private func nextQuestion() async -> HealthSetupStep? {
    guard let setup = try? await health.setup() else { return nil }
    return await HealthSetupStep(health: setup, notifications: notifications.permission())
  }

  /// What the phone has first, then what the server says of the runs sent.
  private func listRuns() async {
    await lookForRuns()
    await show()
    try? await store.refresh()
    await show()
  }

  /// What was shown stays when the list cannot be read, as on a locked phone.
  private func show() async {
    guard let runs = try? await store.runs() else { return }
    let unit = await unit()
    let rows = runs.map { RunRow($0, in: unit, now: clock.now(), zone: zone) }
    content = rows.isEmpty ? .noneYet : .ready(rows)
  }
}
