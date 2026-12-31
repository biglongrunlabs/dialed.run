import DialedAdapters
import DialedClosetStore
import DialedDesignCore
import DialedMedia
import DialedPlatform
import DialedRunStore
import Gates

extension CompositionRoot {
  func rootModel() -> RootModel {
    RootModel(
      sessions: sessions, service: services, memory: gateMemory, runs: runs, version: version
    ) { [closet, photos, websiteDoor] in
      await websiteDoor.forget()
      // Whoever signs in next has their faces blurred until they say otherwise.
      SystemBlurPreference().remember(isBlurOn: true)
      // Each is tried, whatever became of the other. The next start tries again
      // where one stayed.
      let isClosetGone = await (try? closet.forgetAll()) != nil
      let arePhotosGone = await (try? photos.forgetAll()) != nil
      return isClosetGone && arePhotosGone
    }
  }
}

/// Stands in for the run store until the app notices runs (#1972): there are
/// none on the phone yet to hide or forget.
struct NoRunsYet: RunOwnership {
  func signedIn(as _: String) async throws {}
  func hide() async throws {}
  func forgetAll() async throws {}
}
