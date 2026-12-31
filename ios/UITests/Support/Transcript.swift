import XCTest

/// The lines of one state, read a viewport at a time.
struct Transcript: Equatable {
  private(set) var lines: [String] = []

  /// Adds a viewport's lines to those before it. What both have, such as a bar
  /// and the rows still on screen, is kept once.
  mutating func add(_ viewport: ScreenElement) {
    lines = Self.merged(lines, Self.lines(of: viewport))
  }

  /// One line an element. The app itself, scroll bars, a container that says
  /// nothing, and two parts iOS puts in by itself are left out.
  static func lines(of root: ScreenElement) -> [String] {
    root.all.dropFirst().filter { element in
      if element.type == .scrollBar || element.label.contains("scroll bar") {
        return false
      }
      if isApplesOwn(element) {
        return false
      }
      return ScreenElement.interactive[element.type] != nil
        || !(element.label + element.value + element.placeholder + element.id).isEmpty
    }
    .map(\.line)
  }

  /// The dimming behind a cover, and a toolbar nobody named. They move, or come
  /// and go, from run to run. One of ours has another name, and stays.
  private static func isApplesOwn(_ element: ScreenElement) -> Bool {
    switch element.type {
    case .image: element.id == "AdditionalDimmingOverlay" && element.label.isEmpty
    case .toolbar: element.id == "Toolbar" && element.label == "Toolbar"
    default: false
    }
  }

  /// The shortest list that holds both in their own order.
  static func merged(_ first: [String], _ second: [String]) -> [String] {
    let width = second.count + 1
    var common = Array(repeating: 0, count: (first.count + 1) * width)
    for row in first.indices.reversed() {
      for column in second.indices.reversed() {
        common[row * width + column] = first[row] == second[column]
          ? common[(row + 1) * width + column + 1] + 1
          : max(common[(row + 1) * width + column], common[row * width + column + 1])
      }
    }
    var result: [String] = []
    var row = 0
    var column = 0
    while row < first.count, column < second.count {
      if first[row] == second[column] {
        result.append(first[row])
        row += 1
        column += 1
      } else if common[(row + 1) * width + column] >= common[row * width + column + 1] {
        result.append(first[row])
        row += 1
      } else {
        result.append(second[column])
        column += 1
      }
    }
    return result + first[row...] + second[column...]
  }

  /// A recorded transcript as it reads at the largest text size. A field draws
  /// its own prompt there (design 521): an empty one says it as its value, and
  /// one that is filled in doesn't say it. A search field is Apple's, and keeps
  /// its prompt at every size.
  static func atTheLargestText(_ recorded: String) -> String {
    recorded.split(separator: "\n", omittingEmptySubsequences: false).map(String.init).map { line in
      guard !line.hasPrefix("search field") else { return line }
      return line.replacing(/(, value: .*?), placeholder: .*?(?=, id: |$)/) { $0.1 }
        .replacing(", placeholder: ", with: ", value: ")
    }
    .joined(separator: "\n")
  }

  /// What changed from the file, `-` for a line it had and `+` for a new one.
  func difference(from recorded: String) -> String {
    let before = recorded.split(separator: "\n").map(String.init)
    let changes = lines.difference(from: before)
    let removed = changes.removals.map { change in
      if case let .remove(offset, line, _) = change {
        "- \(offset + 1): \(line)"
      } else {
        ""
      }
    }
    let added = changes.insertions.map { change in
      if case let .insert(offset, line, _) = change {
        "+ \(offset + 1): \(line)"
      } else {
        ""
      }
    }
    return (removed + added).map { $0 + "\n" }.joined()
  }

  var text: String {
    lines.map { $0 + "\n" }.joined()
  }
}
