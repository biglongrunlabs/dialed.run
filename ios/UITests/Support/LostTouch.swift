import Foundation
import XCTest

/// What iOS's simulator writes of its own touches while the tests run. It can
/// lose one: XCTest reports it done, and the app gets a finger that lands and is
/// cancelled (design 522). `ios/scripts/touch-log keep` puts its lines in a
/// file, and the simulator shares the Mac's disk, so a test can read them.
@MainActor
struct TouchRecord {
  enum Fate: Equatable {
    case arrived
    /// Its touchscreen was set up twice, and this many of its events refused.
    case lost(refused: Int)
    /// The record does not have all of it, so nothing can be said.
    case unread
  }

  /// The run's own, or nil without one (a run from Xcode).
  static var current = ProcessInfo.processInfo.environment["DIALED_TOUCH_LOG"]
    .map { TouchRecord(file: URL(filePath: $0)) }

  let file: URL

  /// What became of the touch made after `began`, when the file was `start`
  /// bytes long.
  func fate(since start: UInt64, _ began: Date) -> Fate {
    var fate = Fate.unread
    _ = becomesTrue(within: .look) {
      fate = Self.fate(in: text(from: start), since: began)
      return fate != .unread
    }
    return fate
  }

  var length: UInt64 {
    let handle = try? FileHandle(forReadingFrom: file)
    defer { try? handle?.close() }
    return (try? handle?.seekToEnd()) ?? 0
  }

  private func text(from start: UInt64) -> String {
    guard let handle = try? FileHandle(forReadingFrom: file) else { return "" }
    defer { try? handle.close() }
    guard (try? handle.seek(toOffset: start)) != nil, let data = try? handle.readToEnd() else { return "" }
    return String(bytes: data, encoding: .utf8) ?? ""
  }

  /// Each touch has a touchscreen of its own, which comes and goes with it. Its
  /// lines are all there once it has gone. Being set up twice and having events
  /// refused prove a loss only together. A line can reach the file late, so one
  /// from before `began` is of an earlier touch. The clock reads a line's time
  /// down to its thousandth, so one of the same thousandth is this touch's.
  static func fate(in text: String, since began: Date) -> Fate {
    let messages = text.split(separator: "\n")
      .compactMap { try? JSONDecoder().decode(Line.self, from: Data($0.utf8)) }
      .filter { line in clock.date(from: line.timestamp).map { $0 >= began - 0.001 } ?? false }
      .map(\.eventMessage)
    let come = messages.compactMap { $0.firstMatch(of: /^digitizer attached \(sender (\w+)\)/)?.1 }
    let gone = messages.compactMap { $0.firstMatch(of: /^digitizer detached \(sender (\w+)\)/)?.1 }
    guard !come.isEmpty, come.allSatisfy(gone.contains) else { return .unread }
    let isTwice = messages.contains { $0.contains("unknown digitizer") || $0.contains("from unsupported service") }
    let refused = messages.count { $0.hasSuffix("skipping event") }
    return isTwice && refused > 0 ? .lost(refused: refused) : .arrived
  }

  /// How the simulator's log writes a time.
  static let clock = {
    let clock = DateFormatter()
    clock.locale = Locale(identifier: "en_US_POSIX")
    clock.dateFormat = "yyyy-MM-dd HH:mm:ss.SSSSSSZ"
    return clock
  }()

  private struct Line: Decodable {
    let timestamp: String
    let eventMessage: String
  }
}

/// Makes a touch, and makes it once more if the simulator's own record says it
/// lost this very one. Never for a long press: the finger did land, and stayed.
///
/// - Parameters:
///   - what: the touch, for the log and for the failure.
///   - isAsBefore: whether the page is where it was, for a touch that moves it.
@MainActor
func touch(
  _ what: @autoclosure () -> String, isAsBefore: () -> Bool = { true },
  file: StaticString = #filePath, line: UInt = #line, _ make: () -> Void
) {
  if let failure = failureOfTouch(what(), isAsBefore: isAsBefore, make) {
    XCTFail(failure, file: file, line: line)
  }
}

/// Makes the touch, once more if it was lost, and answers what to fail with.
@MainActor
func failureOfTouch(
  _ what: @autoclosure () -> String, isAsBefore: () -> Bool, _ make: () -> Void
) -> String? {
  guard let record = TouchRecord.current else {
    make()
    return nil
  }
  var lost: [Int] = []
  repeat {
    let start = record.length
    let began = Date.now
    make()
    switch record.fate(since: start, began) {
    case .arrived:
      return nil
    case .unread:
      // Said once. Without a record no touch is repeated, and none waits for it.
      TouchRecord.current = nil
      warn("the record of the simulator's touches can't be read, so a lost one is not repeated")
      return nil
    case let .lost(refused):
      lost.append(refused)
      warn("the simulator lost a touch, \(what()): \(refused) events refused")
    }
    guard lost.count < 2 else { break }
    guard isAsBefore() else {
      return "the simulator lost this touch, and the page changed, so it is not repeated: \(what())"
    }
  } while true
  return "the simulator lost this touch twice (\(lost) events refused): \(what())"
}

@MainActor
extension XCUIApplication {
  /// Makes a swipe or a drag, and once more if the simulator lost it and the
  /// page is still as it was. The finger did land, and stayed for as long as the
  /// swipe took, so it may have opened something. A scroll that is tried again
  /// until something is in view needs none of this.
  func move(
    _ what: @autoclosure () -> String, from view: ScreenElement? = nil,
    file: StaticString = #filePath, line: UInt = #line, _ make: () -> Void
  ) {
    guard TouchRecord.current != nil else { return make() }
    let before = view ?? (try? ScreenElement(snapshot()))
    let isTyping = before?.hasKeyboard ?? false
    touch(
      what(), isAsBefore: { before != nil && (try? settled(withKeyboard: isTyping)) == before },
      file: file, line: line, make
    )
  }
}

/// A line for the test's log. CI shows a warning on a pass too.
private func warn(_ words: String) {
  FileHandle.standardError.write(Data("warning: \(words)\n".utf8))
}
