/// What a piece may be, by the names the API gives them, in the order the
/// website lists them.
public enum GarmentCategory: String, CaseIterable, Sendable {
  case top
  case bottom
  case headwear
  case neckwear
  case gloves
  case socks
  case shoes
  case accessory

  /// The types it has, by the API's names.
  public var types: [String] {
    switch self {
    case .top: ["singlet", "tee", "longSleeve", "halfZip", "jacket", "vest", "sportsBra"]
    case .bottom: ["shorts", "halfTights", "tights"]
    case .headwear: ["cap", "beanie", "headband"]
    case .neckwear: ["neckGaiter"]
    case .gloves: ["gloves"]
    case .socks: ["socks"]
    case .shoes: ["shoes"]
    case .accessory: ["sunglasses", "armSleeves"]
    }
  }

  /// What can be said of how it is made. The server refuses any other.
  public var attributes: Set<GarmentAttribute> {
    switch self {
    case .bottom, .top: Set(GarmentAttribute.allCases)
    case .headwear: [.weight, .fabric, .windResistant]
    case .neckwear, .socks: [.weight, .fabric]
    case .gloves: [.weight, .windResistant, .waterResistant]
    case .shoes: [.waterResistant]
    case .accessory: []
    }
  }

  /// The closet's group a piece of it is filed in.
  public func group(_ layer: GarmentLayer?) -> String {
    if layer == .outer {
      return "outer"
    }
    return switch self {
    case .top: "tops"
    case .bottom: "bottoms"
    case .gloves, .headwear, .neckwear: "hands_head"
    case .shoes: "shoes"
    case .accessory, .socks: "socks_extras"
    }
  }
}

public enum GarmentAttribute: String, CaseIterable, Sendable {
  case layer
  case weight
  case fabric
  case windResistant
  case waterResistant
}

public enum GarmentLayer: String, CaseIterable, Sendable {
  case base
  case mid
  case outer
}

public enum GarmentWeight: String, CaseIterable, Sendable {
  case light
  case mid
  case heavy
}

public enum GarmentFabric: String, CaseIterable, Sendable {
  case synthetic
  case merino
  case cotton
  case blend
  case down
}

public enum GarmentVisibility: String, CaseIterable, Sendable {
  case plain
  case reflective
  case hiViz = "hi_viz"
}

public enum GarmentColor: String, CaseIterable, Sendable {
  case black
  case white
  case grey
  case navy
  case brown
  case beige
  case red
  case orange
  case yellow
  case green
  case blue
  case purple
  case pink
}
