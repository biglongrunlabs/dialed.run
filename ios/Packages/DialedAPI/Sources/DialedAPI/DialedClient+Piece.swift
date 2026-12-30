public import DialedDomain
import Foundation

public extension DialedClient {
  /// One of the runner's pieces in full. An id that is not theirs is refused as
  /// `notFound`, like one that was never made.
  func piece(_ id: String) async throws -> PieceDetail {
    try await PieceDetail(
      sent: answered { try await api.closetPiece(path: .init(pieceId: id)).ok.body.json.data }
    )
  }
}

private typealias Sent = Components.Schemas.ClosetPieceDetail

private extension PieceDetail {
  init(sent piece: Sent) {
    let link = piece.link
    let outcome = link.outcome?.value1.map(LinkOutcome.init(sent:))
    self.init(
      piece: ClosetPiece(
        id: piece.id, name: piece.name, brand: piece.brand,
        category: ClosetPiece.word(piece.category.value2), type: piece._type,
        group: ClosetPiece.word(piece.group.value2), isRetired: piece.retired,
        isGeneric: piece.generic, isReading: outcome == .reading,
        worksAt: WorksAt(lowC: piece.range?.lowC, highC: piece.range?.highC),
        record: piece.record.map(ClosetPiece.Record.init(sent:)),
        photo: piece.photo.map(ClosetPiece.Photo.init(sent:))
      ),
      retiredAt: piece.retiredAt, size: piece.size,
      color: Color(name: piece.colorName?.value2, colorway: piece.color, hex: piece.colorHex),
      visibility: piece.visibility?.value2,
      stated: Facts(
        weight: piece.stated.weight?.value2, fabric: piece.stated.fabric?.value2,
        wind: piece.stated.windResistant.map(Answer.init), water: piece.stated.waterResistant.map(Answer.init)
      ),
      effective: Facts(
        weight: piece.effective.weight?.value2, fabric: piece.effective.fabric?.value2,
        wind: piece.effective.windResistant.map(Answer.init),
        water: piece.effective.waterResistant.map(Answer.init)
      ),
      composition: piece.composition.map(Composition.init(sent:)),
      // The server sends a product's defaults whenever there is a product.
      isProduct: piece.defaults != nil,
      shop: Shop(url: link.url, outcome: outcome, specSource: link.specSource)
    )
  }
}

private extension ClosetPiece.Record {
  init(sent record: Sent.RecordPayload) {
    self.init(
      runs: record.runCount, judged: record.verdictCount, dialed: record.dialedCount,
      warm: record.warmCount, cold: record.coldCount, metres: record.mileageM
    )
  }
}

private extension Composition {
  init(sent composition: Sent.CompositionPayload) {
    self.init(
      verbatim: composition.verbatim,
      parts: composition.parts.map { part in
        Part(
          name: part.part,
          materials: part.materials.map { Material(name: $0.material, percent: $0.pct) }
        )
      }
    )
  }
}

private extension LinkOutcome {
  init(sent outcome: Sent.LinkPayload.OutcomePayload.Value1Payload) {
    self = switch outcome {
    case let .found(read): .found(source: read.source)
    case let .nothing(read): .nothing(source: read.source)
    case let .unread(read): .unread(source: read.source, isRetrying: read.retrying)
    case .mismatch: .mismatch
    case .reading: .reading
    case .noIdentity: .noIdentity
    case .unconfirmed: .unconfirmed
    case .noProduct: .noProduct
    }
  }
}
