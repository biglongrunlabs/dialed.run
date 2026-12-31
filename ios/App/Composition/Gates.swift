import DialedAdapters
import DialedClosetStore
import DialedDesignCore
import DialedMedia
import DialedPlatform
import Gates

extension CompositionRoot {
  func rootModel() -> RootModel {
    RootModel(
      sessions: sessions, service: services, memory: gateMemory, runs: runs, version: version
    ) { [closet, photos, websiteDoor, inbox] in
      // A notification tapped by the runner who left is not the next one's.
      _ = await inbox.take()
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
