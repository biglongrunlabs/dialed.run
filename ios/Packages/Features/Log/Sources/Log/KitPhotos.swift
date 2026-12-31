/// The photos chosen for a kit (iOS-2 item 10). They are held on the kit's
/// screen, and go up once the kit is on the run.
@MainActor
public struct KitPhotos {
  let held: () -> Int
  let send: (String) async -> Bool

  /// `held` counts those that have not gone. `send` takes the kit's id, and says
  /// whether none is left.
  public init(held: @escaping () -> Int, send: @escaping (String) async -> Bool) {
    self.held = held
    self.send = send
  }
}
