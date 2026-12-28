/// Why a screen could not be read, in the website's words. A screen with a
/// thing of its own to say is fine, such as the closet, has its own sentence.
public enum FailureCopy: String, CaseIterable, Sendable {
  case connectionDropped = "Your connection dropped."
  case ourEnd = "Our end failed."
}

public extension CopyKey {
  static func failure(_ words: FailureCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }
}
