public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// The weather that was matched. Teal says that enough runners ran in it, and
/// nothing else: a match with too few sits on the page.
public struct MatchBlock: View {
  private let same: Forms
  private let headline: Forms?
  private let sentence: Forms
  private let isMatched: Bool

  /// `headline` is nothing on the one line over the feed.
  public init(_ same: Forms, headline: Forms?, sentence: Forms, isMatched: Bool) {
    self.same = same
    self.headline = headline
    self.sentence = sentence
    self.isMatched = isMatched
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      MonoText(same, .extraSmall, in: isMatched ? .accentInk : .muted)
      if let headline {
        Heading(headline, .state, in: isMatched ? .accentInk : .ink)
      }
      Text(verbatim: sentence.shown)
        .lettered(
          isMatched ? TypeStep.body : TypeStep.lead, isMatched ? .accentInk : .ink,
          headline == nil ? .semibold : .regular
        )
        .multilineTextAlignment(.leading)
        .accessibilityLabel(sentence.said)
    }
    .padding(isMatched ? Space.step5 : 0)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background {
      if isMatched {
        RoundedRectangle(cornerRadius: Radius.card).fill(.role(.teal))
      }
    }
  }
}

/// How many of the matched runners wore something of one group. The bar's
/// colour is never alone: its share is said in a word beside it.
public struct ShareBar: View {
  private static let track = CGSize(width: 96, height: 24)

  private let name: CopyKey
  private let share: WornGroup.Share
  private let count: Forms
  private let part: Double

  /// `part` is from 0 to 1.
  public init(_ name: CopyKey, _ share: WornGroup.Share, count: Forms, part: Double) {
    self.name = name
    self.share = share
    self.count = count
    self.part = part
  }

  public var body: some View {
    HStack(spacing: Space.step3) {
      ZStack(alignment: .leading) {
        bar(.tint, width: Self.track.width)
        bar(share == .some ? .hairline2 : .action, width: Self.track.width * part)
      }
      WrappingRows(gap: Space.step2) {
        Words(name)
        MonoText(Forms(share.words.text), .extraSmall, in: .muted)
        MonoText(count, in: .muted)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      Forms(joining: [Forms(name.text), Forms(share.words.text), count]).said
    )
  }

  private func bar(_ role: Role, width: Double) -> some View {
    RoundedRectangle(cornerRadius: Radius.tight).fill(.role(role))
      .frame(width: width, height: Self.track.height)
  }
}
