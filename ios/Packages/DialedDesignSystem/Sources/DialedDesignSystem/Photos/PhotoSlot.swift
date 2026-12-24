public import DialedDomain
public import SwiftUI
import DialedDesignCore

/// Where a photo sits: it holds its shape while the photo loads and when it
/// does not, so nothing round it moves (R55·206, 207).
public struct PhotoSlot: View {
  public enum Shape: CaseIterable, Sendable {
    /// 4:5, on a card and on a run's page.
    case portrait
    /// In the closet.
    case square

    var ratio: Double {
      self == .portrait ? 4 / 5 : 1
    }
  }

  @State private var phase = PhotoPhase.loading
  private let photo: PhotoItem
  private let shape: Shape
  private let place: PhotoPlace?
  private let radius: CGFloat

  /// With no `place`, VoiceOver skips the photo: what it is on says enough.
  /// A photo that fills the top of a card is `flush`: the card rounds it.
  public init(_ photo: PhotoItem, _ shape: Shape, place: PhotoPlace? = nil, flush: Bool = false) {
    self.photo = photo
    self.shape = shape
    self.place = place
    radius = flush ? 0 : Radius.card
  }

  public var body: some View {
    Rectangle()
      .fill(.role(.photo))
      .aspectRatio(shape.ratio, contentMode: .fit)
      .overlay { picture }
      .overlay(alignment: .bottomTrailing) { counter }
      .clipShape(.rect(cornerRadius: radius))
      // Clipping cuts what is drawn, and not what takes a tap.
      .contentShape(.rect(cornerRadius: radius))
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(label)
      .accessibilityAddTraits(.isImage)
      .accessibilityHidden(place == nil)
      .loading(photo, into: $phase)
  }

  @ViewBuilder private var picture: some View {
    switch phase {
    case .loading: EmptyView()
    case let .shown(image): CroppedPhoto(image: image)
    case .failed: FailedPhoto()
    }
  }

  @ViewBuilder private var counter: some View {
    if let counter = place?.counter, !phase.isFailed {
      MonoText(counter, .extraSmall)
        .padding(.horizontal, Space.step2)
        .padding(.vertical, Space.step1)
        .background(.role(.ground), in: .capsule)
        .padding(Space.step3)
    }
  }

  private var label: String {
    let said = phase.isFailed ? place?.failed : place?.words
    return said ?? CopyKey.photo(.all).text
  }
}

/// The photo, filling its slot from the middle. It is drawn and not laid out:
/// a larger view that is clipped still counts at its full size to VoiceOver,
/// whose outline would then run off the screen.
private struct CroppedPhoto: View {
  let image: UIImage

  var body: some View {
    Canvas { context, size in
      let scale = max(size.width / image.size.width, size.height / image.size.height)
      let width = image.size.width * scale
      let height = image.size.height * scale
      context.draw(Image(uiImage: image), in: CGRect(
        x: (size.width - width) / 2, y: (size.height - height) / 2, width: width, height: height
      ))
    }
  }
}
