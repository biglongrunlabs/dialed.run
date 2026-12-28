import Closet
import DialedDomain
import DialedMedia
import Foundation
import Gates
import Media
import MediaFeatureUI
import SwiftUI

extension CompositionRoot {
  func pieceModel(_ piece: ClosetPiece, in units: Units, root: RootModel) -> PieceModel {
    PieceModel(piece, in: units, source: services, photos: photos, zone: .current) {
      await root.askAgain()
    }
  }

  func editingPhoto(of piece: PieceModel, root: RootModel) -> EditingPhoto {
    let model = PiecePhotoModel(
      of: piece.id, queue: photoQueue(limit: 1, root: root), photos: services,
      drafts: root.drafts, changed: { await piece.photoChanged() },
      askGate: { await root.askAgain() }
    )
    return EditingPhoto(model: model, step: photoStep { photo in
      Task { await model.use(photo) }
    })
  }
}

/// The models that change the photo of one piece.
struct EditingPhoto {
  let model: PiecePhotoModel
  let step: PhotoStepModel
}

/// It keeps the first models it is given for as long as it is on screen.
struct PiecePhotoEditor: View {
  @State private var editing: EditingPhoto
  private let photo: PhotoAddress?

  init(_ editing: EditingPhoto, on page: PiecePage) {
    _editing = State(initialValue: editing)
    photo = page.photo
  }

  var body: some View {
    PiecePhotoEdit(editing.model, editing.step, hasPhoto: photo != nil, version: version)
  }

  private var version: String? {
    if case let .piece(_, _, version) = photo {
      version
    } else {
      nil
    }
  }
}
