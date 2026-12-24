public import DialedDesignCore
public import SwiftUI
import DialedDomain

/// A yes or no that goes with its form. A setting that saves as it changes is
/// a `BrandToggle`.
public struct CheckField<Field: FormFieldName>: View {
  private let field: Field
  private let scope: FormScope<Field>
  private let notes: FieldNotes
  @Binding private var isOn: Bool

  public init(
    _ field: Field, in scope: FormScope<Field>, isOn: Binding<Bool>,
    notes: FieldNotes = FieldNotes()
  ) {
    self.field = field
    self.scope = scope
    self.notes = notes
    _isOn = isOn
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step1) {
      Toggle(isOn: scope.editing(field, $isOn)) {
        HStack(spacing: Space.step3) {
          Text(verbatim: field.label)
            .lettered(TypeStep.body, .ink)
            .frame(maxWidth: .infinity, alignment: .leading)
          if let source = notes.source {
            MonoText(Forms(source.text), .extraSmall, in: .dialedText)
          }
        }
      }
      .toggleStyle(CheckBox())
      .accessibilityLabel(field.label)
      .accessibilityHint(scope.form.messages[field] ?? notes.source?.text ?? "")
      .accessibilityFocused(scope.reading, equals: .field(field))
      FieldFooter(message: scope.form.messages[field], hint: nil)
    }
  }
}

private struct CheckBox: ToggleStyle {
  /// The contract's check box: a 20 point square with a 2 point edge.
  @ScaledMetric(relativeTo: .body) private var side = 20.0

  func makeBody(configuration: Configuration) -> some View {
    Button { configuration.isOn.toggle() } label: {
      HStack(spacing: Space.step3) {
        Rectangle()
          .fill(.role(.ink))
          .opacity(configuration.isOn ? 1 : 0)
          .overlay { Rectangle().strokeBorder(.role(.ink), lineWidth: 2) }
          .overlay {
            Icon(.check, size: 14)
              .foregroundStyle(.role(.ground))
              .opacity(configuration.isOn ? 1 : 0)
          }
          .frame(width: side, height: side)
          .flips(with: configuration.isOn)
        configuration.label
      }
      .frame(minHeight: Height.target)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
  }
}
