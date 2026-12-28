public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// Who ran, when, and what they made of the kit.
public struct PostAuthor {
  let name: String
  let initial: String
  let posted: Forms
  let device: String?
  let tag: Forms?
  let verdict: Verdict?

  public init(
    _ name: String, initial: String, posted: Forms, device: String?, tag: Forms?,
    verdict: Verdict?
  ) {
    self.name = name
    self.initial = initial
    self.posted = posted
    self.device = device
    self.tag = tag
    self.verdict = verdict
  }
}

/// How far it was, and the weather, or a word in the weather's place.
public struct PostStrip {
  let distance: Forms
  let conditions: Forms?
  let indoor: CopyKey?

  public init(_ distance: Forms, conditions: Forms?, indoor: CopyKey?) {
    self.distance = distance
    self.conditions = conditions
    self.indoor = indoor
  }
}

/// What can be done with a post from its press-and-hold menu, on the website.
public struct PostAction {
  let name: CopyKey
  let run: () -> Void

  public init(_ name: CopyKey, run: @escaping () -> Void) {
    self.name = name
    self.run = run
  }
}

/// One shared run: whose and when, its first photo, then how far and in what
/// weather (iOS-2 item 8). What a run does not have is left out.
public struct PostCard<Credit: View>: View {
  @Environment(\.dynamicTypeSize) private var size
  private let author: PostAuthor
  private let photo: PhotoItem?
  private let place: PhotoPlace?
  private let strip: PostStrip
  private let said: String
  private let menu: [PostAction]
  private let open: () -> Void
  private let credit: Credit

  /// `said` is the whole card as one stop, which opens the run. `credit` is a
  /// stop of its own. `menu` repeats what the run's own page offers; with
  /// nothing in it, a press and hold does nothing (iOS-1 item 7g).
  public init(
    _ author: PostAuthor, photo: PhotoItem?, place: PhotoPlace?, strip: PostStrip, said: String,
    menu: [PostAction] = [], open: @escaping () -> Void, @ViewBuilder credit: () -> Credit
  ) {
    self.author = author
    self.photo = photo
    self.place = place
    self.strip = strip
    self.said = said
    self.menu = menu
    self.open = open
    self.credit = credit()
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step3) {
      Button(action: open) {
        VStack(alignment: .leading, spacing: Space.step3) {
          AuthorRow(author: author)
          if let photo {
            PhotoSlot(photo, .portrait, place: place)
          }
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(said)
      .accessibilityAddTraits(.isButton)
      .accessibilityAction(.default, open)
      .accessibilityActions { choices }
      measures
    }
    .padding(.vertical, Space.step4)
    // The menu lifts the post off the page, so it brings a margin and the
    // page's ground with it. In the feed neither is seen.
    .padding(.horizontal, Space.step3)
    .background(.role(.ground))
    .contextMenu { choices }
    .padding(.horizontal, -Space.step3)
  }

  private var choices: some View {
    ForEach(menu, id: \.name.text) { action in
      Button(action: action.run) {
        // iOS draws a menu itself, so the arrow is its own.
        Label(action.name.text, systemImage: "arrow.up.right")
      }
      .accessibilityLabel(action.name.openingTheWeb)
    }
  }

  private var measures: some View {
    row(spacing: Space.step3) {
      Group {
        MonoText(strip.distance)
        if let conditions = strip.conditions {
          MonoText(conditions, in: .dialedText)
        }
        if let indoor = strip.indoor {
          MonoText(Forms(indoor.text), in: .muted)
        }
      }
      .accessibilityHidden(true)
      .allowsHitTesting(false)
      credit.frame(maxWidth: .infinity, alignment: size.isAccessibilitySize ? .leading : .trailing)
    }
    .frame(maxWidth: .infinity, minHeight: Height.target, alignment: .leading)
    // The rest of the card opens the run too. The tap is behind the row: on the
    // row itself, it makes the credit's own target as wide as the row.
    .background {
      Color.clear.contentShape(.rect).onTapGesture(perform: open).accessibilityHidden(true)
    }
    .overlay(alignment: .top) { rule }
    .overlay(alignment: .bottom) { rule }
  }

  private var rule: some View {
    Rectangle().fill(.role(.hairline)).frame(height: 1)
  }

  /// One line, or one under another once text is at an accessibility size.
  private func row(spacing: Double, @ViewBuilder content: () -> some View) -> some View {
    let layout = size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Space.step1))
      : AnyLayout(HStackLayout(spacing: spacing))
    return layout(content)
  }
}

private struct AuthorRow: View {
  @Environment(\.dynamicTypeSize) private var size
  let author: PostAuthor

  var body: some View {
    layout {
      Monogram(author.initial)
      VStack(alignment: .leading, spacing: Space.step1) {
        Text(verbatim: author.name)
          .lettered(TypeStep.body, .ink, .semibold)
          .multilineTextAlignment(.leading)
        MonoText(author.posted, .extraSmall, in: .muted)
        if let device = author.device {
          Text(verbatim: device).lettered(TypeStep.small, .quiet)
        }
        if size.isAccessibilitySize {
          marks
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      if !size.isAccessibilitySize {
        marks
      }
    }
  }

  /// Beside the letter, the largest text has no room for "Yesterday" on a line.
  private var layout: AnyLayout {
    size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Space.step3))
      : AnyLayout(HStackLayout(alignment: .top, spacing: Space.step3))
  }

  private var marks: some View {
    VStack(alignment: size.isAccessibilitySize ? .leading : .trailing, spacing: Space.step1) {
      if let verdict = author.verdict {
        VerdictChip(verdict)
      }
      if let tag = author.tag {
        Bracketed(tag, .extraSmall)
      }
    }
  }
}

/// A runner's first letter, where a picture of them would be.
struct Monogram: View {
  @ScaledMetric(relativeTo: .body) private var side = Space.step8 + Space.step1
  private let letter: String

  init(_ letter: String) {
    self.letter = letter
  }

  var body: some View {
    Text(verbatim: letter)
      .lettered(TypeStep.body.inDisplayCapitals, .ink)
      .frame(width: side, height: side)
      .background(.role(.hairline), in: .circle)
      .accessibilityHidden(true)
  }
}

/// The shape of a post that has not come yet.
public struct PostSkeleton: View {
  public init() {}

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step3) {
      Skeleton(TypeStep.body, width: 120)
      Skeleton(TypeStep.monoXs, width: 72)
      Rectangle().fill(.role(.hairline)).aspectRatio(4 / 5, contentMode: .fit).breathes()
        .clipShape(.rect(cornerRadius: Radius.card))
      Skeleton(TypeStep.monoSm)
    }
    .padding(.vertical, Space.step4)
    .accessibilityHidden(true)
  }
}

/// The band between two posts, which is stronger than any rule inside one. It
/// runs to the edges of the screen, past the page's gutters.
public struct PostBand: View {
  public init() {}

  public var body: some View {
    Rectangle()
      .fill(.role(.tint))
      .frame(height: Space.step2)
      .padding(.horizontal, -Space.step5)
      .accessibilityHidden(true)
  }
}
