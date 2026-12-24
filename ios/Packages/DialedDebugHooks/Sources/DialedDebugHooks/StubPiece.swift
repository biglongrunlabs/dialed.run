#if DEBUG
  import DialedAPI
  import DialedDomain
  import Foundation

  extension StubScenario {
    /// What the server says of a piece once it is opened.
    func detail(of piece: ClosetPiece) async throws -> PieceDetail {
      switch self {
      case .pieceLoading: try await Task.sleep(for: .seconds(600))
      case .pieceOffline: throw APIFailure.unreachable
      default: break
      }
      return piece.isGeneric ? PieceDetail(knowing: piece) : Self.read(piece)
    }

    /// A piece whose shop's page was read, and lent it some of what is shown.
    private static func read(_ piece: ClosetPiece) -> PieceDetail {
      PieceDetail(
        piece: piece,
        retiredAt: piece.isRetired ? Date(timeIntervalSince1970: 1_789_300_800) : nil, size: "M",
        color: .init(name: "navy", colorway: "Midnight", hex: "#1f2a44"),
        visibility: "reflective", stated: .init(weight: "mid"),
        effective: .init(weight: "mid", fabric: "merino", wind: .holds),
        composition: Composition(verbatim: nil, parts: [
          .init(name: "Body", materials: [
            .init(name: "merino", percent: 87), .init(name: "elastane", percent: 13)
          ]),
          .init(name: "Panels", materials: [.init(name: "nylon", percent: 100)])
        ]),
        isProduct: true,
        shop: .init(
          url: "https://shop.example/rover",
          outcome: piece.isReading ? .reading : .found(source: "shop.example"),
          specSource: "shop.example"
        )
      )
    }
  }
#endif
