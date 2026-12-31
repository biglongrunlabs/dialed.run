public import Media
public import SwiftUI
import DialedDesignCore
import DialedDesignSystem
import DialedDomain

/// The one photo of a piece, in the form that adds it (iOS-2 item 10): the way
/// to add one, or the photo with Replace and Remove.
public struct PiecePhotoField: View {
  private let step: PhotoStepModel
  private let queue: PhotoQueue
  private let isSending: Bool

  /// While the form `isSending`, the photo is only shown, as its fields are.
  public init(_ step: PhotoStepModel, _ queue: PhotoQueue, isSending: Bool) {
    self.step = step
    self.queue = queue
    self.isSending = isSending
  }

  public var body: some View {
    VStack(alignment: .leading, spacing: Space.step3) {
      MonoText(
        Forms(joining: [
          Forms(CopyKey.photo(.one).text), Forms(CopyKey.addPiece(.canBeEmpty).text)
        ]), .extraSmall, in: .label
      )
      if let queued = queue.photos.first {
        PhotoSlot(
          PhotoItem(id: queued.id) { queued.jpeg }, .square,
          place: PhotoPlace(0, of: 1)
        )
        if !isSending {
          MenuButton(.photo(.replace), .secondary, step.sources)
          TextButton(.photo(.remove)) { queue.remove(queued.id) }
        }
      } else if !isSending {
        MenuButton(.photo(.add), .secondary, step.sources)
        Words(.photo(.hint), .small, in: .quiet)
      }
    }
  }
}

/// The piece is saved and its photo is not (iOS-2 item 10d).
public struct OwedPiecePhoto: View {
  @Environment(\.announcer) private var announcer
  private let step: PhotoStepModel
  private let queue: PhotoQueue
  private let retry: () -> Void
  private let done: () -> Void

  /// `retry` sends the photo again, and `done` goes on without it.
  public init(
    _ step: PhotoStepModel, _ queue: PhotoQueue, retry: @escaping () -> Void,
    done: @escaping () -> Void
  ) {
    self.step = step
    self.queue = queue
    self.retry = retry
    self.done = done
  }

  public var body: some View {
    FailureBand(.photo(.notAdded), because: sentence.text) {
      if let cause = queue.refusal?.cause {
        Words(cause, .small, in: .label)
      }
      if queue.isSending {
        WorkingMark(.addPiece(.adding))
      } else {
        if queue.refusal?.canRetry != false {
          RetryButton(sentence.text, action: retry)
        }
        if queue.refusal?.canPickAnother != false {
          MenuButton(.blur(.pickAnother), .secondary, step.sources)
        }
      }
    }
    .onChange(of: queue.isSending, initial: true) {
      if !queue.isSending, !queue.photos.isEmpty {
        announcer.say(
          [sentence, queue.refusal?.cause].compactMap { $0?.text }.joined(separator: " ")
        )
      }
    }
    ActionButton(.action(.done), .ink, action: done)
  }

  /// It asks only where the same photo could go up now.
  private var sentence: CopyKey {
    .photo(queue.refusal?.canRetry == false ? .onlyPieceSaved : .pieceSaved)
  }
}

extension PhotoStepModel {
  /// The ways to a photo, in the system's menu (iOS-2 item 10a).
  var sources: [MenuAction] {
    let library = MenuAction(.photo(.choose)) { self.chooseFromLibrary() }
    guard hasCamera else { return [library] }
    return [MenuAction(.photo(.take)) { Task { await self.takePhoto() } }, library]
  }
}
