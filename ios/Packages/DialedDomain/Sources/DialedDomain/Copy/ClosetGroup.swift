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

/// More than one piece of a kind, inside a sentence.
public enum PluralCopy: String, CaseIterable, Sendable {
  case someTops = "tops"
  case someBottoms = "bottoms"
  case someHeadwear = "headwear"
  case someNeckwear = "neckwear"
  case someAccessories = "accessories"
  case someSinglets = "singlets"
  case someTees = "tees"
  case someLongSleeves = "L/S crews"
  case someHalfZips = "half-zips"
  case someJackets = "jackets"
  case someVests = "vests"
  case someSportsBras = "sports bras"
  case someShorts = "shorts"
  case someHalfTights = "half tights"
  case someTights = "tights"
  case someCaps = "caps"
  case someBeanies = "beanies"
  case someHeadbands = "headbands"
  case someNeckGaiters = "neck gaiters"
  case someGloves = "gloves"
  case someSocks = "socks"
  case someShoes = "shoes"
  case someSunglasses = "sunglasses"
  case someArmSleeves = "arm sleeves"

  static let types: [String: PluralCopy] = [
    "singlet": .someSinglets,
    "tee": .someTees,
    "longSleeve": .someLongSleeves,
    "halfZip": .someHalfZips,
    "jacket": .someJackets,
    "vest": .someVests,
    "sportsBra": .someSportsBras,
    "shorts": .someShorts,
    "halfTights": .someHalfTights,
    "tights": .someTights,
    "cap": .someCaps,
    "beanie": .someBeanies,
    "headband": .someHeadbands,
    "neckGaiter": .someNeckGaiters,
    "gloves": .someGloves,
    "socks": .someSocks,
    "shoes": .someShoes,
    "sunglasses": .someSunglasses,
    "armSleeves": .someArmSleeves
  ]
}

public extension CopyKey {
  static func closetGroup(_ words: ClosetGroupCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }

  static func plural(_ words: PluralCopy) -> CopyKey {
    CopyKey(words.rawValue)
  }

  /// Nothing for a group this build does not know.
  static func closetGroup(_ name: String) -> CopyKey? {
    ClosetGroupCopy.groups[name].map(closetGroup)
  }

  /// "half-zips": of its type, or of its category while no type is picked.
  static func garments(of type: String?, in category: GarmentCategory) -> CopyKey {
    plural(type.flatMap { PluralCopy.types[$0] } ?? category.plural)
  }

  /// "No half-zips yet."
  static func noneYet(of type: String?, in category: GarmentCategory) -> Forms {
    let pieces = garments(of: type, in: category).text
    return Forms(garment: addPiece(.noneYet).text.replacing("{pieces}", with: pieces))
  }

  /// "1 run", "9 runs".
  static func runs(_ count: Int) -> String {
    Wording.counted(count, "run")
  }
}
