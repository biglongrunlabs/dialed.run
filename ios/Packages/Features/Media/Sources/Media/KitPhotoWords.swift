import DialedDomain

public extension PhotoQueue {
  /// What is said on a kit's screen of photos that did not go up: the kit is
  /// on the run all the same, and how to go on. Nothing where all went, or none
  /// was sent yet.
  var kitMessage: String? {
    guard let refusal, !photos.isEmpty else { return nil }
    if !refusal.canRetry, let cause = refusal.cause {
      return CopyKey.photo(.kitRefused).text.replacing("{why}", with: cause.text)
    }
    return photos.count == 1
      ? CopyKey.photo(.kitWithoutOne).text : CopyKey.photo(.kitWithoutSome).text(photos.count)
  }
}
