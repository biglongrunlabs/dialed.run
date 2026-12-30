public import DialedDesignCore
public import DialedDomain
public import SwiftUI

/// One answer of a longer list, from the system's own menu (iOS-2 item 4). The
/// box says what is picked. Where nothing is, it says the notes' prompt if
/// there is one, and otherwise the first choice, `none`.
public struct ChoiceMenu<Field: FormFieldName, Value: Hashable>: View {
  private let field: Field
  private let scope: FormScope<Field>
  private let choices: [Choice<Value>]
  private let none: CopyKey?
  private let notes: FieldNotes
  @Binding private var picked: Value?

  /// `none` is the choice that answers nothing. A field that always holds an
  /// answer has none.
  public init(
    _ field: Field, in scope: FormScope<Field>, _ choices: [Choice<Value>],
    picked: Binding<Value?>, none: CopyKey?, notes: FieldNotes = FieldNotes()
  ) {
    self.field = field
    self.scope = scope
    self.choices = choices
    self.none = none
    self.notes = notes
    _picked = picked
  }

  public var body: some View {
    FieldFrame(field: field, scope: scope, hint: nil, notes: notes) {
      Menu {
        Picker(field.label, selection: scope.editing(field, $picked)) {
          if let none {
            Text(verbatim: none.text).tag(Value?.none)
          }
          ForEach(choices) { choice in
            Text(verbatim: choice.words.shown).tag(Optional(choice.id))
          }
        }
        .pickerStyle(.inline)
        .labelsHidden()
      } label: {
        HStack(spacing: Space.step3) {
          Text(verbatim: words.shown)
            .lettered(TypeStep.field, isWaiting ? .muted : .ink)
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
          // The set has no arrow down.
          Icon(.forward, size: 16, beside: TypeStep.field)
            .rotationEffect(.degrees(90))
            .foregroundStyle(.role(.muted))
        }
        .frame(minHeight: Height.field)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityLabel(notes.said(after: field.label))
      .accessibilityValue(words.said)
      .accessibilityHint(scope.form.messages[field] ?? "")
      .accessibilityFocused(scope.reading, equals: .field(field))
      .modifier(CoversCaption(notes: notes, aim: .box))
    }
  }

  private var isWaiting: Bool {
    picked == nil && notes.prompt != nil
  }

  private var words: Forms {
    choices.first { $0.id == picked }?.words ?? Forms((notes.prompt ?? none)?.text ?? "")
  }
}
