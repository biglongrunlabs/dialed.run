public import DialedDomain
import Foundation

public extension DialedClient {
  /// Asks the server to read a shop's page. A link it has read is answered at
  /// once; a new one is `pending`.
  func startLinkRead(_ link: String) async throws -> LinkRead {
    try await answered {
      let started = try await api.startLinkRead(body: .json(.init(url: link))).ok.body.json
      // The contract names the two answers apart, with the same fields.
      let read = try JSONDecoder().decode(
        Components.Schemas.LinkRead.self, from: JSONEncoder().encode(started)
      )
      return LinkRead(sent: read)
    }
  }

  func linkRead(_ id: String) async throws -> LinkRead {
    try await answered {
      try await LinkRead(sent: api.linkRead(path: .init(readId: id)).ok.body.json)
    }
  }

  /// Adds a piece, once for each `key`, and answers its id.
  func addPiece(_ piece: NewPiece, key: String) async throws -> String {
    try await answered {
      let sent = try JSONEncoder().encode(["garment": piece])
      // The generated body has a type for each category, of the same fields.
      // Read back from what was written, it checks them against the contract.
      let body = try JSONDecoder().decode(
        Operations.AddClosetPiece.Input.Body.JsonPayload.self, from: sent
      )
      return try await api.addClosetPiece(
        headers: .init(idempotencyKey: key), body: .json(body)
      ).created.body.json.data.id
    }
  }
}

private extension LinkRead {
  init(sent read: Components.Schemas.LinkRead) {
    let values = read.values
    self.init(
      id: read.readId, state: State(sent: read.state.value1),
      values: Values(
        name: values.name, brand: values.brand,
        category: values.category?.value2.flatMap(GarmentCategory.init(rawValue:)),
        type: values._type?.value2,
        layer: values.layer?.value2.flatMap(GarmentLayer.init(rawValue:)),
        weight: values.weight?.value2.flatMap(GarmentWeight.init(rawValue:)),
        fabric: values.fabric?.value2.flatMap(GarmentFabric.init(rawValue:)),
        wind: values.windResistant.map(Answer.init), water: values.waterResistant.map(Answer.init)
      )
    )
  }
}

private extension LinkRead.State {
  /// A state this build does not know will not become one it does, so there is
  /// nothing to wait for.
  init(sent state: Components.Schemas.LinkRead.StatePayload.Value1Payload?) {
    self = switch state {
    case .pending: .pending
    case .filled: .filled
    case .missed, nil: .missed
    }
  }
}
