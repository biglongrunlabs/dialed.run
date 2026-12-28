public import DialedDesignCore
public import DialedDomain
public import SwiftUI

/// The only way to draw a heading, so that each is one to VoiceOver too.
public struct Heading: View {
  public enum Level: CaseIterable, Sendable {
    /// The screen's own title, one to a screen.
    case screen
    case section
    /// What a page has to say in place of its content, in capitals: "Nobody yet".
    case state
    /// The small line over a list, in muted mono.
    case kicker
  }

  private let words: Forms
  private let level: Level
  private let role: Role

  public init(_ key: CopyKey, _ level: Level = .section) {
    self.init(Forms(key.text), level)
  }

  /// A heading that is not fixed copy, such as a garment's name.
  /// `role` is for one that is not on the page's own ground.
  public init(_ words: Forms, _ level: Level = .section, in role: Role? = nil) {
    self.words = words
    self.level = level
    self.role = role ?? level.role
  }

  public var body: some View {
    Text(verbatim: words.shown)
      .lettered(level.type, role)
      .textCase(level.isUppercase ? .uppercase : nil)
      .accessibilityLabel(words.said)
      .accessibilityAddTraits(.isHeader)
      .accessibilityHeading(level.rank)
  }
}

private extension Heading.Level {
  var type: TypeStep {
    switch self {
    case .screen: TypeStep.title
    case .section: TypeStep.heading
    case .state: TypeStep.title
    case .kicker: TypeStep.monoXs
    }
  }

  var role: Role {
    self == .kicker ? .muted : .ink
  }

  /// The step sets its own case, which only a state's changes.
  var isUppercase: Bool {
    self == .state || type.isUppercase
  }

  var rank: AccessibilityHeadingLevel {
    self == .screen ? .h1 : .h2
  }
}
