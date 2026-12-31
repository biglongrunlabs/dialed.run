import DialedDomain
import XCTest

/// The checks over every state of Log a run. What each one does is in
/// `LogScreenTests`.
final class LogCheckTests: XCTestCase {
  @MainActor
  func testTheDistance() {
    let page = launchStubbed("logNoDistance", on: "runDistance")
    expect(page.button("Next"), "distance")
    checkScreen(page.app, .runDistance, state: "distance")
  }

  @MainActor
  func testTheKit() {
    let page = launchStubbed("logKit", on: "attachKit")
    expect(page.button("That's it"), "kit")
    checkScreen(page.app, .attachKit, state: "kit")
  }

  @MainActor
  func testAKitWithNoSuggestion() {
    let page = launchStubbed("logKitNoSuggestion", on: "attachKit")
    expect(page.text(containing: "No usual kit"), "kit-no-suggestion")
    checkScreen(page.app, .attachKit, state: "kit-no-suggestion")
  }

  @MainActor
  func testAKitThatWillBePrivate() {
    let page = launchStubbed("logKitUnconfirmed", on: "attachKit")
    expect(page.text(containing: "This run saves private."), "kit-unconfirmed")
    checkScreen(page.app, .attachKit, state: "kit-unconfirmed")
  }

  @MainActor
  func testAKitWithNoWeatherYet() {
    let page = launchStubbed("logKitWaitingForWeather", on: "attachKit")
    expect(page.text(containing: "Suggestion comes with the weather"), "kit-no-weather-yet")
    checkScreen(page.app, .attachKit, state: "kit-no-weather-yet")
  }

  @MainActor
  func testAnEmptyCloset() {
    let page = launchStubbed("logEmptyCloset", on: "attachKit")
    expect(page.button("Add a piece, opens the web"), "kit-empty-closet")
    checkScreen(page.app, .attachKit, state: "kit-empty-closet")
  }

  @MainActor
  func testARunThatIsOffline() {
    let page = launchStubbed("logOffline", on: "attachKit")
    expect(page.button("Try again"), "kit-offline")
    checkScreen(page.app, .attachKit, state: "kit-offline")
  }

  @MainActor
  func testARunThatIsRefused() {
    let page = launchStubbed("logRefused", on: "attachKit")
    expect(page.text(containing: "This run can't be logged."), "kit-refused")
    checkScreen(page.app, .attachKit, state: "kit-refused")
  }

  @MainActor
  func testTheVerdict() {
    let page = launchStubbed("logVerdict", on: "verdict")
    expect(page.button("Log it"), "verdict")
    checkScreen(page.app, .verdict, state: "verdict")
  }

  @MainActor
  func testAVerdictThatWillBePrivate() {
    let page = launchStubbed("logVerdictUnconfirmed", on: "verdict")
    expect(page.text(containing: "This run saves private."), "verdict-unconfirmed")
    checkScreen(page.app, .verdict, state: "verdict-unconfirmed")
  }

  @MainActor
  func testAKitThatDidNotSend() {
    let page = launchStubbed("logSavesOffline", on: "attachKit")
    expect(page.button("Change"), "the suggestion")
    XCTAssertTrue(page.reach(page.button("Change")))
    page.button("Change").tapAtRest()
    XCTAssertTrue(page.reach(page.button("Next — did it work?")))
    page.button("Next — did it work?").tapAtRest()
    expect(page.text(containing: "It may have saved"), "what is not known")
    page.goToTheTop(of: .attachKit)
    checkScreen(page.app, .attachKit, state: "kit-not-sent")
  }

  @MainActor
  func testACategory() {
    let page = launchStubbed("logKitNoSuggestion", on: "attachKit")
    XCTAssertTrue(page.reach(page.button("All Tops")))
    page.button("All Tops").tapAtRest()
    expect(page.screen("kitCategory"), "the whole group")
    checkScreen(page.app, .kitCategory, state: "category")
  }

  @MainActor
  func testTheSpecifics() {
    let page = launchStubbed("logVerdict", on: "verdict")
    XCTAssertTrue(page.reach(page.button("Anything specific?")))
    page.button("Anything specific?").tapAtRest()
    expect(page.screen("specifics"), "the page")
    checkScreen(page.app, .specifics, state: "specifics")
  }

  @MainActor
  func testAVerdictThatIsNoted() {
    let page = launchStubbed("logVerdict", on: "verdict")
    XCTAssertTrue(page.reach(page.button("A bit cold")))
    page.button("A bit cold").tapAtRest()
    XCTAssertTrue(page.reach(page.button("Log it")))
    page.button("Log it").tapAtRest()
    expect(page.text(containing: "is now on 9 of 10 runs"), "Noted")
    checkScreen(page.app, .verdict, state: "verdict-noted")
  }
}
