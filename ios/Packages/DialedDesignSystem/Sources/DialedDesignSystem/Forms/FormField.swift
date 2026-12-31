public import DialedDesignCore
public import DialedDomain
public import SwiftUI

/// What is said beside a field's label and in its empty box.
public struct FieldNotes: Sendable {
  let aside: CopyKey?
  let source: CopyKey?
  let prompt: CopyKey?

  /// `aside` follows the label, such as "optional". `source` is where the
  /// answer came from, when it is not from the runner. `prompt` fills an empty
  /// box.
  public init(aside: CopyKey? = nil, source: CopyKey? = nil, prompt: CopyKey? = nil) {
    self.aside = aside
    self.source = source
    self.prompt = prompt
  }
}

/// A line of text in a form: its label, its box, and its hint or its message.
public struct FormField<Field: FormFieldName>: View {
  @Environment(\.dynamicTypeSize) private var size
  private let scope: FormScope<Field>
  private let field: Field
  private let hint: String?
  private let notes: FieldNotes
  @Binding private var text: String

  public init(
    _ field: Field, in scope: FormScope<Field>, text: Binding<String>, hint: String? = nil,
    notes: FieldNotes = FieldNotes()
  ) {
    self.field = field
    self.scope = scope
    self.hint = hint
    self.notes = notes
    _text = text
  }

  public var body: some View {
    FieldFrame(field: field, scope: scope, hint: hint, notes: notes) {
      Drafted(field: field, scope: scope, text: $text) {
        TextField(text: $0, prompt: size.isAccessibilitySize ? nil : prompt) { EmptyView() }
      }
      .modifier(WrappedPrompt(words: size.isAccessibilitySize && text.isEmpty ? notes.prompt : nil))
      .modifier(Typed(field: field, scope: scope, hint: hint, notes: notes))
    }
  }

  private var prompt: Text? {
    notes.prompt.map { Text(verbatim: $0.text).foregroundStyle(.role(.muted)) }
  }
}

/// A field's prompt where the text is large. The system draws its own on one
/// line and shrinks it to fit, so here it is drawn behind the field, wrapped,
/// and the box is as tall as it. It is said as the empty field's value, which
/// is how the system says its own.
private struct WrappedPrompt: ViewModifier {
  @State private var height = 0.0
  let words: CopyKey?

  func body(content: Content) -> some View {
    content
      .accessibilityValue(words?.text ?? "", isEnabled: words != nil)
      // At the top, so the cursor stands on the first of the lines.
      .frame(minHeight: words == nil ? nil : height, alignment: .top)
      .background(alignment: .leading) {
        if let words {
          Text(verbatim: words.text)
            .lettered(TypeStep.field, .muted)
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .onGeometryChange(for: Double.self) { $0.size.height } action: { height = $0 }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
      }
  }
}

/// A password. Show sits in the box, and is named with the field it shows.
public struct SecureFormField<Field: FormFieldName>: View {
  @State private var isShown = false
  private let scope: FormScope<Field>
  private let field: Field
  private let hint: String?
  @Binding private var text: String

  public init(
    _ field: Field, in scope: FormScope<Field>, text: Binding<String>, hint: String? = nil
  ) {
    self.field = field
    self.scope = scope
    self.hint = hint
    _text = text
  }

  public var body: some View {
    FieldFrame(field: field, scope: scope, hint: hint) {
      Drafted(field: field, scope: scope, text: $text, input: input)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .modifier(Typed(field: field, scope: scope, hint: hint))
      Button { isShown.toggle() } label: {
        Text(verbatim: (isShown ? CopyKey.form(.hide) : .form(.show)).text)
          .lettered(TypeStep.small, .ink, .semibold)
          .frame(minWidth: Height.target, minHeight: Height.target)
          .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityHint(field.label)
    }
  }

  @ViewBuilder private func input(_ value: Binding<String>) -> some View {
    if isShown {
      TextField(text: value) { EmptyView() }
    } else {
      SecureField(text: value) { EmptyView() }
    }
  }
}

/// What the box shows. A field draws a letter before its form can refuse it,
/// and draws again only when its text changes, so the letter goes into a draft
/// that is then put back.
private struct Drafted<Field: FormFieldName, Input: View>: View {
  @State private var draft: String
  @Binding private var text: String
  private let field: Field
  private let scope: FormScope<Field>
  private let input: (Binding<String>) -> Input

  init(
    field: Field, scope: FormScope<Field>, text: Binding<String>,
    @ViewBuilder input: @escaping (Binding<String>) -> Input
  ) {
    self.field = field
    self.scope = scope
    self.input = input
    _text = text
    _draft = State(initialValue: text.wrappedValue)
  }

  var body: some View {
    let kept = scope.editing(field, $text)
    input(
      Binding {
        draft
      } set: { typed in
        draft = typed
        kept.wrappedValue = typed
      }
    )
    .onChange(of: draft) { draft = text }
    .onChange(of: text) { draft = text }
  }
}

/// What every typed field does: it is named by its label, says its message,
/// and Return goes on to the next field or sends the form.
private struct Typed<Field: FormFieldName>: ViewModifier {
  let field: Field
  let scope: FormScope<Field>
  let hint: String?
  var notes = FieldNotes()

  func body(content: Content) -> some View {
    content
      .lettered(TypeStep.field, .ink)
      .focused(scope.typing, equals: field)
      .submitLabel(field.next == nil ? .go : .next)
      .onSubmit {
        if let next = field.next {
          scope.typing.wrappedValue = next
        } else {
          scope.submit()
        }
      }
      .accessibilityLabel(notes.said(after: field.label))
      .accessibilityHint(scope.form.messages[field] ?? hint ?? "")
      .accessibilityFocused(scope.reading, equals: .field(field))
      // The field is as tall as its text; the box is what is aimed at.
      .frame(minHeight: Height.field)
      .modifier(CoversCaption(notes: notes, aim: .wherever))
  }
}

/// A field's label over its box, and its hint or its message under it.
struct FieldFrame<Field: FormFieldName, Input: View>: View {
  let field: Field
  let scope: FormScope<Field>
  let hint: String?
  var notes = FieldNotes()
  @ViewBuilder let input: Input
  @State private var captionHeight = 0.0

  var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      // Said by the input, which it names. A press on it goes to the input, down
      // to the box: for VoiceOver it is part of the input's place.
      FieldCaption(label: field.label, notes: notes)
        .onGeometryChange(for: Double.self) { $0.size.height } action: { captionHeight = $0 }
        .padding(.bottom, Space.step2)
        .contentShape(.rect)
        .onTapGesture { scope.typing.wrappedValue = field }
        .padding(.bottom, -Space.step2)
        .accessibilityHidden(true)
      HStack(spacing: Space.step3) { input }
        .environment(\.captionReach, captionHeight + Space.step2)
        .padding(.horizontal, Space.step4)
        .frame(maxWidth: .infinity, minHeight: Height.field)
        .background {
          box.fill(.role(.panel))
            .onTapGesture { scope.typing.wrappedValue = field }
            .accessibilityHidden(true)
        }
        .overlay { edge }
      FieldFooter(message: scope.form.messages[field], hint: hint)
    }
  }

  private var box: RoundedRectangle {
    RoundedRectangle(cornerRadius: Radius.field)
  }

  @ViewBuilder private var edge: some View {
    if scope.form.messages[field] != nil {
      // Weight is the mark. It is drawn inwards, so the box does not grow.
      box.strokeBorder(.role(.ink), lineWidth: 2).allowsHitTesting(false)
    } else if notes.source != nil {
      box.strokeBorder(.role(.dialedText)).allowsHitTesting(false)
    } else {
      ControlEdge(shape: box)
    }
  }
}

struct FieldCaption: View {
  @Environment(\.dynamicTypeSize) private var size
  let label: String
  var notes = FieldNotes()

  var body: some View {
    // At an accessibility size there is no room for both on one line.
    let layout = size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Space.step1))
      : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: Space.step2))
    layout {
      MonoText(words, .small, in: Role.label).frame(maxWidth: .infinity, alignment: .leading)
      if let source = notes.source {
        MonoText(Forms(source.text), .extraSmall, in: .dialedText)
      }
    }
  }

  private var words: Forms {
    Forms(joining: [Forms(label), notes.aside.map { Forms($0.text) }].compactMap(\.self))
  }
}

extension FieldNotes {
  /// All that the caption draws, as a group of chips says its own.
  func said(after label: String) -> String {
    [label, aside?.text, source?.text].compactMap(\.self).joined(separator: ", ")
  }

  /// Whether the caption draws more than the field's label.
  var addsToTheLabel: Bool {
    aside != nil || source != nil
  }
}

extension EnvironmentValues {
  /// How far above its box a field's caption starts.
  @Entry var captionReach = 0.0
}

/// Makes a field's place on the screen, for VoiceOver, its box and also the
/// caption over it where that says more than the label: a finger on "From link"
/// then finds the field that says it. A press still lands in the box.
struct CoversCaption: ViewModifier {
  /// A text field takes a press anywhere in its place, its caption too, and
  /// is given no point of its own: one stays where it was when the form is
  /// scrolled. A menu opens only from its box, and its point moves with it.
  enum Aim { case wherever, box }

  @Environment(\.captionReach) private var captionReach
  @State private var height = 0.0
  let notes: FieldNotes
  let aim: Aim

  func body(content: Content) -> some View {
    content
      .onGeometryChange(for: Double.self) { $0.size.height } action: { height = $0 }
      .contentShape(.accessibility, WithCaption(reach: reach))
      .accessibilityActivationPoint(middleOfTheBox, isEnabled: aim == .box)
  }

  private var reach: Double {
    notes.addsToTheLabel ? captionReach : 0
  }

  /// In the whole place, caption and all, whose own middle is on the caption
  /// where the text is large.
  private var middleOfTheBox: UnitPoint {
    guard height > 0 else { return .center }
    return UnitPoint(x: 0.5, y: (reach + height / 2) / (reach + height))
  }
}

/// A field's box, less its padding, stretched to its edges and up over the
/// caption. With no reach it is the field as it is.
private nonisolated struct WithCaption: Shape {
  let reach: Double

  func path(in rect: CGRect) -> Path {
    guard reach > 0 else { return Path(rect) }
    let box = rect.insetBy(dx: -Space.step4, dy: 0)
    return Path(CGRect(x: box.minX, y: box.minY - reach, width: box.width, height: box.height + reach))
  }
}

/// A field's message, or its hint where nothing is wrong.
struct FieldFooter: View {
  let message: String?
  let hint: String?

  var body: some View {
    if let message {
      FieldMessage(message)
    } else if let hint {
      // The input says it.
      Text(verbatim: hint).lettered(TypeStep.micro, .muted).accessibilityHidden(true)
    }
  }
}

/// The sentence under a field that needs a fix. It is marked by its band,
/// never by a colour in the words.
public struct FieldMessage: View {
  private let message: String

  public init(_ message: String) {
    self.message = message
  }

  public var body: some View {
    Text(verbatim: message)
      .lettered(TypeStep.small, Role.accentInk)
      .padding(.horizontal, Space.step3)
      .padding(.vertical, Space.step2)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(.role(Role.failure))
  }
}
