public import DialedDesignCore
public import DialedDomain
import Foundation

/// A piece as the form holds it: every answer the runner or the page has
/// given, with nothing where neither has.
public struct GarmentDraft: Equatable, Sendable {
  public var link = ""
  public var category = GarmentCategory.top
  public var type: String?
  public var brand = ""
  public var name = ""
  public var gender: ProductGender?
  public var layer: GarmentLayer?
  public var weight: GarmentWeight?
  public var fabric: GarmentFabric?
  public var isWindResistant = false
  public var isWaterResistant = false
  public var visibility: GarmentVisibility?
  public var color: GarmentColor?
  public var size = ""
  public var colorway = ""

  /// The runner's pick, or the gender word of the name they typed.
  public var chosenGender: ProductGender? {
    gender ?? ProductGender(named: name)
  }

  /// The closet's group a save files it in. A layer picked for an earlier
  /// category does not count where this one has none.
  var group: String {
    category.group(category.attributes.contains(.layer) ? layer : nil)
  }

  /// Where it is expected to work, for a piece nobody has run in. Only what the
  /// category has counts, as in what is sent.
  public var estimate: WorksAt? {
    let has = category.attributes
    return WorksAt.estimated(
      category, layer: has.contains(.layer) ? layer : nil,
      weight: has.contains(.weight) ? weight : nil,
      isWindproof: has.contains(.windResistant) && isWindResistant
    )
  }

  /// What a save sends. Only what the category has is sent, and nothing for an
  /// `unanswered` field, which the page may still answer.
  func piece(unanswered: Set<GarmentField>) -> NewPiece {
    let has = category.attributes
    func answer(_ holds: Bool, _ attribute: GarmentAttribute, _ field: GarmentField) -> Answer? {
      has.contains(attribute) && !unanswered.contains(field) ? Answer(holds) : nil
    }
    return NewPiece(
      category: category, type: type, name: Self.trimmed(name) ?? "", brand: Self.trimmed(brand),
      size: Self.trimmed(size), color: Self.trimmed(colorway), colorName: color,
      visibilityLevel: visibility, productUrl: Self.address(link), gender: chosenGender,
      layer: has.contains(.layer) ? layer : nil, weight: has.contains(.weight) ? weight : nil,
      fabric: has.contains(.fabric) ? fabric : nil,
      windResistant: answer(isWindResistant, .windResistant, .windResistant),
      waterResistant: answer(isWaterResistant, .waterResistant, .waterResistant)
    )
  }

  /// A link as it is sent: one typed with no scheme is an https one.
  static func address(_ link: String) -> String? {
    trimmed(link).map { $0.contains("://") ? $0 : "https://\($0)" }
  }

  private static func trimmed(_ text: String) -> String? {
    let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
    return words.isEmpty ? nil : words
  }
}

/// The form's fields in the order they are drawn. A raw value is the field's
/// place in the request.
public enum GarmentField: String, FormFieldName {
  case link = "garment.productUrl"
  case category = "garment.category"
  case type = "garment.type"
  case brand = "garment.brand"
  case name = "garment.name"
  case gender = "garment.gender"
  case layer = "garment.layer"
  case weight = "garment.weight"
  case fabric = "garment.fabric"
  case windResistant = "garment.windResistant"
  case waterResistant = "garment.waterResistant"
  case visibility = "garment.visibilityLevel"
  case color = "garment.colorName"
  case size = "garment.size"
  case colorway = "garment.color"

  public var label: String {
    CopyKey.addPiece(words).text
  }

  public var takesText: Bool {
    [.link, .brand, .name, .size, .colorway].contains(self)
  }

  private var words: AddPieceCopy {
    switch self {
    case .link: .link
    case .category: .category
    case .type: .type
    case .brand: .brand
    case .name: .name
    case .gender: .gender
    case .layer: .layer
    case .weight: .weight
    case .fabric: .fabric
    case .windResistant: .windResistant
    case .waterResistant: .waterResistant
    case .visibility: .visibility
    case .color: .color
    case .size: .size
    case .colorway: .colorway
    }
  }

  /// The sentence for a code the server refused this field with. A choice is
  /// never refused, since the form offers only what the server takes.
  func fix(_ code: String) -> String? {
    let words: AddPieceCopy? =
      switch (self, code) {
      case (.name, "too_small"): .nameIt
      case (.name, _): .nameTooLong
      case (.brand, _): .brandTooLong
      case (.size, _): .sizeTooLong
      case (.colorway, _): .colorTooLong
      case (.link, _): Self.whyNot(code)
      default: nil
      }
    return words.map { CopyKey.addPiece($0).text }
  }

  /// What is wrong with a link.
  static func whyNot(_ code: String) -> AddPieceCopy {
    switch code {
    case denied: .linkDenied
    case "too_big": .linkTooLong
    default: .notALink
    }
  }

  /// Our own code, for a link the server will not have here.
  static let denied = "denied"
}
