public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// One piece in a grid: its photo, or the hatch with a word for what it is;
/// then its name, its record and the temperatures it works at. Two lines are
/// kept for the name and one for the temperatures, so a row of tiles lines up.
public struct PieceTile: View {
  private static let twoLines = "\n"

  private let name: String
  private let word: CopyKey?
  private let photo: PhotoItem?
  private let badge: PieceBadge?
  private let tags: [Forms]
  private let record: [Forms]
  private let range: Forms?

  public init(
    _ name: String, word: CopyKey?, photo: PhotoItem?, badge: PieceBadge? = nil,
    tags: [Forms], record: [Forms], range: Forms?
  ) {
    self.name = name
    self.word = word
    self.photo = photo
    self.badge = badge
    self.tags = tags
    self.record = record
    self.range = range
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      picture
        .overlay(alignment: .topLeading) { pills }
      VStack(alignment: .leading, spacing: Space.step1) {
        named
        MonoText(line(record), .extraSmall, in: .muted)
        ranged
      }
      .padding(Space.step3)
    }
    .background(.role(.panel))
    .clipShape(shape)
    .overlay { ControlEdge(shape: shape) }
    // The hatch's lines run on past what is clipped, and VoiceOver would count
    // them as part of the tile, over the one beside it.
    .contentShape(.accessibility, shape)
    // One stop, and its name comes first.
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(said)
  }

  private var shape: RoundedRectangle {
    RoundedRectangle(cornerRadius: Radius.card)
  }

  @ViewBuilder private var picture: some View {
    if let photo {
      PhotoSlot(photo, .square, flush: true)
    } else {
      NoPhoto(word: word)
    }
  }

  private var named: some View {
    ZStack(alignment: .topLeading) {
      Text(verbatim: Self.twoLines).hidden()
      Text(verbatim: name)
    }
    .lettered(TypeStep.body, .ink, .semibold)
    .multilineTextAlignment(.leading)
  }

  private var ranged: some View {
    ZStack(alignment: .leading) {
      Bracketed(Forms(" "), .extraSmall).hidden()
      if let range {
        Bracketed(range, .extraSmall, in: .muted)
      }
    }
  }

  private var pills: some View {
    VStack(alignment: .leading, spacing: Space.step1) {
      if let badge {
        MonoText(Forms(CopyKey.closet(badge.label).text), .extraSmall, in: .accentInk)
          .padding(.horizontal, Space.step2)
          .padding(.vertical, Space.step1)
          // `failure` is hi-viz, which has no other role in the contract.
          .background(.role(badge == .retire ? .action : .failure), in: .capsule)
      }
      ForEach(tags, id: \.shown) { tag in
        Bracketed(tag, .extraSmall, in: .muted)
          .padding(.horizontal, Space.step2)
          .padding(.vertical, Space.step1)
          .background(.role(.ground), in: .capsule)
      }
    }
    .padding(Space.step2)
  }

  private var said: String {
    let badge = badge.map { Forms(CopyKey.closet($0.label).text) }
    let rest = record + [range, badge].compactMap(\.self) + tags
    return ([name] + rest.map(\.said)).joined(separator: ", ")
  }

  private func line(_ parts: [Forms]) -> Forms {
    Forms(
      shown: parts.map(\.shown).joined(separator: " · "),
      said: parts.map(\.said).joined(separator: ", ")
    )
  }
}

/// The hatch that means there is no photo, with a word for what the piece is.
private struct NoPhoto: View {
  let word: CopyKey?

  var body: some View {
    Hatched()
      .aspectRatio(1, contentMode: .fit)
      .overlay {
        if let word {
          Text(verbatim: word.text.uppercased())
            .lettered(TypeStep.heading, .muted)
            .accessibilityLabel(word.text)
            .multilineTextAlignment(.center)
            .padding(Space.step2)
        }
      }
      .clipped()
  }
}

/// The shape of a tile that has not come yet.
public struct PieceTileSkeleton: View {
  public init() {}

  public var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Rectangle().fill(.role(.hairline)).aspectRatio(1, contentMode: .fit).breathes()
      VStack(alignment: .leading, spacing: Space.step1) {
        Skeleton(TypeStep.body)
        Skeleton(TypeStep.body, width: 72)
        Skeleton(TypeStep.monoXs, width: 96)
        Skeleton(TypeStep.monoXs, width: 56)
      }
      .padding(Space.step3)
    }
    .clipShape(shape)
    .overlay { ControlEdge(shape: shape) }
    .accessibilityHidden(true)
  }

  private var shape: RoundedRectangle {
    RoundedRectangle(cornerRadius: Radius.card)
  }
}

/// Tiles in two columns, or in one once text is at an accessibility size.
public struct TileGrid<Content: View>: View {
  @Environment(\.dynamicTypeSize) private var size
  private let content: Content

  public init(@ViewBuilder content: () -> Content) {
    self.content = content()
  }

  public var body: some View {
    LazyVGrid(columns: columns, spacing: Space.step3) { content }
  }

  private var columns: [GridItem] {
    let column = GridItem(.flexible(), spacing: Space.step3, alignment: .top)
    return Array(repeating: column, count: size.isAccessibilitySize ? 1 : 2)
  }
}

/// A tile that opens its piece.
public struct PieceTileButton: View {
  private let tile: PieceTile
  private let menu: [WebAction]
  private let action: () -> Void

  /// `menu` is what a press and hold offers: the actions of its own page.
  public init(_ tile: PieceTile, menu: [WebAction], action: @escaping () -> Void) {
    self.tile = tile
    self.menu = menu
    self.action = action
  }

  public var body: some View {
    Button(action: action) { tile }
      .buttonStyle(.plain)
      .contextMenu {
        ForEach(menu, id: \.words.text) { item in
          Button(role: item.isDestructive ? .destructive : nil, action: item.action) {
            // The system draws this menu, so the arrow is the system's.
            Label { Text(verbatim: item.words.text) } icon: { Image(systemName: "arrow.up.right") }
          }
          .accessibilityLabel(item.words.openingTheWeb)
        }
      }
  }
}
