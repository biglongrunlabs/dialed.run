public import SwiftUI
import DialedDesignCore
import DialedDomain

/// The photos a form holds, as a row of thumbnails with the way to add one last
/// (R55·241, R56·249). A thumbnail opens the photo whole, which is where it is
/// taken off.
public struct PhotoRow: View {
  private struct Opened: Identifiable {
    let id: Int
  }

  @State private var opened: Opened?
  private let photos: [PhotoItem]
  private let sent: Int
  private let limit: Int
  private let sources: [MenuAction]
  private let isLocked: Bool
  private let message: String?
  private let remove: (String) -> Void

  /// `sent` counts those that went already. `sources` are the ways to a photo,
  /// offered until there are `limit` with those. While the row `isLocked`, the
  /// photos are there and do not open. `message` is what is wrong with them.
  public init(
    _ photos: [PhotoItem], sent: Int, limit: Int, sources: [MenuAction], isLocked: Bool,
    message: String?, remove: @escaping (String) -> Void
  ) {
    self.photos = photos
    self.sent = sent
    self.limit = limit
    self.sources = sources
    self.isLocked = isLocked
    self.message = message
    self.remove = remove
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      MonoText(title, .extraSmall, in: .label)
      WrappingRows(gap: Space.step2) {
        ForEach(Array(photos.enumerated()), id: \.element.id) { index, photo in
          Thumbnail(photo, PhotoPlace(index, of: photos.count)) { opened = Opened(id: index) }
            .disabled(isLocked)
            .hungFromTheTop()
        }
        if count < limit, !isLocked {
          AddTile(sources: sources, hint: message ?? hint.text).hungFromTheTop()
        }
      }
      Words(hint, .small, in: .quiet)
      if let message {
        FieldMessage(message)
      }
    }
    .fullScreenCover(item: $opened) { opened in
      PhotoViewer(photos, from: opened.id) { self.opened = nil } foot: { foot($0) }
        .holdsEnclosingDraft()
    }
    .onChange(of: isLocked) { opened = nil }
  }

  private func foot(_ id: String) -> some View {
    TextButton(.photo(.remove)) {
      // A second tap, while it closes, is not for the next photo.
      guard opened != nil else { return }
      opened = nil
      remove(id)
    }
    .frame(maxWidth: .infinity)
    .padding(.vertical, Space.step2)
  }

  private var count: Int {
    sent + photos.count
  }

  /// "Photos · 2 of 4".
  private var title: Forms {
    let countOf = CopyKey.photo(.countOf).text
      .replacing("{count}", with: "\(count)").replacing("{total}", with: "\(limit)")
    return Forms(joining: [Forms(CopyKey.photo(.all).text), Forms(countOf)])
  }

  private var hint: CopyKey {
    .photo(photos.isEmpty ? .hint : .pressHint)
  }
}

private enum Thumb {
  static let ratio = 4.0 / 5
  static let shape = RoundedRectangle(cornerRadius: Radius.field)
}

private extension View {
  /// The row lines its items up on their first words. A photo has none, and
  /// "Add photo" would hang lower than the photos beside it.
  func hungFromTheTop() -> some View {
    alignmentGuide(.firstTextBaseline) { $0[.top] }
  }
}

private struct Thumbnail: View {
  @ScaledMetric(relativeTo: .caption) private var width = 76.0
  private let photo: PhotoItem
  private let place: PhotoPlace
  private let open: () -> Void

  init(_ photo: PhotoItem, _ place: PhotoPlace, open: @escaping () -> Void) {
    self.photo = photo
    self.place = place
    self.open = open
  }

  var body: some View {
    Button(action: open) {
      PhotoSlot(photo, .portrait, flush: true)
        .frame(width: width)
        .clipShape(Thumb.shape)
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .contentShape(.accessibility, .rect)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(place.words)
    .accessibilityAddTraits([.isButton, .isImage])
  }
}

/// As large as a thumbnail, and the system's menu behind it.
private struct AddTile: View {
  @ScaledMetric(relativeTo: .caption) private var width = 76.0
  let sources: [MenuAction]
  let hint: String

  var body: some View {
    Menu {
      ForEach(sources, id: \.words.text) { source in
        Button(source.words.text, action: source.run)
      }
    } label: {
      VStack(spacing: Space.step1) {
        Icon(.add, beside: TypeStep.monoXs)
        MonoText(Forms(CopyKey.photo(.addPhoto).text), .extraSmall)
          .multilineTextAlignment(.center)
      }
      .padding(Space.step1)
      .frame(width: width)
      .frame(minHeight: width / Thumb.ratio)
      .background(.role(.panel), in: Thumb.shape)
      .overlay { Thumb.shape.strokeBorder(.role(.hairline)) }
      .contentShape(.rect)
    }
    .menuStyle(.button)
    .buttonStyle(.plain)
    .accessibilityLabel(CopyKey.photo(.addPhoto).text)
    .accessibilityHint(hint)
  }
}
