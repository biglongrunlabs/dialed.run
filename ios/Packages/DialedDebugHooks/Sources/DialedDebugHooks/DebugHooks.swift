#if DEBUG
  public import Auth
  public import Call
  public import Closet
  public import DialedClosetStore
  public import DialedMedia
  public import DialedOutbox
  public import DialedPlatform
  public import Feed
  public import Foundation
  public import Gates
  public import Log
  import DialedDomain
  import DialedTestSupport

  /// Everything the app's screens ask of the server. The API client is it, and
  /// a screen test's stub.
  public typealias AppServices = AddPieceService & CallSource & ClosetSource & ConditionsSource
    & EntrySource & FeedSource & GateService & LogService & PhotoRemoval & PhotoSource & PhotoUploads
    & PieceSource & SignInService

  /// What a test run asked of a Debug build through its launch environment
  /// and arguments (docs/ios/workplan/05-testing.md, section 4).
  /// `CompositionRoot` calls it once, unconditionally; in Release it reads
  /// nothing.
  public enum DialedDebugHooks {
    public static func configure(
      _ environment: [String: String],
      arguments: [String] = ProcessInfo.processInfo.arguments
    ) -> DebugSettings {
      DebugSettings(
        apiBaseURL: environment["API_BASE_URL"].flatMap { URL(string: $0) },
        stubScenario: environment["DIALED_STUB_SCENARIO"].flatMap(StubScenario.init),
        defect: environment["DIALED_STUB_SCENARIO"].flatMap(A11yDefect.init(scenario:)),
        harness: environment["DIALED_STUB_SCENARIO"].flatMap(SystemHarness.init(scenario:)),
        specimen: environment["DIALED_SPECIMEN"].flatMap(Specimen.init),
        healthSeed: environment["DIALED_SEED_HEALTH"].flatMap(HealthSeed.init),
        isMotionReduced: arguments.contains("-reduceMotion"),
        testSession: environment["DIALED_TEST_SESSION"],
        cameraFixture: value(after: "-FakeCamera", in: arguments).flatMap { StubCamera.Fixture($0) },
        facesFound: value(after: "-FakeFaces", in: arguments).flatMap { StubFaces(rawValue: $0) },
        losesPhotoAnswer: arguments.contains("-LosePhotoAnswer"),
        logsRun: environment["DIALED_LOG_RUN"]
      )
    }

    private static func value(after name: String, in arguments: [String]) -> String? {
      arguments.firstIndex(of: name).map { $0 + 1 }
        .flatMap { arguments.indices.contains($0) ? arguments[$0] : nil }
    }
  }

  public struct DebugSettings: Equatable, Sendable {
    public let apiBaseURL: URL?
    public let stubScenario: StubScenario?
    /// The harness's own screen to show in place of the app, and its defect.
    public let defect: A11yDefect?
    /// The screen that asks iOS itself, to show in place of the app.
    let harness: SystemHarness?
    /// The specimen to show in place of the app.
    public let specimen: Specimen?
    /// The workouts to save to Apple Health once the app is on screen.
    public let healthSeed: HealthSeed?
    /// Whether the app moves as if Reduce Motion is on.
    public let isMotionReduced: Bool
    /// A bearer token a journey starts signed in with. It is held in memory
    /// and never reaches the Keychain.
    public let testSession: String?
    let cameraFixture: StubCamera.Fixture?
    let facesFound: StubFaces?
    let losesPhotoAnswer: Bool

    /// What stands in for the camera, which a simulator does not have.
    public func camera() -> (any Camera)? {
      cameraFixture.map(StubCamera.init)
    }

    /// Where photos are sent: `uploads`, unless a test asked to lose an answer.
    public func photoUploads(_ uploads: any PhotoUploads) -> any PhotoUploads {
      losesPhotoAnswer ? LostAnswer(uploads: uploads) : uploads
    }

    /// What stands in for the look for faces, on a photo with nobody in it.
    public func faceDetector() -> (any FaceDetector)? {
      facesFound
    }

    /// A run on the server a journey starts logging, in place of the closet.
    let logsRun: String?

    /// The run to start at, until the list of waiting runs opens one (#1972).
    public func runBeingLogged() -> (any RunBeingLogged)? {
      logsRun.map { PretendRun(id: $0) } ?? stubScenario?.run
    }

    /// Apple Health and the waiting runs, when a scenario plays them.
    public func runs() -> RunEdges? {
      stubScenario?.runs
    }

    private static let runner = Account(
      id: "stub", email: "dana@example.com", isEmailConfirmed: false
    )

    /// A Keychain that ends with the app, for a run that must leave nothing on
    /// the phone. None in an ordinary run.
    public func keychain() -> (any KeychainStore)? {
      guard stubScenario != nil || testSession != nil else { return nil }
      let keychain = MemoryKeychain()
      if let session = testSession ?? (stubScenario?.startsSignedIn == true ? "stub" : nil) {
        try? keychain.write(Data(session.utf8), to: .session)
      }
      // A journey's comes from the server.
      if stubScenario?.startsSignedIn == true, let runner = try? JSONEncoder().encode(Self.runner) {
        try? keychain.write(runner, to: .account)
      }
      return keychain
    }

    /// A new folder for what such a run keeps, holding what its scenario says
    /// an earlier start left there.
    public func folder() -> URL? {
      guard stubScenario != nil || testSession != nil else { return nil }
      let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
      if let saved = stubScenario?.saved {
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? JSONEncoder().encode(saved).write(to: folder.appending(path: "closet"))
        // Whose it is, or the app removes it.
        try? Data(Self.runner.id.utf8).write(to: folder.appending(path: "gate.owner"))
      }
      return folder
    }

    /// The browser sheet's data, when a scenario plays it.
    public func websiteData() -> (any WebsiteData)? {
      switch stubScenario {
      case .websiteOpensLate: ClearedOnceTold()
      case .websiteStaysShut: SlowlyCleared(time: .seconds(3600))
      default: nil
      }
    }

    /// How long a page waits before it says so: until the test has seen it wait.
    public func websitePatience() -> (@MainActor (Duration) async throws -> Void)? {
      switch stubScenario {
      case .websiteOpensLate, .websiteStaysShut: { _ in try await TestOrder.websiteIsLate.wait() }
      default: nil
      }
    }

    /// The server's part, when a scenario plays it.
    public func services(_ sessions: SessionStore) -> (any AppServices)? {
      stubScenario.map { StubServices(scenario: $0, sessions: sessions) }
    }
  }

  /// A clearing that takes as long as it is told to.
  private struct SlowlyCleared: WebsiteData {
    let time: Duration

    func clear() async {
      try? await Task.sleep(for: time)
    }
  }

  /// A clearing that ends when the test says so.
  private struct ClearedOnceTold: WebsiteData {
    func clear() async {
      try? await TestOrder.websiteIsClear.wait()
    }
  }

  /// A screen that shows every value of one design contract.
  public enum Specimen: String, Sendable {
    case color
    case form
    case icon
    case motion
    case photos
    case primitives
    case sheets
    case shell
    case type
  }
#else
  public import Auth
  public import Call
  public import Closet
  public import DialedClosetStore
  public import DialedMedia
  public import DialedOutbox
  public import DialedPlatform
  public import DialedRunStore
  public import Feed
  public import Foundation
  public import Gates
  public import Log

  /// Everything the app's screens ask of the server. The API client is it, and
  /// a screen test's stub.
  public typealias AppServices = AddPieceService & CallSource & ClosetSource & ConditionsSource
    & EntrySource & FeedSource & GateService & LogService & PhotoRemoval & PhotoSource & PhotoUploads
    & PieceSource & SignInService

  /// What Log a run needs of the phone.
  public struct RunEdges: Sendable {
    public let health: any HealthAccess
    public let notifications: any NotificationAccess
    public let store: any RunStore
  }

  public enum DialedDebugHooks {
    public static func configure(_: [String: String]) -> DebugSettings {
      DebugSettings()
    }
  }

  public struct DebugSettings: Equatable, Sendable {
    public let apiBaseURL: URL? = nil

    public func runBeingLogged() -> (any RunBeingLogged)? {
      nil
    }

    public func runs() -> RunEdges? {
      nil
    }

    public func keychain() -> (any KeychainStore)? {
      nil
    }

    public func folder() -> URL? {
      nil
    }

    public func websiteData() -> (any WebsiteData)? {
      nil
    }

    public func websitePatience() -> (@MainActor (Duration) async throws -> Void)? {
      nil
    }

    public func services(_: SessionStore) -> (any AppServices)? {
      nil
    }

    public func camera() -> (any Camera)? {
      nil
    }

    public func faceDetector() -> (any FaceDetector)? {
      nil
    }

    public func photoUploads(_ uploads: any PhotoUploads) -> any PhotoUploads {
      uploads
    }
  }
#endif
