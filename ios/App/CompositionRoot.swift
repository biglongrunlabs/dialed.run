import DialedAdapters
import DialedAPI
import DialedClosetStore
import DialedDebugHooks
import DialedDesignCore
import DialedDomain
import DialedMedia
import DialedPlatform
import DialedRunStore
import Foundation
import Log

/// Builds the real dependencies once. The models screens bind to are made in
/// `Composition/`, in one file per feature. It calls
/// `DialedDebugHooks.configure(_:)` once, unconditionally: in Release that
/// reads nothing (docs/ios/workplan/05-testing.md, section 4).
struct CompositionRoot {
  let debug: DebugSettings
  let clock = SystemClock()
  /// The website, whose pages the app opens.
  let website: URL
  /// The API, which is on a host of its own (D-252).
  let api: URL
  /// Shut until what the last runner left in the browser sheet is gone.
  let websiteDoor: WebsiteDoor
  let sessions: SessionStore
  let services: any AppServices
  let closet: any ClosetStore
  let photos: PhotoLoader
  /// The narrower audiences still to reach the server.
  let owed: OwedAudiences
  /// What is one runner's and is nowhere else, told who is signed in. The run
  /// store joins it once the app notices runs (#1972): there are none on the
  /// phone yet to hide or forget.
  var runs: any RunOwnership {
    owed
  }

  /// This build's own. Nothing where it is not one the server could name.
  let version = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String)
    .flatMap(AppVersion.init)
  let camera: any Camera
  /// Apple Health and the runs to log. None until the app can send a run
  /// (#1916), and the website logs it.
  let runEdges: RunEdges?
  /// Where the last answer about what is unfinished is kept.
  let gateMemory: URL

  init(
    environment: [String: String], websiteData: any WebsiteData = SystemWebsiteData()
  ) {
    debug = DialedDebugHooks.configure(environment)
    // A lane's own Worker is both.
    website = debug.apiBaseURL ?? Self.production
    api = debug.apiBaseURL ?? DialedClient.contractServer ?? website
    sessions = SessionStore(keychain: debug.keychain() ?? InstalledKeychain(
      SystemKeychain(), mark: .applicationSupportDirectory.appending(path: "installed")
    ))
    services = debug.services(sessions)
      ?? LiveServices(client: DialedClient(server: api, sessions: sessions))
    camera = debug.camera() ?? SystemCamera()
    runEdges = debug.runs()
    let folder = debug.folder()
    let kept = folder ?? URL.applicationSupportDirectory.appending(path: "Runner")
    closet = PhoneClosetStore(source: services, file: kept.appending(path: "closet"), clock: clock)
    owed = OwedAudiences(file: kept.appending(path: "audiences"), service: services, clock: clock) {
      try await Task.sleep(for: $0)
    }
    gateMemory = kept.appending(path: "gate")
    let browser = debug.websiteData() ?? websiteData
    websiteDoor = WebsiteDoor(
      note: kept.appending(path: "website"),
      sleep: debug.websitePatience() ?? { try await Task.sleep(for: $0) },
      clear: { await browser.clear() }
    )
    photos = PhotoLoader(
      source: services, folder: (folder ?? .cachesDirectory).appending(path: "Photos"),
      clock: clock
    )
  }

  /// `dialed.run` itself is the marketing site (D-99).
  private static let production = URL(string: "https://app.dialed.run") ?? URL(filePath: "/")
}
