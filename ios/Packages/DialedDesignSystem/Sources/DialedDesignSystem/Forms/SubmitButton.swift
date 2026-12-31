public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// The kind of surface a primary button sits on, or the secondary beside it.
public enum ButtonTone: CaseIterable, Sendable {
  /// The product's own flows: logging a run, adding a piece.
  case action
  /// Account, settings and confirm sheets.
  case ink
  /// The other choice. Never alone.
  case secondary
}

/// A verb at rest and while it works, such as Save and Saving.
public struct ButtonWords: Sendable {
  let resting: CopyKey
  let working: CopyKey

  public init(_ resting: CopyKey, working: CopyKey) {
    self.resting = resting
    self.working = working
  }
}

/// A button that sends something. While it works, brackets breathe round its
/// other verb. It keeps its width and is never disabled: its form drops a
/// second press.
public struct SubmitButton: View {
  private let words: ButtonWords
  private let tone: ButtonTone
  private let isSending: Bool
  private let action: () -> Void

  public init(
    _ words: ButtonWords, _ tone: ButtonTone = .action, isSending: Bool,
    action: @escaping () -> Void
  ) {
    self.words = words
    self.tone = tone
    self.isSending = isSending
    self.action = action
  }

  public var body: some View {
    Button(action: action) { WorkingLabel(words: words, isWorking: isSending, step: tone.step) }
      .buttonStyle(ToneStyle(tone: tone))
  }
}

/// Both labels in one place, so the longer sets the width. The one not in use
/// is measured and never drawn: at no opacity, Apple's audit still finds its
/// brackets now and then, and calls them text that cannot be read (#2547).
struct WorkingLabel: View {
  let words: ButtonWords
  let isWorking: Bool
  /// Which edge the shorter label keeps to.
  var alignment = Alignment.center
  /// The step it is drawn in, for its case.
  var step = TypeStep.body

  var body: some View {
    ZStack(alignment: alignment) {
      resting.hidden()
      working.hidden()
      if isWorking {
        working
      } else {
        resting
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(isWorking ? words.working.text : words.resting.text)
  }

  private var resting: Text {
    Text(verbatim: step.drawn(words.resting.text))
  }

  private var working: some View {
    HStack(spacing: Space.step1) {
      bracket("[")
      Text(verbatim: step.drawn(words.working.text))
      bracket("]")
    }
  }

  private func bracket(_ side: String) -> some View {
    Text(verbatim: side).breathes(isWorking)
  }
}

struct ToneStyle: ButtonStyle {
  let tone: ButtonTone

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .lettered(tone.step, tone.text, tone.weight)
      .multilineTextAlignment(.center)
      .padding(.horizontal, Space.step6)
      .padding(.vertical, Space.step2)
      .frame(maxWidth: .infinity, minHeight: Height.control)
      .background {
        shape.fill(.role(configuration.isPressed ? tone.pressed : tone.fill))
          .opacity(tone == .secondary ? 0 : 1)
      }
      .overlay {
        if tone == .secondary {
          ControlEdge(shape: shape)
        }
      }
      .contentShape(shape)
  }

  private var shape: RoundedRectangle {
    RoundedRectangle(cornerRadius: tone == .action ? Radius.card : Radius.pill)
  }
}

extension ButtonTone {
  var step: TypeStep {
    self == .action ? TypeStep.body.inDisplayCapitals : TypeStep.body
  }
}

private extension ButtonTone {
  var weight: FontWeight {
    switch self {
    case .action: .regular
    case .ink: .bold
    case .secondary: .semibold
    }
  }

  var text: Role {
    switch self {
    case .action: Role.accentInk
    case .ink: Role.ground
    case .secondary: Role.ink
    }
  }

  var fill: Role {
    self == .action ? Role.action : Role.ink
  }

  var pressed: Role {
    self == .action ? Role.actionHover : Role.inkHover
  }
}

/// The hairline round a control. In dark it is the stronger one, since the
/// other disappears against a panel.
struct ControlEdge<Outline: InsettableShape>: View {
  @Environment(\.colorScheme) private var scheme
  let shape: Outline

  var body: some View {
    shape.strokeBorder(.role(scheme == .dark ? Role.hairline2 : Role.hairline))
      .allowsHitTesting(false)
  }
}
