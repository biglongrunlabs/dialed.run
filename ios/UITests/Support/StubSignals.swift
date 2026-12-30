import XCTest

/// What a stubbed app tells its test. The app's side is `TestSignal`, in
/// `DialedDebugHooks`.
enum StubSignal: String {
  /// The feed was read from its top.
  case feedRead = "run.dialed.stub.feed-read"

  /// Make it before what the app answers, and wait for it after.
  func expectation() -> XCTestExpectation {
    XCTDarwinNotificationExpectation(notificationName: rawValue)
  }
}

/// What a test tells the stubbed app, once the test has seen the screen wait
/// for it. The app's side is `TestOrder`, in `DialedDebugHooks`.
enum StubOrder: String {
  /// A page has waited for so long that the runner is told.
  case websiteIsLate = "website-is-late"
  /// What the last runner left in the browser sheet is gone.
  case websiteIsClear = "website-is-clear"

  func give() throws {
    let folder = try XCTUnwrap(
      ProcessInfo.processInfo.environment["SIMULATOR_SHARED_RESOURCES_DIRECTORY"]
    )
    try Data().write(to: URL(filePath: folder).appending(path: "dialed-stub-\(rawValue)"))
  }
}
