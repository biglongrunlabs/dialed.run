import DialedDomain
import XCTest

/// The app on one of its screens: the one place that says how a screen's
/// parts are found.
@MainActor
struct AppPage {
  let app: XCUIApplication

  func screen(_ name: String) -> XCUIElement {
    app.descendants(matching: .any)["screen.\(name)"].firstMatch
  }

  func heading(_ label: String) -> XCUIElement {
    app.staticTexts[label].firstMatch
  }

  /// Text by what it says somewhere in it.
  func text(containing words: String) -> XCUIElement {
    app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
  }

  /// Several texts that VoiceOver reads as one thing, by what is said somewhere
  /// in it. Such a thing is not a text to XCUITest.
  func group(saying words: String) -> XCUIElement {
    app.descendants(matching: .any)
      .matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
  }

  /// A bar of Your conditions, which VoiceOver reads as one thing.
  func bar(_ label: String) -> XCUIElement {
    app.descendants(matching: .any)[label].firstMatch
  }

  func button(_ label: String) -> XCUIElement {
    app.buttons[label].firstMatch
  }

  /// An answer in the system's own action sheet. The button that asked may have
  /// the same label.
  func answer(_ label: String) -> XCUIElement {
    app.sheets.buttons[label].firstMatch
  }

  /// A row that is heard as one line of several parts.
  func button(containing words: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch
  }

  /// The system's way back, the first button on the bar.
  var back: XCUIElement {
    app.navigationBars.buttons.element(boundBy: 0)
  }

  /// A chip or a tile that is on or off by itself.
  func toggle(_ label: String) -> XCUIElement {
    app.switches[label].firstMatch
  }

  /// Scrolls down until `element` can be pressed, and says whether it can.
  func reach(_ element: XCUIElement) -> Bool {
    for _ in 0 ..< 6 where !element.isHittable {
      app.swipeUp()
    }
    return element.isHittable
  }

  /// Scrolls up as far as it goes, for `checkScreen` on a page that scrolled
  /// itself. Where such a page rests, a bar can cut through a line, and the
  /// audit calls what is left of it text that the tree does not have. Not for a
  /// page that is pulled down to load again, or a sheet, which would close.
  func goToTheTop(of screen: ScreenID, file: StaticString = #filePath, line: UInt = #line) {
    do {
      let scroller = try XCTUnwrap(app.scroller(of: screen.rawValue), file: file, line: line)
      var last = try app.settled()
      for _ in 0 ..< 10 {
        scroller.drag(from: 0.2, to: 0.8)
        let now = try app.settled()
        if now == last {
          return
        }
        last = now
      }
      XCTFail("\(screen.rawValue) has no top", file: file, line: line)
    } catch {
      XCTFail("\(screen.rawValue): \(error)", file: file, line: line)
    }
  }

  /// Scrolls down until no bar is over a text, and answers where it then is.
  @discardableResult
  func scrollIntoTheOpen(_ label: String) -> CGRect? {
    let text = app.staticTexts[label].firstMatch
    for _ in 0 ..< 10 {
      if text.exists, let root = try? app.settled(), !OpenPart(of: root).hides(text.frame) {
        return text.frame
      }
      app.swipeUp(velocity: .slow)
    }
    return nil
  }

  func image(_ label: String) -> XCUIElement {
    app.images[label].firstMatch
  }

  /// The first photo of the library, in Apple's picker.
  var firstLibraryPhoto: XCUIElement {
    app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo'")).firstMatch
  }

  /// The Close of the sheet on top, once it can be pressed. XCTest finds the
  /// parts of a sheet that is not in view, so finding one says nothing. The
  /// screen under the sheet may have a Close too, which can't be pressed.
  func closeOfTheTopSheet(file: StaticString = #filePath, line: UInt = #line) -> XCUIElement? {
    var close: XCUIElement?
    let isOpen = becomesTrue {
      close = pressableClose
      return close != nil
    }
    XCTAssertTrue(isOpen, "no sheet is open with a Close that can be pressed", file: file, line: line)
    return close
  }

  func closeTopSheet(file: StaticString = #filePath, line: UInt = #line) {
    closeOfTheTopSheet(file: file, line: line)?.tapAtRest()
  }

  var pressableClose: XCUIElement? {
    app.buttons.matching(identifier: "Close").allElementsBoundByIndex.last { $0.isHittable }
  }

  /// Scrolls down slowly until the middle of `element`, or of the square photo
  /// at its top, is between the clock and Log a run. Pressing a thing that is
  /// not in view would make XCTest scroll it there.
  func bring(_ element: XCUIElement, byItsPhoto: Bool = false) -> Bool {
    let floor = button("Log a run").frame.minY
    func isInView() -> Bool {
      guard element.exists else { return false }
      let frame = element.frame
      let point = frame.minY + (byItsPhoto ? frame.width : frame.height) / 2
      return point > app.frame.minY + 80 && point < floor - 20
    }
    for _ in 0 ..< 20 where !isInView() {
      app.swipeUp(velocity: .slow)
    }
    return isInView()
  }

  /// Pulls the page down, as a runner does to see what the keyboard covers.
  func putTheKeyboardAway() -> Bool {
    let keyboard = app.keyboards.firstMatch
    let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
    let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.95))
    // The keyboard may still be on its way up.
    app.move("a pull down", from: try? app.settled(withKeyboard: true)) {
      start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.1)
    }
    return keyboard.waitForNonExistence(timeout: .change)
  }

  func tab(_ name: String) -> XCUIElement {
    app.tabBars.buttons[name].firstMatch
  }

  /// A button by the start of what it says, where the rest may change.
  func button(beginning words: String) -> XCUIElement {
    app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", words)).firstMatch
  }

  /// The Call's hour, whichever day it is for.
  var hourButton: XCUIElement {
    let words = NSPredicate(format: "label BEGINSWITH 'Today, ' OR label BEGINSWITH 'Tomorrow, '")
    return app.buttons.matching(words).firstMatch
  }

  /// The system's time picker, closed.
  var timePicker: XCUIElement {
    app.datePickers.firstMatch
  }

  /// Scrolls until the element can be pressed clear of the screen's edges.
  func bringToTheMiddle(_ element: XCUIElement) {
    let middle = app.frame.insetBy(dx: 0, dy: app.frame.height / 6)
    for _ in 0 ..< 12 where !element.exists || !middle.contains(element.frame) {
      let isBelow = !element.exists || element.frame.midY > app.frame.midY
      if isBelow {
        app.swipeUp(velocity: .slow)
      } else {
        app.swipeDown(velocity: .slow)
      }
    }
  }

  func field(_ label: String) -> XCUIElement {
    app.textFields[label].firstMatch
  }

  func secureField(_ label: String) -> XCUIElement {
    app.secureTextFields[label].firstMatch
  }

  /// iOS offers to save a password that signed someone in, over the page. It
  /// may not, so this waits for the offer and asks nothing of it. A tap on the
  /// offer as it arrives is lost, so it gets a look before each one. So is
  /// a tap made while it is still fading, so this waits for that too.
  @discardableResult
  func refuseTheOfferToSave() -> Bool {
    let decline = button("Not Now")
    guard decline.waitForExistence(timeout: .offer) else { return false }
    for _ in 0 ..< 5 where !decline.waitForNonExistence(timeout: .look) {
      decline.tap()
    }
    XCTAssertTrue(decline.waitForNonExistence(timeout: .change), "the offer to save, gone")
    return true
  }

  /// The same, where what is under the offer is the tabs.
  func declineToSaveThePassword() {
    if refuseTheOfferToSave() {
      XCTAssertTrue(
        tab("Feed").wait(for: \.isHittable, toEqual: true, timeout: .change), "the tabs, uncovered"
      )
    }
  }

  /// Fills in the app's own Log in, whose last Return sends it.
  func fillInLogIn() {
    field("Email").tapAtRest()
    field("Email").typeText("runner@example.com\n")
    XCTAssertTrue(takesKeyboard(secureField("Password")), "Return goes on to Password")
    secureField("Password").typeText("a long enough password\n")
  }

  /// Logs in on the website, in the browser sheet. The page draws its labels
  /// in capitals, and iOS names its fields as they are drawn.
  func logInOnTheWebsite(as account: SeedClient.Account) {
    let website = app.webViews
    let email = website.textFields.matching(named("Email")).firstMatch
    let password = website.secureTextFields.matching(named("Password")).firstMatch
    XCTAssertTrue(email.waitForExistence(timeout: .server), "the website's Log in")
    waitForThePageToAnswer(website)
    // The password goes first: the bar over the keyboard covers its field
    // once Email has the keyboard, and never reaches Email's.
    password.tapAtRest()
    password.typeText(account.password)
    email.tapAtRest()
    email.typeText("\(account.email)\n")
    refuseTheOfferToSave()
    XCTAssertTrue(password.waitForNonExistence(timeout: .server), "still on Log in")
  }

  /// The page is drawn before its code runs, and a form sent in between
  /// comes back empty. Show does nothing until then, so it is pressed until
  /// it answers, and then pressed back.
  private func waitForThePageToAnswer(_ website: XCUIElementQuery) {
    let show = website.buttons.matching(named("Show")).firstMatch
    let hide = website.buttons.matching(named("Hide")).firstMatch
    for _ in 0 ..< 15 where !hide.exists {
      show.tapAtRest()
      _ = hide.waitForExistence(timeout: .look)
    }
    XCTAssertTrue(hide.exists, "the website's Log in, answering")
    hide.tapAtRest()
    XCTAssertTrue(show.waitForExistence(timeout: .change), "the password, hidden again")
  }

  private func named(_ label: String) -> NSPredicate {
    NSPredicate(format: "label ==[c] %@", label)
  }

  /// Puts the browser sheet away, and waits for it to have gone: while it
  /// slides down it still covers part of the page. Its button's name is iOS's
  /// own, and has changed between versions. Over a screen with a Close of its
  /// own, `gone` is something else that goes only once the sheet has.
  func closeTheWebsite(until gone: XCUIElement? = nil) {
    let name = NSPredicate(format: "label IN {'Done', 'Close'}")
    // The screen under it may have a Close too, so the browser's own is looked
    // for first, and only one that can be pressed will do.
    let browser = app.descendants(matching: .any)
      .matching(NSPredicate(format: "identifier BEGINSWITH 'BrowserView'"))
    let choices = [browser.buttons.matching(name).firstMatch, app.buttons.matching(name).firstMatch]
    var found: XCUIElement?
    let isOpen = becomesTrue(within: .browser) {
      found = choices.first { $0.exists && $0.isHittable }
      return found != nil
    }
    guard isOpen, let close = found else {
      XCTFail("the website has no button that closes it")
      return
    }
    close.tapAtRest()
    XCTAssertTrue((gone ?? close).waitForNonExistence(timeout: .change), "the website, put away")
  }

  /// A control that is not a button to the tests, such as a switch or a thumb.
  func control(_ label: String) -> XCUIElement {
    app.descendants(matching: .any)[label].firstMatch
  }

  /// A closet piece, by what is said first: its name.
  func piece(_ name: String) -> XCUIElement {
    app.descendants(matching: .any)
      .matching(NSPredicate(format: "label BEGINSWITH %@", "\(name), ")).firstMatch
  }

  /// The name as the piece draws it.
  func nameOfPiece(_ name: String) -> XCUIElement {
    piece(name).staticTexts[name].firstMatch
  }

  /// The feed's posts that say `words` somewhere in them, in its own order. A
  /// post starts with its runner's name; a part of one that XCTest finds inside
  /// it, such as its verdict, does not.
  func posts(saying words: String) -> XCUIElementQuery {
    app.descendants(matching: .any).matching(
      NSPredicate(format: "label BEGINSWITH '@' AND label CONTAINS %@", words)
    )
  }
}

@MainActor
extension XCTestCase {
  /// Launches the app in a state its debug hooks play, with no server, goes to
  /// `screen` where it is a tab of its own, and waits for it. The look and the
  /// size are the run's, unless named. A test that opens a page of the website
  /// names one, or it would open the real one.
  func launchStubbed(
    _ scenario: String, on screen: String, _ theme: XCUIDevice.Appearance? = nil,
    size: String? = nil, website: String? = nil, arguments: [String] = []
  ) -> AppPage {
    let app = XCUIApplication()
    let theme = RunOptions.current.prepare(app, theme, size: size)
    app.launchArguments += arguments
    app.launchEnvironment["DIALED_STUB_SCENARIO"] = scenario
    app.launchEnvironment["API_BASE_URL"] = website
    let page = AppPage(app: app)
    if screen == "closet" {
      let closet = page.tab("Closet")
      launch(app, until: closet, "the Closet tab")
      closet.choose()
      expect(page.screen(screen), screen)
    } else {
      launch(app, until: page.screen(screen), screen)
    }
    XCTAssertTrue(page.isDrawn(in: theme), "\(screen) is not drawn \(theme == .dark ? "dark" : "light")")
    return page
  }

  /// `limit` is `.session` where the app is signing in or out.
  func expect(_ element: XCUIElement, _ what: String, within limit: TimeInterval = .change) {
    XCTAssertTrue(element.waitForExistence(timeout: limit), what)
  }
}

extension AppPage {
  /// Every text that says just this, in view or not.
  func texts(_ words: String) -> [XCUIElement] {
    app.staticTexts.matching(identifier: words).allElementsBoundByIndex
  }

  /// Whether typing goes to it, or does before long.
  func takesKeyboard(_ element: XCUIElement) -> Bool {
    becomesTrue { NSPredicate(format: "hasKeyboardFocus == true").evaluate(with: element) }
  }

  /// Scrolls the answers of Apple's own alert, which are in its lower half,
  /// until one can be pressed. At the largest text they do not all fit.
  func scrollTheAlert(to answer: String) {
    let start = app.alerts.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.8))
    for _ in 0 ..< 4 where !app.alerts.buttons[answer].firstMatch.isHittable {
      start.press(
        forDuration: 0.05, thenDragTo: start.withOffset(CGVector(dx: 0, dy: -200)),
        withVelocity: .slow, thenHoldForDuration: 0.1
      )
    }
  }
}
