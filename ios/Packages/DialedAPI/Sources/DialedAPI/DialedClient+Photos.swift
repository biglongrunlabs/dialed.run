public import DialedPlatform
import OpenAPIRuntime

public extension DialedClient {
  /// Adds a piece's photo, in place of any it had, once for each `key`.
  func addPhoto(_ photo: BlurredPhoto, toPiece id: String, key: String) async throws {
    try await answered {
      _ = try await api.setPiecePhoto(
        path: .init(pieceId: id), headers: .init(idempotencyKey: key),
        body: .multipartForm([.photo(.init(
          payload: .init(body: HTTPBody(photo.jpeg)), filename: Self.photoName
        ))])
      ).created
    }
  }

  /// Takes off the photo that `version` names. One already gone is done, and one
  /// put on since is refused.
  func removePhoto(ofPiece id: String, version: String) async throws {
    try await answered {
      _ = try await api.removePiecePhoto(path: .init(pieceId: id), query: .init(v: version)).ok
    }
  }

  /// Adds one more photo to a kit, once for each `key`.
  func addPhoto(_ photo: BlurredPhoto, toKit id: String, key: String) async throws {
    try await answered {
      _ = try await api.addKitPhoto(
        path: .init(kitId: id), headers: .init(idempotencyKey: key),
        body: .multipartForm([.photo(.init(
          payload: .init(body: HTTPBody(photo.jpeg)), filename: Self.photoName
        ))])
      ).created
    }
  }

  /// A form's file has a name. This one says nothing of where it came from.
  private static let photoName = "photo.jpg"
}
