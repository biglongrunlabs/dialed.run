import Closet
import DialedDomain
import Foundation
import Gates

extension CompositionRoot {
  func pieceModel(_ piece: ClosetPiece, in units: Units, root: RootModel) -> PieceModel {
    PieceModel(piece, in: units, source: services, photos: photos, zone: .current) {
      await root.askAgain()
    }
  }
}
