public import DialedPlatform

/// What a photo is added to. It is saved before its photos are sent.
public enum PhotoTarget: Hashable, Sendable {
  case piece(id: String)
  case kit(id: String)
}

/// Sends photos to the server. It takes a `BlurredPhoto` and never `Data`, so
/// nothing else can be sent.
public protocol PhotoUploads: Sendable {
  /// Adds the photo once for each `key`, however often it is sent. It throws an
  /// `APIFailure`, or a `CancellationError`.
  func send(_ photo: BlurredPhoto, to target: PhotoTarget, key: String) async throws
}

/// Takes a piece's photo off.
public protocol PhotoRemoval: Sendable {
  /// `version` is the photo the runner saw: one already gone is done, and one
  /// put on since is refused. It throws an `APIFailure`, or a
  /// `CancellationError`.
  func removePhoto(ofPiece id: String, version: String) async throws
}
