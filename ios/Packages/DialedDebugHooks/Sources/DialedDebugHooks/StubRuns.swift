#if DEBUG
  public import DialedPlatform
  public import DialedRunStore
  import DialedDomain
  import Foundation

  /// Apple Health, the notification question and the waiting runs, played for a
  /// scenario about Log a run.
  public struct RunEdges: Sendable {
    public let health: any HealthAccess
    public let notifications: any NotificationAccess
    public let store: any RunStore
  }

  extension StubScenario {
    var runs: RunEdges? {
      switch self {
      case .runsNoHealth: edges(.unavailable, [])
      case .runsNotSetUp: edges(.notAsked, StubRunStore.waiting)
      case .runsNoneYet: edges(.asked, [])
      case .runsReady: edges(.asked, StubRunStore.waiting)
      default: nil
      }
    }

    private func edges(_ health: HealthSetup, _ runs: [LoggableRun]) -> RunEdges {
      RunEdges(
        health: StubHealth(health), notifications: StubNotices(health),
        store: StubRunStore(runs)
      )
    }
  }

  /// Being asked is all that changes, and no system sheet comes.
  private actor StubHealth: HealthAccess {
    private var now: HealthSetup

    init(_ now: HealthSetup) {
      self.now = now
    }

    func setup() async throws -> HealthSetup {
      now
    }

    func ask() async throws {
      now = .asked
    }
  }

  private actor StubNotices: NotificationAccess {
    private var now: NotificationPermission

    init(_ health: HealthSetup) {
      now = health == .notAsked ? .notAsked : .allowed
    }

    func permission() async -> NotificationPermission {
      now
    }

    func ask() async throws {
      now = .allowed
    }
  }

  private actor StubRunStore: RunStore {
    /// 6.2 miles an hour ago, 3.1 indoors yesterday, and one with no distance.
    static var waiting: [LoggableRun] {
      [
        run(hoursAgo: 1, seconds: 3130, metres: 9978),
        run(hoursAgo: 24, seconds: 1664, metres: 5000, isIndoor: true),
        run(hoursAgo: 26, seconds: 2892, metres: nil)
      ]
    }

    private var list: [LoggableRun]

    init(_ list: [LoggableRun]) {
      self.list = list
    }

    private static func run(
      hoursAgo: Double, seconds: Int, metres: Double?, isIndoor: Bool = false
    ) -> LoggableRun {
      LoggableRun(
        id: UUID(),
        interval: RunInterval(
          start: Date(timeIntervalSinceNow: -hoursAgo * 3600),
          duration: RunDuration(seconds: seconds)
        ),
        isIndoor: isIndoor, distance: metres.map(Distance.init)
      )
    }

    func runs() async throws -> [LoggableRun] {
      list
    }

    func refresh() async throws {}

    func open(_ workout: UUID) async throws -> LoggableRun? {
      list.first { $0.id == workout }
    }

    func send(_ workout: UUID, distance: Distance?) async throws -> LoggableRun? {
      change(workout) { run in
        run.serverID = RunID("01KD0000000000000000000000")
        run.distance = distance ?? run.distance
      }
      return try await open(workout)
    }

    func attached(kit: String, to workout: UUID) async throws {
      change(workout) { $0.kitID = kit }
    }

    func savedVerdict(on workout: UUID) async throws {
      list.removeAll { $0.id == workout }
    }

    private func change(_ workout: UUID, _ change: (inout LoggableRun) -> Void) {
      for index in list.indices where list[index].id == workout {
        change(&list[index])
      }
    }
  }
#endif
