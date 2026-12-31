public extension GarmentLayer {
  var label: AddPieceCopy {
    switch self {
    case .base: .base
    case .mid: .mid
    case .outer: .outer
    }
  }
}

public extension GarmentWeight {
  var label: AddPieceCopy {
    switch self {
    case .light: .light
    case .mid: .mid
    case .heavy: .heavy
    }
  }
}

public extension GarmentFabric {
  var label: AddPieceCopy {
    switch self {
    case .synthetic: .synthetic
    case .merino: .merino
    case .cotton: .cotton
    case .blend: .blend
    case .down: .down
    }
  }
}

public extension GarmentVisibility {
  var label: AddPieceCopy {
    switch self {
    case .plain: .plain
    case .reflective: .reflective
    case .hiViz: .hiViz
    }
  }
}

public extension ProductGender {
  var label: AddPieceCopy {
    switch self {
    case .men: .men
    case .women: .women
    case .unisex: .unisex
    case .kids: .kids
    }
  }
}

public extension GarmentColor {
  var label: AddPieceCopy {
    switch self {
    case .black: .black
    case .white: .white
    case .grey: .grey
    case .navy: .navy
    case .brown: .brown
    case .beige: .beige
    case .red: .red
    case .orange: .orange
    case .yellow: .yellow
    case .green: .green
    case .blue: .blue
    case .purple: .purple
    case .pink: .pink
    }
  }
}

extension GarmentCategory {
  var plural: PluralCopy {
    switch self {
    case .top: .someTops
    case .bottom: .someBottoms
    case .headwear: .someHeadwear
    case .neckwear: .someNeckwear
    case .gloves: .someGloves
    case .socks: .someSocks
    case .shoes: .someShoes
    case .accessory: .someAccessories
    }
  }
}
