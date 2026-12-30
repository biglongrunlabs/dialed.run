/// The phone's camera, for one photo at a time.
public protocol Camera: Sendable {
  /// Whether this phone has one. With none, a screen offers the library only.
  @MainActor var isPresent: Bool { get }

  /// Asks for access the first time, then shows the camera.
  @MainActor func takePhoto() async -> CameraAnswer
}

public enum CameraAnswer: Sendable {
  case taken(OriginalPhoto)
  /// The runner closed the camera.
  case closed
  /// Camera access is off for this app. The library still works.
  case off
}
