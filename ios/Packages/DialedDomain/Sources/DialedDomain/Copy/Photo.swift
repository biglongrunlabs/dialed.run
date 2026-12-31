/// The words round a photo, wherever one is shown or added.
public enum PhotoCopy: String, CaseIterable, Sendable {
  case all = "Photos"
  case failed = "Photo didn't load"

  // Adding one, and taking it off again.
  case one = "Photo"
  case add = "Add a photo"
  case hint = "Flat on the floor works best."
  case take = "Take Photo"
  case choose = "Choose from Library"
  case replace = "Replace"
  case remove = "Remove"

  // Taking off one that is saved, which asks first (iOS-2 item 10e).
  case removeQuestion = "Remove this photo?"
  case removeCost = "It comes off this piece. This can't be undone."
  case removePhoto = "Remove photo"
  case removing = "Removing"
  case stillOn = "Photo still on"

  case cameraOff = "Camera access is off"
  case cameraOffWhy = "Turn it on in Settings, or choose a photo from your library."

  // Why one did not go up.
  case notAdded = "Photo not added"
  case notChanged = "Photo not changed"
  case oldStays = "Your old photo stays."
  case pieceSaved = "Garment saved, photo didn't. Try again?"
  /// Where the same photo cannot go up.
  case onlyPieceSaved = "Garment saved, photo didn't."
  case tooBig = "That photo is over 10 MB. Pick a smaller one."
  case dayLimit = "That's 50 photos today. You can add more tomorrow."
  case beingChecked = "Your last 10 photos are still being checked. You can add more once they're through."
  case kitFull = "This kit already has {count} photos, the most it can hold."
  case ourEndFailed = "Our end failed."
}

public extension CopyKey {
  static func photo(_ words: PhotoCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }

  /// A kit has as many photos as the server lets it hold.
  static let kitPhotosFull = CopyKey(photo(.kitFull).text(PhotoLimits.perKit))
}
