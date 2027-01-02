public import Media
public import SwiftUI
import DialedDesignSystem
import DialedDomain

/// The photos of a run's kit, held on its screen until the kit is attached
/// (iOS-2 item 10).
public struct KitPhotosRow: View {
  @Environment(\.announcer) private var announcer
  private let step: PhotoStepModel
  private let queue: PhotoQueue
  private let isSending: Bool

  /// While the screen `isSending`, the photos are only shown.
  public init(_ step: PhotoStepModel, _ queue: PhotoQueue, isSending: Bool) {
    self.step = step
    self.queue = queue
    self.isSending = isSending
  }

  public var body: some View {
    PhotoRow(
      queue.photos.map { queued in PhotoItem(id: queued.id) { queued.jpeg } },
      sent: queue.sent, limit: PhotoLimits.perKit, sources: step.sources,
      isLocked: isSending || queue.isSending,
      message: queue.isSending ? nil : queue.kitMessage, remove: queue.remove
    )
    .onChange(of: queue.isSending) {
      if !queue.isSending, let message = queue.kitMessage {
        announcer.say(message)
      }
    }
  }
}
