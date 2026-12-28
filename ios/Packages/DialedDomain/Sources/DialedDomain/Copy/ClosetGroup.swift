/// The closet's groups, as the website names them.
public enum ClosetGroupCopy: String, CaseIterable, Sendable {
  case tops = "Tops"
  case bottoms = "Bottoms"
  case outer = "Outer"
  case handsHead = "Hands / head"
  case shoes = "Shoes"
  case socksExtras = "Socks / extras"

  /// By the name the API gives each group.
  static let groups: [String: ClosetGroupCopy] = [
    "tops": .tops,
    "bottoms": .bottoms,
    "outer": .outer,
    "hands_head": .handsHead,
    "shoes": .shoes,
    "socks_extras": .socksExtras
  ]
}

public extension CopyKey {
  static func closetGroup(_ words: ClosetGroupCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }

  /// Nothing for a group this build does not know.
  static func closetGroup(_ name: String) -> CopyKey? {
    ClosetGroupCopy.groups[name].map(closetGroup)
  }
}
