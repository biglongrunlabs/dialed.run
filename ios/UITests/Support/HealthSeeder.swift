import XCTest

/// Apple Health for a journey: a made-up workout, and Apple's own sheet
/// answered. The names are `HealthSeed`'s, in `DialedDebugHooks`.
@MainActor
struct HealthSeeder {
  let app: XCUIApplication

  /// Forgets what the app was allowed, and has its next launch save these
  /// workouts. Call it before the launch.
  static func prepare(_ app: XCUIApplication, seed: String) -> HealthSeeder {
    app.launchEnvironment["DIALED_SEED_HEALTH"] = seed
    return reset(app)
  }

  /// Only forgets what the app was allowed.
  static func reset(_ app: XCUIApplication) -> HealthSeeder {
    app.resetAuthorizationStatus(for: .health)
    return HealthSeeder(app: app)
  }

  /// Allows everything on the sheet that is up. There is one for reading and
  /// one for saving. A journey answers one before it causes the other: a sheet
  /// asked for while another is closing never appears.
  func allowAll(file: StaticString = #filePath, line: UInt = #line) {
    let all = app.descendants(matching: .any)["UIA.Health.AuthSheet.AllCategoryButton"].firstMatch
    guard all.waitForExistence(timeout: .system) else {
      XCTFail("Apple Health's sheet never appeared:\n\(app.debugDescription)", file: file, line: line)
      return
    }
    all.tapAtRest(file: file, line: line)
    let allow = app.buttons["UIA.Health.Allow.Button"].firstMatch
    let isOn = allow.wait(for: \.isEnabled, toEqual: true, timeout: .change)
    XCTAssertTrue(isOn, "Allow stayed off", file: file, line: line)
    allow.tapAtRest(file: file, line: line)
    XCTAssertTrue(all.waitForNonExistence(timeout: .change), "the sheet stayed up", file: file, line: line)
  }
}
