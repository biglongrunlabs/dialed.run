/// A colour by what it is for, with its value on each theme.
public struct Role: Equatable, Sendable {
  /// The contract's name for it.
  public let name: String
  public let light: HexColor
  public let dark: HexColor

  /// The role with the contract's name, for a package that knows only names.
  public static func named(_ name: String) -> Role? {
    all.first { $0.name == name }
  }
}

public extension Role {
  /// The yellow of a card that offers something, the same on both pages. The
  /// contract has it as the text role's value on a dark page, not as a role.
  static let hiviz = Role(name: "hi-viz", light: hivizText.dark, dark: hivizText.dark)
}

/// An opaque sRGB colour.
public struct HexColor: Equatable, Sendable {
  /// `0xRRGGBB`.
  public let rgb: UInt32

  init(_ rgb: UInt32) {
    self.rgb = rgb
  }

  /// A shade somebody chose, as "#1f2a44". Nothing for any other text.
  public init?(hex: String) {
    let digits = hex.dropFirst()
    guard hex.first == "#", digits.count == 6, digits.allSatisfy(\.isHexDigit) else { return nil }
    rgb = digits.compactMap(\.hexDigitValue).reduce(0) { $0 << 4 | UInt32($1) }
  }

  public var red: Double {
    part(at: 16)
  }

  public var green: Double {
    part(at: 8)
  }

  public var blue: Double {
    part(at: 0)
  }

  /// One part, from 0 to 1.
  private func part(at shift: UInt32) -> Double {
    Double(rgb >> shift & 0xFF) / 255
  }
}

/// The shadow under a surface that is lifted off the page.
public struct Shadow: Equatable, Sendable {
  public let offsetX: Double
  public let offsetY: Double
  public let blur: Double
  public let color: HexColor
  public let opacity: Double
}
