public import Media
public import SwiftUI
import DialedDesignCore
import DialedDesignSystem
import DialedDomain

/// What stands under the photo on a piece's page (iOS-2 item 10e): the way to
/// add one, or Replace and Remove.
public struct PiecePhotoEdit: View {
  private let model: PiecePhotoModel
  private let step: PhotoStepModel
  private let hasPhoto: Bool
  private let version: String?

  /// `version` is the photo's on screen, where it has one.
  public init(
    _ model: PiecePhotoModel, _ step: PhotoStepModel, hasPhoto: Bool, version: String?
  ) {
    self.model = model
    self.step = step
    self.hasPhoto = hasPhoto
    self.version = version
  }

  public var body: some View {
    @Bindable var model = model
    VStack(alignment: .leading, spacing: Space.step3) {
      if model.queue.isSending {
        WorkingMark(.action(.saving))
      } else if !model.queue.photos.isEmpty {
        Unsent(model: model, step: step, hasPhoto: hasPhoto)
      } else if hasPhoto {
        MenuButton(.photo(.replace), .secondary, step.sources)
        if version != nil {
          TextButton(.photo(.remove)) { model.isAsking = true }
        }
      } else {
        MenuButton(.photo(.add), .secondary, step.sources)
        Words(.photo(.hint), .small, in: .quiet)
      }
    }
    .confirmSheet(
      isPresented: $model.isAsking,
      Confirmation(
        CopyKey.photo(.removeQuestion).text, cost: CopyKey.photo(.removeCost).text,
        ButtonWords(.photo(.removePhoto), working: .photo(.removing)),
        ifItFails: .photo(.stillOn), isPermanent: true
      ),
      model.removing
    ) {
      if let version {
        Task { await model.remove(version) }
      }
    }
    .photoStep(step)
    .holdsDraft(!model.queue.photos.isEmpty)
  }
}

/// The photo did not go. The piece still has the one before it.
private struct Unsent: View {
  @Environment(\.announcer) private var announcer
  let model: PiecePhotoModel
  let step: PhotoStepModel
  let hasPhoto: Bool

  var body: some View {
    let refusal = model.queue.refusal
    // Without a reason of its own, the sentence of the form that adds a piece.
    let cause = [refusal?.cause ?? (hasPhoto ? nil : .photo(.pieceSaved)),
                 hasPhoto ? .photo(.oldStays) : nil]
      .compactMap { $0?.text }.joined(separator: " ")
    FailureBand(.photo(hasPhoto ? .notChanged : .notAdded), because: cause) {
      if refusal?.canRetry != false {
        RetryButton(cause) { Task { await model.send() } }
      }
      if refusal?.canPickAnother != false {
        MenuButton(.blur(.pickAnother), .secondary, step.sources)
      }
      TextButton(.action(.done), action: model.leave)
    }
    .onAppear {
      let kicker = CopyKey.photo(hasPhoto ? .notChanged : .notAdded).text
      announcer.say("\(kicker). \(cause)")
    }
  }
}
