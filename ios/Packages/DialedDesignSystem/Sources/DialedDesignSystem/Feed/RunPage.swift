public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// A run itself: when it was, how far, how fast, its verdict and its weather.
/// What it does not have is left out.
public struct RunStrip<Credit: View>: View {
  private let when: Forms
  private let pace: Forms?
  private let verdict: Verdict?
  private let weather: PostStrip
  private let credit: Credit

  /// `pace` is nothing for a run with no distance.
  public init(
    _ when: Forms, _ strip: PostStrip, pace: Forms?, verdict: Verdict?,
    @ViewBuilder credit: () -> Credit
  ) {
    self.when = when
    weather = strip
    self.pace = pace
    self.verdict = verdict
    self.credit = credit()
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      MonoText(when, .extraSmall, in: .muted)
      WrappingRows(gap: Space.step3) {
        MonoText(weather.distance, .large)
        if let pace {
          MonoText(pace, in: .quiet)
        }
        if let verdict {
          VerdictChip(verdict)
        }
      }
      if let conditions = weather.conditions {
        MonoText(conditions, in: .dialedText)
      }
      if let indoor = weather.indoor {
        MonoText(Forms(indoor.text), in: .muted)
      }
      credit
    }
    .padding(.bottom, Space.step4)
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay(alignment: .bottom) { Rectangle().fill(.role(.hairline)).frame(height: 1) }
  }
}

/// Something about the page that its runner has to know, with nothing to press.
public struct NoticeBand: View {
  private let kicker: CopyKey
  private let message: CopyKey
  private let detail: CopyKey

  public init(_ kicker: CopyKey, _ message: CopyKey, detail: CopyKey) {
    self.kicker = kicker
    self.message = message
    self.detail = detail
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      MonoText(Forms(kicker.text), .extraSmall)
      Words(message)
      Words(detail, .small, in: .quiet)
    }
    .padding(Space.step4)
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay { Rectangle().strokeBorder(.role(.ink)).allowsHitTesting(false) }
    .accessibilityElement(children: .combine)
  }
}

/// Asks for the verdict a runner's own kit does not have yet.
public struct VerdictPrompt: View {
  private let question: CopyKey
  private let words: CopyKey
  private let action: () -> Void

  public init(_ question: CopyKey, _ words: CopyKey, action: @escaping () -> Void) {
    self.question = question
    self.words = words
    self.action = action
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step3) {
      Text(verbatim: question.text).lettered(TypeStep.body, .ink, .semibold)
        .multilineTextAlignment(.leading)
      WebButton(words, .ink, action: action)
    }
    .padding(Space.step4)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(.role(.dialedTint))
    .overlay { Rectangle().strokeBorder(.role(.teal)).allowsHitTesting(false) }
  }
}

/// A piece as it was worn: its name, what was said of it, and what it is. One
/// with a shop's page opens it, and says whose page it is.
public struct WornRow: View {
  @Environment(\.dynamicTypeSize) private var size
  private let name: String
  private let marks: [Forms]
  private let kind: String?
  private let shop: ShopSite?
  private let openShop: (ShopSite) -> Void

  public init(
    _ name: String, marks: [Forms], kind: String?, shop: ShopSite?,
    openShop: @escaping (ShopSite) -> Void
  ) {
    self.name = name
    self.marks = marks
    self.kind = kind
    self.shop = shop
    self.openShop = openShop
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step1) {
      piece.accessibilityElement(children: .combine)
      if let shop {
        Button { openShop(shop) } label: {
          HStack(spacing: Space.step1) {
            MonoText(Forms(shop.name), .extraSmall, in: .quiet, keepsCase: true)
            Icon(.openWeb, size: 14, beside: TypeStep.monoXs)
              .foregroundStyle(.role(.quiet))
          }
          .frame(minHeight: Height.target)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(
          Forms(joining: [name, shop.name, CopyKey.action(.opensTheWeb).text].map { Forms($0) }).said
        )
      }
    }
    .padding(.top, Space.step3)
    .padding(.bottom, shop == nil ? Space.step3 : 0)
  }

  private var piece: some View {
    layout {
      Text(verbatim: name)
        .lettered(TypeStep.body, .ink)
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
      ForEach(marks, id: \.shown) { Bracketed($0, .extraSmall) }
      if let kind {
        MonoText(Forms(kind), .extraSmall, in: .muted)
      }
    }
  }

  private var layout: AnyLayout {
    size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Space.step1))
      : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: Space.step2))
  }
}

/// Short words on a fill of their own, which read as said and not as something
/// to press.
public struct TagList: View {
  private let name: CopyKey
  private let tags: [String]

  public init(_ name: CopyKey, _ tags: [String]) {
    self.name = name
    self.tags = tags
  }

  public var body: some View {
    if !tags.isEmpty {
      WrappingRows(gap: Space.step2) {
        ForEach(tags, id: \.self) { tag in
          MonoText(Forms(tag), .extraSmall, in: .quiet)
            .padding(.horizontal, Space.step2)
            .padding(.vertical, Space.step1)
            .background(.role(.tint), in: .capsule)
        }
      }
      .accessibilityElement(children: .combine)
      .accessibilityLabel(Forms(joining: ([name.text] + tags).map { Forms($0) }).said)
    }
  }
}
