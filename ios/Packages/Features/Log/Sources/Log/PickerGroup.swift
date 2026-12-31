public import DialedDomain

/// A group of the closet, as the picker shows it.
public struct PickerGroup: Equatable, Identifiable, Sendable {
  /// Tops, outer layers and bottoms have a row of tiles, and the rest a chip.
  private static let rows: Set = ["tops", "outer", "bottoms"]

  public let name: String
  /// All of it, for the list its name opens.
  public let pieces: [KitOption]
  /// What the filter leaves.
  public let shown: [KitOption]
  public let picked: Int

  public var id: String {
    name
  }

  public var isRow: Bool {
    Self.rows.contains(name)
  }

  public var matches: Int {
    pieces.count(where: \.isMatch)
  }
}
