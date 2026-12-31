import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import Foundation
import Media
import SwiftUI
import UIKit

/// What "Check the blur" holds (iOS-2 item 10b): the switch, what is covered,
/// the photo to tap and its nine cells.
struct BlurCheck: View {
  @Environment(\.announcer) private var announcer
  @Bindable var model: BlurCheckModel
  let use: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.step1) {
      BrandToggle(.blur(.blurFaces), isOn: Binding { model.isBlurOn } set: { model.setBlur($0) })
      Words(.blur(.onDevice), .micro, in: .quiet)
    }
    if let sentence = model.sentence {
      Words(sentence, .small)
    }
    if let failure = model.failure {
      FailureBand(.photo(.notAdded), because: failure.text) {}
    } else {
      CheckedPhoto(model: model)
    }
    if model.takesTaps {
      if model.failure == nil {
        MonoText(Forms(CopyKey.blur(.tapToBlur).text), .small, in: .muted)
      }
      BlurCells(model: model)
    }
    if model.failure == nil {
      SubmitButton(
        ButtonWords(.blur(.use), working: .blur(.use)), .ink, isSending: model.isLooking, action: use
      )
    }
    ActionButton(.blur(.pickAnother), model.failure == nil ? .secondary : .ink) {
      model.isPicking = true
    }
    .library(isOpen: $model.isPicking) { model.replace(with: $0) }
    .task(id: model.step) { await model.prepare() }
    .holdsDraft(CloseQuestion(.blur(.discardQuestion)))
    .onChange(of: said, initial: true) {
      if let said {
        announcer.say(said)
      }
    }
  }

  /// What is said as it changes. That blur is off is the runner's own doing,
  /// and is only drawn.
  private var said: String? {
    if let failure = model.failure {
      return "\(CopyKey.photo(.notAdded).text). \(failure.text)"
    }
    return model.isBlurOn ? model.sentence?.said : nil
  }
}

/// The photo as it would be sent. It keeps its shape while it is made.
private struct CheckedPhoto: View {
  @State private var size = CGSize.zero
  let model: BlurCheckModel

  var body: some View {
    Rectangle()
      .fill(.role(.photo))
      .aspectRatio(model.aspect ?? 1, contentMode: .fit)
      .overlay {
        if let jpeg = model.picture {
          Picture(jpeg: jpeg)
        }
      }
      .clipShape(.rect(cornerRadius: Radius.card))
      .onGeometryChange(for: CGSize.self, of: \.size) { size = $0 }
      .contentShape(.rect)
      .gesture(SpatialTapGesture().onEnded { tap in
        model.tap(across: tap.location.x / size.width, down: tap.location.y / size.height)
      })
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(CopyKey.blur(model.takesTaps ? .photoToTap : .photo).text)
      .accessibilityAddTraits(.isImage)
  }
}

/// Decoded again only when it is another photo.
private struct Picture: View {
  let jpeg: Data

  var body: some View {
    if let image = UIImage(data: jpeg) {
      Image(uiImage: image).resizable()
    }
  }
}

/// The way to blur without pointing: the photo in nine cells, each covering its
/// own part.
private struct BlurCells: View {
  private static let rows: [[BlurCell]] = [
    [.topLeft, .top, .topRight], [.left, .middle, .right], [.bottomLeft, .bottom, .bottomRight]
  ]

  @Environment(\.dynamicTypeSize) private var textSize
  let model: BlurCheckModel

  var body: some View {
    let layout = textSize.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading, spacing: Space.step3))
      : AnyLayout(HStackLayout(alignment: .top, spacing: Space.step4))
    layout {
      Grid(horizontalSpacing: Space.step1, verticalSpacing: Space.step1) {
        ForEach(Self.rows, id: \.self) { row in
          GridRow {
            ForEach(row, id: \.self) { cell in
              AreaCell(.blurCell(cell), isOn: model.isCovered(cell)) { model.toggle(cell) }
            }
          }
        }
      }
      Words(.blur(.byAreaHint), .small, in: .label)
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(CopyKey.blur(.byArea).text)
  }
}
