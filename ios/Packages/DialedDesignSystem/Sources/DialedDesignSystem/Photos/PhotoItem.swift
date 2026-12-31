public import Foundation
import DialedDesignCore
import DialedDomain
import SwiftUI
import UIKit

/// A photo to show, and how to get it. The views never know where it comes
/// from: a screen passes its loader in.
public struct PhotoItem: Identifiable, Sendable {
  public let id: String
  fileprivate let read: Int
  private let load: @Sendable () async throws -> Data

  /// `read` counts the screen's successful reads: after another one the photo
  /// is asked for again, so one that failed comes back with the signal.
  public init(id: String, read: Int = 0, load: @escaping @Sendable () async throws -> Data) {
    self.id = id
    self.read = read
    self.load = load
  }
}

/// How far a photo has got.
enum PhotoPhase {
  case loading
  case shown(UIImage)
  /// It could not be fetched, or was not a picture. Which one is not said.
  case failed

  var isShown: Bool {
    if case .shown = self {
      true
    } else {
      false
    }
  }

  var isFailed: Bool {
    if case .failed = self {
      true
    } else {
      false
    }
  }
}

/// How much of a photo a view holds.
enum PhotoHold: Equatable {
  case nothing
  /// What fills a slot of this size.
  case filling(PixelSize)
  /// All of it, for a view that zooms.
  case whole
}

private extension PhotoItem {
  /// Fetches the photo and decodes it off the main thread. Nothing, when it is
  /// no longer wanted.
  func fetched(_ hold: PhotoHold) async -> PhotoPhase? {
    do {
      let bytes = try await load()
      try Task.checkCancellation()
      guard let image = await hold.image(from: bytes) else { return .failed }
      try Task.checkCancellation()
      return .shown(image)
    } catch is CancellationError {
      return nil
    } catch {
      return .failed
    }
  }
}

private extension PhotoHold {
  @concurrent
  nonisolated func image(from bytes: Data) async -> UIImage? {
    switch self {
    case .nothing: nil
    case let .filling(slot): SlotPicture.filling(slot, from: bytes).map { UIImage(cgImage: $0) }
    case .whole: await UIImage(data: bytes)?.byPreparingForDisplay()
    }
  }
}

extension View {
  /// Loads the photo while the view is on screen, and lets its picture go when
  /// nothing of it is to be held.
  func loading(_ photo: PhotoItem, _ hold: PhotoHold, into phase: Binding<PhotoPhase>) -> some View {
    modifier(PhotoLoading(photo: photo, hold: hold, phase: phase))
  }
}

/// A picture on screen stays there while it is asked for again.
private struct PhotoLoading: ViewModifier {
  private struct Ask: Equatable {
    let id: String
    let read: Int
    let hold: PhotoHold
  }

  let photo: PhotoItem
  let hold: PhotoHold
  @Binding var phase: PhotoPhase
  @State private var shown: String?

  func body(content: Content) -> some View {
    content.task(id: Ask(id: photo.id, read: photo.read, hold: hold)) {
      guard hold != .nothing else {
        // One that failed still says so.
        if phase.isShown {
          phase = .loading
        }
        return
      }
      if shown != photo.id || phase.isFailed {
        phase = .loading
      }
      guard let fetched = await photo.fetched(hold) else { return }
      phase = fetched
      shown = photo.id
    }
  }
}

/// The hatch that means there is no photo to see.
struct Hatched: View {
  var body: some View {
    Rectangle()
      .fill(.role(.photo))
      // Its lines run on past what is clipped, where they would take a tap.
      .overlay { Hatch().stroke(.role(.hairline), lineWidth: Stripes.width).allowsHitTesting(false) }
  }
}

/// What stands where a photo did not load: the hatch, and the words at the
/// bottom left. It is drawn only; the photo's own label says it.
struct FailedPhoto: View {
  var body: some View {
    Hatched()
      .overlay(alignment: .bottomLeading) {
        MonoText(Forms(CopyKey.photo(.failed).text), .extraSmall, in: .muted)
          .padding(Space.step3)
      }
      .clipped()
      .accessibilityHidden(true)
  }
}
