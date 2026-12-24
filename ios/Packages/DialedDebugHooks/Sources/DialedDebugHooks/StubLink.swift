#if DEBUG
  import Closet
  import DialedAPI
  import DialedDomain
  import Foundation

  extension StubServices {
    func startLinkRead(_: String) async throws -> LinkRead {
      switch scenario {
      case .linkNoReads: throw refusal("RATE_LIMITED", retryAfter: "7200")
      case .linkRefused: throw refusal("LINK_DENIED")
      case .linkOffline: throw APIFailure.unreachable
      default: scenario.read
      }
    }

    func linkRead(_: String) async throws -> LinkRead {
      scenario.read
    }

    func addPiece(_ piece: NewPiece, key _: String) async throws -> String {
      if piece.name.isEmpty {
        throw refusal("INVALID_REQUEST", blank: ["garment.name"])
      }
      return "added"
    }
  }

  private extension StubScenario {
    var read: LinkRead {
      switch self {
      case .linkReading:
        LinkRead(id: "stub", state: .pending, values: .init(brand: "Janji", weight: .light))
      case .linkMissed:
        LinkRead(id: "stub", state: .missed)
      default:
        LinkRead(id: "stub", state: .filled, values: .init(
          name: "Rover Half-zip", brand: "Janji", category: .top, type: "halfZip", layer: .mid,
          weight: .light, fabric: .merino, wind: .holds, water: .lacks
        ))
      }
    }
  }
#endif
