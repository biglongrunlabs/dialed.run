/// A piece to add to the closet, as the API takes it. A field with nothing in
/// it is not sent, and the server refuses what it will not have.
public struct NewPiece: Encodable, Equatable, Sendable {
  public let category: GarmentCategory
  public let type: String?
  public let name: String
  public let brand: String?
  public let size: String?
  /// The brand's own word for its colour.
  public let color: String?
  public let colorName: GarmentColor?
  public let visibilityLevel: GarmentVisibility?
  public let productUrl: String?
  public let gender: ProductGender?
  public let layer: GarmentLayer?
  public let weight: GarmentWeight?
  public let fabric: GarmentFabric?
  public let windResistant: Answer?
  public let waterResistant: Answer?

  public init(
    category: GarmentCategory, type: String?, name: String, brand: String?, size: String?,
    color: String?, colorName: GarmentColor?, visibilityLevel: GarmentVisibility?,
    productUrl: String?, gender: ProductGender?, layer: GarmentLayer?, weight: GarmentWeight?,
    fabric: GarmentFabric?, windResistant: Answer?, waterResistant: Answer?
  ) {
    self.category = category
    self.type = type
    self.name = name
    self.brand = brand
    self.size = size
    self.color = color
    self.colorName = colorName
    self.visibilityLevel = visibilityLevel
    self.productUrl = productUrl
    self.gender = gender
    self.layer = layer
    self.weight = weight
    self.fabric = fabric
    self.windResistant = windResistant
    self.waterResistant = waterResistant
  }
}

extension Answer: Encodable {
  public func encode(to encoder: any Encoder) throws {
    var value = encoder.singleValueContainer()
    try value.encode(self == .holds)
  }
}

extension GarmentCategory: Encodable {}
extension GarmentColor: Encodable {}
extension GarmentVisibility: Encodable {}
extension ProductGender: Encodable {}
extension GarmentLayer: Encodable {}
extension GarmentWeight: Encodable {}
extension GarmentFabric: Encodable {}
