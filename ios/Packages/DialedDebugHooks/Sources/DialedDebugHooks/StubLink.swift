#if DEBUG
  import Closet
  import DialedAPI
  import DialedDomain
  import DialedPlatform
  import Foundation

  extension StubServices {
    func startLinkRead(_: String) async throws -> LinkRead {
      switch scenario {
      case .linkNoReads: throw refusal("RATE_LIMITED", retryAfter: "7200")
      case .linkRefused: throw refusal("LINK_DENIED")
      case .linkOffline: throw APIFailure.unreachable
      case .linkSessionOver: throw try await sessionOver()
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
      let isFirst = adds.add() == 1
      switch scenario {
      case .linkSessionEnds where isFirst:
        throw try await sessionOver()
      case .linkNewTerms where isFirst: throw refusal("TERMS_NOT_ACCEPTED")
      default: break
      }
      return "added"
    }

    /// The session ends, as the server's refusal ends it.
    func sessionOver() async throws -> APIFailure {
      if let token = try await sessions.token() {
        try await sessions.refused(token)
      }
      return refusal("AUTH_REQUIRED")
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
