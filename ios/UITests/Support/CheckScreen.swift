import DialedDomain
import XCTest

/// The checks of docs/ios/workplan/05-testing.md, section 5, over the screen
/// as it is now. Page objects are in `Support/Screens/`.
@MainActor
extension XCTestCase {
  /// Checks a screen in one state, and records that it was visited. Call it
  /// on arrival, and after each action that changes what is shown. `state`
  /// names the state's transcript. `page` is what a sheet that opens at half
  /// height is over, from `pageBehind`. `larger` is what `textAtALargeSize`
  /// measured of a text that moves when the text size changes.
  func checkScreen(
    _ app: XCUIApplication, _ screen: ScreenID, state: String, over page: PageBehind? = nil,
    larger: [LargerText] = [],
    file: StaticString = #filePath, line: UInt = #line
  ) {
    let name = screen.rawValue
    do {
      let files = CheckFiles()
      let found = try findings(app, screen: name, state: state, over: page, larger: larger, files: files)
      try files.write([Finding(kind: .visit, screen: name, state: state)] + found, test: fileName)
      if !found.isEmpty {
        let kinds = Set(found.map(\.kind.rawValue)).sorted().joined(separator: ", ")
        XCTFail("\(name)/\(state): \(found.count) failed checks (\(kinds))", file: file, line: line)
      }
    } catch {
      XCTFail("\(name)/\(state): \(error)", file: file, line: line)
    }
  }

  /// Reads a page before a sheet that opens at half height goes over it, with
  /// the same choices made.
  func pageBehind(
    _ app: XCUIApplication, _ screen: ScreenID, file: StaticString = #filePath, line: UInt = #line
  ) -> PageBehind {
    var count = 0
    do {
      try app.eachViewport(of: screen.rawValue) { view in
        XCTAssertNotEqual(view.top.id, "sheet", "a sheet is over the page", file: file, line: line)
        try app.audit(for: .elementDetection) { _ in
          count += 1
          return true
        }
      }
    } catch {
      XCTFail("the page behind: \(error)", file: file, line: line)
      count += 1
    }
    XCTAssertEqual(count, 0, "text out of reach on the page behind", file: file, line: line)
    return PageBehind(isClean: count == 0)
  }

  /// What is wrong with the screen. `checkScreen` is this and a record of it;
  /// the harness's own tests read it without failing.
  func findings(
    _ app: XCUIApplication, screen: String, state: String, over page: PageBehind? = nil,
    larger: [LargerText] = [], files: CheckFiles
  ) throws -> [Finding] {
    let isLargest = RunOptions.current.isLargest
    try RunOptions.current.waitForAppearance(of: app)
    let reading = try ScreenReading.of(app, screen: screen, isLargest: isLargest, over: page, larger: larger)
    let shot = files.folder.deletingLastPathComponent()
      .appending(path: "shots/\(fileName)/\(state).png")
    var found: [Finding] = []

    let baseline = try AuditBaseline.read(uiTests.appending(path: "a11y-audit-baseline.json"))
    printCleared(in: reading, "\(screen)/\(state)", isLargest: isLargest)
    if reading.whole.unseen > 0 {
      print("NEVER SEEN \(screen)/\(state): \(reading.whole.unseen) parts, as when it is read from further down")
    }
    for part in reading.whole.never {
      // No failure: it was read, in pieces.
      print("""
      NEVER WHOLE \(screen)/\(state) \(part.element.typeName) "\(part.element.label)": \
      \(Int(part.seen)) of \(Int(part.element.frame.height)) points at most
      """)
    }
    let issues = reading.issues.filter { !$0.isTheWordmarksName }
    found += (isLargest ? [] : baseline.unmatched(issues, screen: screen, state: state)).map { issue in
      Finding(
        kind: .audit, screen: screen, state: state, type: issue.type, description: issue.description,
        detail: issue.detail, id: issue.id, label: issue.label, shot: shot.path,
        places: reading.places(of: issue)
      )
    }
    found += reading.tooSmall.map { element in
      Finding(
        kind: .target, screen: screen, state: state, type: element.typeName, id: element.id,
        label: element.label, width: element.frame.width.rounded(), height: element.frame.height.rounded()
      )
    }
    if isLargest {
      found += reading.pastTheEdge.map { element, window in
        Finding(
          kind: .ax5, screen: screen, state: state, id: element.id.isEmpty ? element.label : element.id,
          width: window.width.rounded(), maxX: element.frame.maxX.rounded()
        )
      }
      if !reading.neverReached.isEmpty {
        XCTFail("\(screen)/\(state): scrolling never reaches \(reading.neverReached.joined(separator: "; "))")
      }
    }
    if let diff = try compared(reading.transcript, state: state, files: files) {
      found.append(Finding(kind: .transcript, screen: screen, state: state, diff: diff))
    }
    if isLargest || !found.isEmpty {
      try FileManager.default.createDirectory(at: shot.deletingLastPathComponent(), withIntermediateDirectories: true)
      try app.screenshot().pngRepresentation.write(to: shot)
    }
    return found
  }

  /// What a rule took off the list, and why.
  private func printCleared(in reading: ScreenReading, _ place: String, isLargest: Bool) {
    for issue in reading.cleared {
      print("CLEARED \(place) contrast \"\(issue.label ?? "")\": hidden in part, passed in full view")
    }
    for issue in reading.clearedBehind {
      print("CLEARED \(place) \(issue.type) \"\(issue.label ?? "no element")\": the page under the sheet")
    }
    for each in reading.measured {
      print("CLEARED \(place) \(each.issue.type) \"\(each.issue.label ?? "")\": \(each.why)")
    }
    for element in isLargest ? reading.clearedSideways : [] {
      print("CLEARED \(place) ax5 \"\(element.label)\": seen whole once its row was scrolled")
    }
  }

  /// The path of what differs from the transcript in the repo, or nil. A run
  /// with `--record` writes the transcript instead.
  private func compared(_ transcript: Transcript, state: String, files: CheckFiles) throws -> String? {
    let recorded = uiTests.appending(path: "Transcripts/\(suiteAndTest.joined(separator: "/"))/\(state).txt")
    if RunOptions.current.isRecording {
      try files.write(transcript.text, to: recorded)
      return nil
    }
    let file = FileManager.default.fileExists(atPath: recorded.path)
      ? try String(contentsOf: recorded, encoding: .utf8) : ""
    let before = RunOptions.current.isLargest ? Transcript.atTheLargestText(file) : file
    guard before != transcript.text else { return nil }
    let diff = files.folder.deletingLastPathComponent()
      .appending(path: "transcripts/\(fileName)/\(state).diff")
    try files.write(transcript.difference(from: before), to: diff)
    return diff.path
  }

  /// `ios/UITests` on the Mac, whose disk the simulator shares.
  private var uiTests: URL {
    URL(filePath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  }

  /// `FeedScreenTests` and `testEmpty`, from `-[DialedUITests.FeedScreenTests testEmpty]`.
  private var suiteAndTest: [String] {
    name.trimmingCharacters(in: CharacterSet(charactersIn: "-[]"))
      .split(separator: " ")
      .map { $0.split(separator: ".").last.map(String.init) ?? String($0) }
  }

  private var fileName: String {
    suiteAndTest.joined(separator: "-")
  }
}
