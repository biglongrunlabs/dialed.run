/// The reading of one shop's page: how far it is, and what it has said.
public struct LinkRead: Equatable, Sendable {
  public enum State: Equatable, Sendable {
    case pending
    case filled
    case missed
  }

  /// What a page said of the piece. A word this build does not know is left
  /// out, as if the page had not said it.
  public struct Values: Equatable, Sendable {
    public let name: String?
    public let brand: String?
    public let category: GarmentCategory?
    public let type: String?
    public let layer: GarmentLayer?
    public let weight: GarmentWeight?
    public let fabric: GarmentFabric?
    public let wind: Answer?
    public let water: Answer?

    public init(
      name: String? = nil, brand: String? = nil, category: GarmentCategory? = nil,
      type: String? = nil, layer: GarmentLayer? = nil, weight: GarmentWeight? = nil,
      fabric: GarmentFabric? = nil, wind: Answer? = nil, water: Answer? = nil
    ) {
      self.name = name
      self.brand = brand
      self.category = category
      self.type = type
      self.layer = layer
      self.weight = weight
      self.fabric = fabric
      self.wind = wind
      self.water = water
    }
  }

  public let id: String
  public let state: State
  public let values: Values

  public init(id: String, state: State, values: Values = Values()) {
    self.id = id
    self.state = state
    self.values = values
  }
}
