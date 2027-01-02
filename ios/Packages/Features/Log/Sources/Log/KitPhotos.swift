/// The photos chosen for a kit (iOS-2 item 10). They are held on the kit's
/// screen, and go up once the kit is on the run.
@MainActor
public struct KitPhotos {
  let held: () -> Int
  let send: (String) async -> Bool
  let discard: () -> Void

  /// `held` counts those that have not gone. `send` takes the kit's id, and says
  /// whether none is left. `discard` sends no other.
  public init(
    held: @escaping () -> Int, send: @escaping (String) async -> Bool,
    discard: @escaping () -> Void
  ) {
    self.held = held
    self.send = send
    self.discard = discard
  }
}
