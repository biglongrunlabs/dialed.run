import DialedDomain
import DialedPlatform
import DialedRunStore
import DialedTestSupport
import Foundation
import Runs
import Testing

/// Apple's two questions. Each is answered as told, and counted.
private actor Permissions: HealthAccess, NotificationAccess {
  private(set) var log: [String] = []
  private var health: HealthSetup
  private var notifications: NotificationPermission
  private var isBroken = false
  private var isUnreadable = false
  private var during: (@Sendable () async -> Void)?
  private var whileAnswering: (@Sendable () async -> Void)?

  init(_ health: HealthSetup, _ notifications: NotificationPermission) {
    self.health = health
    self.notifications = notifications
  }

  /// Asking throws, and changes nothing.
  func breakDown() {
    isBroken = true
  }

  func becomeUnreadable() {
    isUnreadable = true
  }

  func becomeReadable() {
    isUnreadable = false
  }

  func during(_ work: @escaping @Sendable () async -> Void) {
    during = work
  }

  /// Runs once, while the next answer is on its way.
  func duringSetup(_ work: @escaping @Sendable () async -> Void) {
    whileAnswering = work
  }

  func setup() async throws -> HealthSetup {
    let isUnreadable = isUnreadable
    let work = whileAnswering
    whileAnswering = nil
    await work?()
    if isUnreadable {
      throw Failed()
    }
    return health
  }

  func permission() async -> NotificationPermission {
    notifications
  }

  func askHealth() async throws {
    try await count("health")
    health = .asked
  }

  func askNotifications() async throws {
    try await count("notifications")
    notifications = .denied
  }

  func ask() async throws {}

  func looked() {
    log.append("looked")
  }

  private func count(_ question: String) async throws {
    log.append(question)
    await during?()
    if isBroken {
      throw Failed()
    }
  }
}

/// `ask()` is in both protocols, so each has its own door.
private struct Health: HealthAccess {
  let permissions: Permissions

  func setup() async throws -> HealthSetup {
    try await permissions.setup()
  }

  func ask() async throws {
    try await permissions.askHealth()
  }
}

private struct Notices: NotificationAccess {
  let permissions: Permissions

  func permission() async -> NotificationPermission {
    await permissions.permission()
  }

  func ask() async throws {
    try await permissions.askNotifications()
  }
}

private extension LogRunModel {
  func isReady(with runs: [UUID]) -> Bool {
    if case let .ready(rows) = content {
      rows.map(\.id) == runs
    } else {
      false
    }
  }
}

@MainActor
struct LogRunModelTests {
  private func model(
    _ permissions: Permissions, _ store: any RunStore, unit: DistanceUnit = .miles
  ) -> LogRunModel {
    LogRunModel(
      health: Health(permissions: permissions),
      notifications: Notices(permissions: permissions), store: store,
      unit: { unit }, clock: FixedClock(morning), zone: chicago,
      lookForRuns: { await permissions.looked() }
    )
  }

  private func store(_ runs: LoggableRun...) throws -> FakeRunStore {
    try FakeRunStore(runs, serverID: runID())
  }

  @Test func `it knows nothing until it has looked`() throws {
    let model = try model(Permissions(.asked, .allowed), store())
    #expect(model.screen == .logRun)
    #expect(model.content == .loading)
    #expect(model.question == nil)
    #expect(model.page == nil)
  }

  @Test func `without Apple Health there is only entering by hand`() async throws {
    let permissions = Permissions(.unavailable, .notAsked)
    let model = try model(permissions, store())
    await model.load()
    #expect(model.content == .byHandOnly)
    #expect(await permissions.log.isEmpty)
    model.enterByHand()
    #expect(model.page == .runByHand)
  }

  @Test func `it offers Health first, and nothing is asked until Set it up`() async throws {
    let permissions = Permissions(.notAsked, .notAsked)
    let model = try model(permissions, store())
    await model.load()
    #expect(model.content == .offerHealth)
    #expect(model.question == nil)
    await model.proceed()
    #expect(await permissions.log.isEmpty)
  }

  @Test func `each question has its page, and the list comes after both`() async throws {
    let permissions = Permissions(.notAsked, .notAsked)
    let model = try model(permissions, store(waiting()))
    await model.load()
    await model.setUp()
    #expect(model.question == .health)
    #expect(await permissions.log.isEmpty)
    await model.proceed()
    #expect(model.question == .notifications)
    #expect(await permissions.log == ["health", "looked"])
    #expect(model.content == .offerHealth)
    await model.proceed()
    #expect(model.question == nil)
    #expect(await permissions.log == ["health", "looked", "notifications", "looked"])
    guard case .ready = model.content else {
      Issue.record("no list: \(model.content)")
      return
    }
  }

  @Test func `a second press of Continue asks nothing more`() async throws {
    let permissions = Permissions(.notAsked, .allowed)
    let model = try model(permissions, store())
    await model.setUp()
    await permissions.during { await model.proceed() }
    await model.proceed()
    #expect(await permissions.log == ["health", "looked", "looked"])
    #expect(model.content == .noneYet)
  }

  @Test func `a page closes when Apple could not ask`() async throws {
    let permissions = Permissions(.notAsked, .notAsked)
    let model = try model(permissions, store())
    await model.load()
    await permissions.breakDown()
    await model.setUp()
    await model.proceed()
    #expect(model.question == nil)
    #expect(model.content == .offerHealth)
  }

  @Test func `setting up that was cut short goes on, and once`() async throws {
    let permissions = Permissions(.asked, .notAsked)
    let model = try model(permissions, store())
    await model.load()
    #expect(model.question == .notifications)
    await permissions.breakDown()
    await model.proceed()
    #expect(model.question == nil)
    #expect(model.content == .noneYet)
  }

  @Test func `a Health that cannot be read changes nothing`() async throws {
    let permissions = Permissions(.notAsked, .notAsked)
    let model = try model(permissions, store())
    await permissions.becomeUnreadable()
    await model.load()
    await model.setUp()
    #expect(model.content == .loading)
    #expect(model.question == nil)
  }

  @Test func `what the phone could not say is asked again after a look`() async throws {
    let permissions = Permissions(.asked, .allowed)
    let run = waiting()
    let model = try model(permissions, store(run))
    await permissions.becomeUnreadable()
    await model.load()
    await model.looked()
    #expect(model.content == .loading)
    await permissions.becomeReadable()
    await model.looked()
    #expect(model.isReady(with: [run.id]))
    // Loading looks too, so an answered screen is not loaded by a look.
    await model.looked()
    #expect(await permissions.log == ["looked"])
  }

  @Test func `a look that ends while the phone is still asked is not missed`() async throws {
    let permissions = Permissions(.asked, .allowed)
    let run = waiting()
    let model = try model(permissions, store(run))
    await permissions.becomeUnreadable()
    await permissions.duringSetup {
      await permissions.becomeReadable()
      await model.looked()
    }
    await model.load()
    #expect(model.isReady(with: [run.id]))
  }

  @Test func `a run is its distance, its start and its time`() async throws {
    let id = UUID()
    let model = try model(Permissions(.asked, .allowed), store(waiting(id)))
    await model.load()
    guard case let .ready(rows) = model.content else {
      Issue.record("no list: \(model.content)")
      return
    }
    let row = try #require(rows.first)
    #expect(rows.count == 1)
    #expect(row.id == id)
    #expect(row.heading == Forms(shown: "6.2 mi", said: "6.2 miles"))
    #expect(row.start == "Today, 6:04 AM")
    #expect(row.duration == Forms(shown: "48:12", said: "48 minutes 12 seconds"))
    #expect(row.place == nil)
  }

  @Test func `a run with no distance is its time, said once`() async throws {
    let run = waiting(startedAgo: 86400, metres: nil, isIndoor: true)
    let model = try model(Permissions(.asked, .allowed), store(run), unit: .kilometres)
    await model.load()
    guard case let .ready(rows) = model.content else {
      Issue.record("no list: \(model.content)")
      return
    }
    let row = try #require(rows.first)
    #expect(row.heading == Forms(shown: "48:12", said: "48 minutes 12 seconds"))
    #expect(row.duration == nil)
    #expect(row.place?.text == "Indoor")
    #expect(row.start == "Yesterday, 7:00 AM")
  }

  @Test func `what was shown stays when the list cannot be read`() async throws {
    let store = try store(waiting())
    let model = model(Permissions(.asked, .allowed), store)
    await model.load()
    let shown = model.content
    await store.fail(with: Failed())
    await model.load()
    #expect(shown != .loading)
    #expect(model.content == shown)
  }

  @Test func `the list takes in what the server says`() async throws {
    let store = try Refreshing(FakeRunStore([waiting()], serverID: runID()))
    let model = model(Permissions(.asked, .allowed), store)
    await model.load()
    #expect(model.content == .noneYet)
  }
}

/// Its one run turns out to have a verdict on the web.
private struct Refreshing: RunStore {
  let inner: FakeRunStore

  init(_ inner: FakeRunStore) {
    self.inner = inner
  }

  func refresh() async throws {
    for run in try await inner.runs() {
      try await inner.savedVerdict(on: run.id)
    }
  }

  func runs() async throws -> [LoggableRun] {
    try await inner.runs()
  }

  func open(_ workout: UUID) async throws -> LoggableRun? {
    try await inner.open(workout)
  }

  func send(_ workout: UUID, distance: Distance?) async throws -> LoggableRun? {
    try await inner.send(workout, distance: distance)
  }

  func attached(kit: String, to workout: UUID) async throws {
    try await inner.attached(kit: kit, to: workout)
  }

  func savedVerdict(on workout: UUID) async throws {
    try await inner.savedVerdict(on: workout)
  }
}
