import Foundation
import XCTest

@MainActor
extension XCUIApplication {
  /// Launches the app signed in as `account`, on the lane's own Worker, or
  /// on what stands in front of it.
  func launch(as account: SeedClient.Account, on worker: URL? = nil) throws {
    launchEnvironment["DIALED_TEST_SESSION"] = account.token
    try launchOnTheLanesWorker(worker)
  }

  /// Launches the app as a runner has it, on the lane's own Worker: its
  /// session is in the Keychain, so it outlives the app.
  func launchOnTheLanesWorker(_ worker: URL? = nil) throws {
    launchEnvironment["API_BASE_URL"] = try (worker ?? Self.lanesWorker()).absoluteString
    launch()
  }

  static func lanesWorker() throws -> URL {
    try XCTUnwrap(
      ProcessInfo.processInfo.environment["API_BASE_URL"].flatMap { URL(string: $0) },
      "API_BASE_URL is not set; run the journey with ios/scripts/journeys"
    )
  }
}
