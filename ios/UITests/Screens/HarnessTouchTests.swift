import XCTest

/// When a touch is made again, over lines the simulator wrote on CI: a tap it
/// lost on 2026-12-29, a swipe it lost on 2026-12-30, and a healthy touch. Each
/// is cut to the words that are read. Only one test launches the app.
@MainActor
final class HarnessTouchTests: XCTestCase {
  private static let come = "digitizer attached (sender 1094260000001) transport:Recap"
  private static let again = "*** unknown digitizer id:0x1094260000001 transport:Recap -- initializing now"
  private static let refused =
    "didn't see a previous touch down or range-in event for pathIndex:2; skipping event"
  private static let gone = "digitizer detached (sender 1094260000001) builtIn:1"

  private static let healthy = [come, "*** already have a main display digitizer", gone]
  private static let lostTap = [come, again] + Array(repeating: refused, count: 7) + [gone, gone]
  private static let lostSwipe = [come, again] + Array(repeating: refused, count: 70) + [gone, gone]

  private let file = FileManager.default.temporaryDirectory.appending(path: "touches-\(UUID()).ndjson")
  private let ofTheRun = TouchRecord.current

  override func setUp() async throws {
    try "Filtering the log data using \"process\"\n".write(to: file, atomically: true, encoding: .utf8)
    TouchRecord.current = TouchRecord(file: file)
  }

  override func tearDown() async throws {
    TouchRecord.current = ofTheRun
    try FileManager.default.removeItem(at: file)
  }

  func testALostTapIsMadeOnceMore() {
    XCTAssertEqual(touches(writing: [Self.lostTap, Self.healthy]), 2)
  }

  func testALostSwipeIsMadeOnceMoreFromTheSamePage() {
    XCTAssertEqual(touches(writing: [Self.lostSwipe, Self.healthy], isAsBefore: true), 2)
  }

  func testAHealthyTouchIsMadeOnce() {
    XCTAssertEqual(touches(writing: [Self.healthy]), 1)
  }

  func testALossBeforeItIsNotItsOwn() {
    write(Self.lostTap)
    XCTAssertEqual(touches(writing: [Self.healthy]), 1)
  }

  func testALossBeforeItThatIsWrittenLateIsNotItsOwn() {
    let began = Date.now
    let late = lines(Self.lostTap, at: began - 1)
    XCTAssertEqual(TouchRecord.fate(in: late, since: began), .unread)
    XCTAssertEqual(TouchRecord.fate(in: late + lines(Self.healthy), since: began), .arrived)
    XCTAssertEqual(TouchRecord.fate(in: late + lines(Self.healthy, at: began), since: began), .arrived)
    XCTAssertEqual(TouchRecord.fate(in: late + lines(Self.lostSwipe), since: began), .lost(refused: 70))
  }

  func testOneLostTwiceFailsAndNamesBoth() {
    XCTAssertEqual(
      touches(
        writing: [Self.lostTap, Self.lostSwipe],
        failing: "the simulator lost this touch twice ([7, 70] events refused): a press"
      ), 2
    )
  }

  func testALostSwipeThatChangedThePageFails() {
    XCTAssertEqual(
      touches(
        writing: [Self.lostSwipe], isAsBefore: false,
        failing: "the simulator lost this touch, and the page changed, so it is not repeated: a press"
      ), 1
    )
  }

  func testALostDragWithTheKeyboardUpIsMadeOnceMore() throws {
    let ours = TouchRecord.current
    // The presses that open the keyboard are real ones, and not in our record.
    TouchRecord.current = ofTheRun
    let page = launchSpecimen("form", .light)
    page.field("Email").tapAtRest()
    XCTAssertTrue(page.takesKeyboard(page.field("Email")))
    TouchRecord.current = ours
    var made = 0
    try page.app.move("a pull down", from: page.app.settled(withKeyboard: true)) {
      made += 1
      write(made == 1 ? Self.lostSwipe : Self.healthy)
    }
    XCTAssertEqual(made, 2)
  }

  func testWithoutTheRecordNothingIsMadeAgain() throws {
    try FileManager.default.removeItem(at: file)
    defer { try? "".write(to: file, atomically: true, encoding: .utf8) }
    XCTAssertEqual(touches(writing: []), 1)
    XCTAssertNil(TouchRecord.current, "no other touch waits for it")
    XCTAssertEqual(touches(writing: []), 1)
  }

  func testHalfOfTheEvidenceIsNotALoss() {
    XCTAssertEqual(TouchRecord.fate(in: lines([Self.come, Self.again, Self.gone]), since: .now), .arrived)
    XCTAssertEqual(TouchRecord.fate(in: lines([Self.come, Self.refused, Self.gone]), since: .now), .arrived)
    XCTAssertEqual(
      TouchRecord.fate(in: lines([Self.come, Self.again, Self.refused]), since: .now), .unread, "not all there yet"
    )
  }

  func testTheOtherWordsForItAreALossToo() {
    let other = "digitizer event for display <main> from unsupported service"
    XCTAssertEqual(
      TouchRecord.fate(in: lines([Self.come, other, Self.refused, Self.gone]), since: .now), .lost(refused: 1)
    )
  }

  /// Makes a touch, writing the next of `records` each time it is made, and
  /// answers how often it was. It fails with these words, or not at all.
  private func touches(
    writing records: [[String]], isAsBefore: Bool = true, failing words: String? = nil, line: UInt = #line
  ) -> Int {
    var made = 0
    let make: () -> Void = {
      defer { made += 1 }
      guard made < records.count else { return }
      self.write(records[made])
    }
    XCTAssertEqual(failureOfTouch("a press", isAsBefore: { isAsBefore }, make), words, line: line)
    return made
  }

  /// As the simulator writes them, of a touch that has just begun.
  private func lines(_ messages: [String], at time: Date = .now + 1) -> String {
    let time = TouchRecord.clock.string(from: time)
    return messages.map { "{\"timestamp\":\"\(time)\",\"eventMessage\":\"\($0)\"}\n" }.joined()
  }

  private func write(_ messages: [String]) {
    do {
      let handle = try FileHandle(forWritingTo: file)
      defer { try? handle.close() }
      try handle.seekToEnd()
      try handle.write(contentsOf: Data(lines(messages).utf8))
    } catch {
      XCTFail("the record, not written: \(error)")
    }
  }
}
