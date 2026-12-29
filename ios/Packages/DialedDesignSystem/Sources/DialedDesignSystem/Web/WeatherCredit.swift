public import SwiftUI
import DialedDesignCore
import DialedDomain

/// The weather's credit, which opens its provider's website. It is underlined
/// and has no arrow, and VoiceOver still says it opens the web (iOS-1 item 10e).
public struct WeatherCredit: View {
  public enum Form: CaseIterable, Sendable {
    /// Under a block of its own.
    case sentence
    /// Under a list.
    case small
    /// The provider's name, at the end of a line of conditions.
    case label
  }

  /// The licence's own address.
  private static let provider = URL(string: "https://www.visualcrossing.com/")

  @Environment(\.website) private var website
  @State private var isOpen = false
  private let form: Form
  private let isRepeat: Bool

  /// `isRepeat` is for a credit the screen has said already, such as on the
  /// second card of a list: it is drawn, and VoiceOver skips it.
  public init(_ form: Form = .sentence, isRepeat: Bool = false) {
    self.form = form
    self.isRepeat = isRepeat
  }

  public var body: some View {
    Button { isOpen = true } label: {
      words
        .multilineTextAlignment(.leading)
        .frame(minHeight: Height.target)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(CopyKey.weather(.credit).openingTheWeb)
    .accessibilityHidden(isRepeat)
    .sheet(isPresented: $isOpen) {
      if let provider = Self.provider, let website {
        BrowserPage(address: provider, door: website.door)
      }
    }
  }

  private var words: some View {
    Text(verbatim: form.step.drawn(CopyKey.weather(form == .label ? .creditLabel : .credit).text))
      .underline()
      .lettered(form.step, .muted)
  }
}

private extension WeatherCredit.Form {
  var step: TypeStep {
    switch self {
    case .sentence: TypeStep.micro
    case .small: TypeStep.small
    case .label: TypeStep.monoXs
    }
  }
}
