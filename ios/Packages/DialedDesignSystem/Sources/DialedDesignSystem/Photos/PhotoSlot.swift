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

  /// What decides which picture is held: it changes only when one of these does.
  private nonisolated struct Measure: Equatable {
    let reach: PhotoReach
    let size: PixelSize
  }

  @Environment(\.displayScale) private var scale
  @State private var phase = PhotoPhase.loading
  @State private var hold = PhotoHold.nothing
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
      .loading(photo, hold, into: $phase)
      .onGeometryChange(for: Measure.self) { [scale] slot in
        let height = slot.size.height
        // The nearest scroll view counts, so in a pager that is the pager, and
        // every slot is near: a pager must drop its own, as a lazy stack does.
        // Out of a scroll view a slot is always in view.
        let shown = slot.bounds(of: .scrollView) ?? CGRect(origin: .zero, size: slot.size)
        return Measure(
          reach: PhotoReach(height: height, top: shown.minY, bottom: shown.maxY),
          size: PixelSize(width: slot.size.width, height: height, scale: scale)
        )
      } action: { measure in
        switch measure.reach {
        case .near where measure.size.width > 0: hold = .filling(measure.size)
        case .near, .between: break
        case .far: hold = .nothing
        }
      }
  }

  /// The picture was cut to the slot's shape, so it lies exactly in it. One that
  /// is larger and clipped counts at its full size to VoiceOver, whose outline
  /// would then run off the screen.
  @ViewBuilder private var picture: some View {
    switch phase {
    case .loading: EmptyView()
    case let .shown(image): Image(uiImage: image).resizable()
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
