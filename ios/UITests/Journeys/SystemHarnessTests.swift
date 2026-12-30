import XCTest

/// Apple Health and iOS's own alerts, answered the way a journey needs them
/// (docs/ios/testing.md, "Apple Health and system alerts").
final class SystemHarnessTests: XCTestCase {
  @MainActor
  func testAWorkoutSavedToHealthIsReadBack() {
    for (seed, line) in [
      ("recent-run", "5000 m, asked about"), ("old-run", "5000 m, tooOld")
    ] {
      let app = XCUIApplication()
      app.launchEnvironment["DIALED_STUB_SCENARIO"] = "system.health"
      let health = HealthSeeder.prepare(app, seed: seed)
      let screen = SystemHarnessScreen(app: app, name: "health")
      launch(app, until: screen.line, "the Health harness")
      screen.tap("read")
      health.allowAll()
      screen.says("asked")
      screen.tap("save")
      health.allowAll()
      screen.says(line)
      app.terminate()
    }
  }

  /// iOS asks once and keeps the answer, so only a new or erased simulator
  /// shows the alert. On any other this checks that it does not.
  @MainActor
  func testTheNotificationAlertIsAnsweredOnce() {
    let app = XCUIApplication()
    app.launchEnvironment["DIALED_STUB_SCENARIO"] = "system.notifications"
    let screen = SystemHarnessScreen(app: app, name: "notifications")
    let springboard = Springboard()
    launch(app, until: screen.line, "the notifications harness")
    if screen.answer() == "notAsked" {
      screen.tap("ask")
      springboard.allow()
    }
    screen.says("allowed")

    app.terminate()
    launch(app, until: screen.line, "the notifications harness, again")
    screen.says("allowed")
    screen.tap("ask")
    XCTAssertFalse(springboard.alert.waitForExistence(timeout: .hold), "iOS asked again")
  }
}
