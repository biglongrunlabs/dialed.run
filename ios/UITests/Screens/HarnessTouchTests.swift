import XCTest

/// When a touch is made again, over lines the simulator wrote on CI: a tap it
/// lost on 2026-12-29, a swipe it lost on 2026-12-30, and a healthy touch. Each
/// is cut to the words that are read. The app is not launched.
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

  func testALossBeforeItIsNotItsOwn() throws {
    try write(Self.lostTap)
    XCTAssertEqual(touches(writing: [Self.healthy]), 1)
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

  func testWithoutTheRecordNothingIsMadeAgain() throws {
    try FileManager.default.removeItem(at: file)
    defer { try? "".write(to: file, atomically: true, encoding: .utf8) }
    XCTAssertEqual(touches(writing: []), 1)
    XCTAssertNil(TouchRecord.current, "no other touch waits for it")
    XCTAssertEqual(touches(writing: []), 1)
  }

  func testHalfOfTheEvidenceIsNotALoss() {
    XCTAssertEqual(TouchRecord.fate(in: lines([Self.come, Self.again, Self.gone])), .arrived)
    XCTAssertEqual(TouchRecord.fate(in: lines([Self.come, Self.refused, Self.gone])), .arrived)
    XCTAssertEqual(TouchRecord.fate(in: lines([Self.come, Self.again, Self.refused])), .unread, "not all there yet")
  }

  func testTheOtherWordsForItAreALossToo() {
    let other = "digitizer event for display <main> from unsupported service"
    XCTAssertEqual(
      TouchRecord.fate(in: lines([Self.come, other, Self.refused, Self.gone])), .lost(refused: 1)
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
      do {
        try self.write(records[made])
      } catch {
        XCTFail("the record, not written: \(error)")
      }
    }
    XCTAssertEqual(failureOfTouch("a press", isAsBefore: { isAsBefore }, make), words, line: line)
    return made
  }

  private func lines(_ messages: [String]) -> String {
    messages.map { "{\"timestamp\":\"2026-12-30 05:16:50.979467+0000\",\"eventMessage\":\"\($0)\"}\n" }.joined()
  }

  private func write(_ messages: [String]) throws {
    let handle = try FileHandle(forWritingTo: file)
    defer { try? handle.close() }
    try handle.seekToEnd()
    try handle.write(contentsOf: Data(lines(messages).utf8))
  }
}
