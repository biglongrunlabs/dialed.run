public import SwiftUI
import DialedDesignCore

/// A piece in the kit picker: its photo or its kind, then its name. The picked
/// one has a ring.
public struct PickTile: View {
  @ScaledMetric(relativeTo: .subheadline) private var side = 72.0
  private let name: String
  private let kind: String
  private let photo: PhotoItem?
  private let isPicked: Bool
  private let toggle: () -> Void

  public init(
    _ name: String, kind: String, photo: PhotoItem?, isPicked: Bool, toggle: @escaping () -> Void
  ) {
    self.name = name
    self.kind = kind
    self.photo = photo
    self.isPicked = isPicked
    self.toggle = toggle
  }

  public var body: some View {
    Button(action: toggle) {
      VStack(alignment: .leading, spacing: Space.step2) {
        well
          .frame(width: side, height: side)
          .clipShape(shape)
          .overlay {
            RoundedRectangle(cornerRadius: Radius.field + Space.step1)
              .strokeBorder(.role(Role.action), lineWidth: 2)
              .padding(-Space.step1)
              .opacity(isPicked ? 1 : 0)
          }
        Text(verbatim: name)
          .lettered(TypeStep.small, .ink)
          .multilineTextAlignment(.leading)
          .frame(width: side, alignment: .leading)
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .flips(with: isPicked)
    // The hatch's lines run on past what is clipped, and VoiceOver would count
    // them as part of the tile, over the one beside it.
    .contentShape(.accessibility, .rect)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(name)
    .accessibilityAddTraits(isPicked ? [.isButton, .isToggle, .isSelected] : [.isButton, .isToggle])
  }

  private var shape: RoundedRectangle {
    RoundedRectangle(cornerRadius: Radius.field)
  }

  @ViewBuilder private var well: some View {
    if let photo {
      PhotoSlot(photo, .square, flush: true)
    } else {
      Hatched().overlay {
        // Muted is under 4.5 to 1 here, and the word has plain ground behind
        // it: on the hatching, Apple's audit misreads its contrast.
        Text(verbatim: kind.uppercased())
          .lettered(TypeStep.small, .ink)
          .accessibilityLabel(kind)
          .multilineTextAlignment(.center)
          .minimumScaleFactor(0.6)
          .padding(Space.step1)
          .background(.role(.photo))
      }
    }
  }
}

/// A piece in a category's full list, with its tick.
public struct PickRow: View {
  /// The box grows with the words, as the check in it does (iOS-1 item 10l).
  @ScaledMetric(relativeTo: .subheadline) private var side = 24.0
  private let name: String
  private let isPicked: Bool
  private let toggle: () -> Void

  public init(_ name: String, isPicked: Bool, toggle: @escaping () -> Void) {
    self.name = name
    self.isPicked = isPicked
    self.toggle = toggle
  }

  public var body: some View {
    Button(action: toggle) {
      HStack(spacing: Space.step3) {
        tick
        Text(verbatim: name)
          .lettered(TypeStep.body, .ink)
          .multilineTextAlignment(.leading)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
      .frame(minHeight: Height.target)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel(name)
    .accessibilityAddTraits(isPicked ? [.isToggle, .isSelected] : .isToggle)
  }

  private var tick: some View {
    RoundedRectangle(cornerRadius: Radius.tight)
      .strokeBorder(.role(.ink), lineWidth: 2)
      .background {
        RoundedRectangle(cornerRadius: Radius.tight).fill(.role(.ink)).opacity(isPicked ? 1 : 0)
      }
      .overlay {
        if isPicked {
          Icon(.check, size: 16).foregroundStyle(.role(.ground))
        }
      }
      .frame(width: side, height: side)
      .flips(with: isPicked)
  }
}
