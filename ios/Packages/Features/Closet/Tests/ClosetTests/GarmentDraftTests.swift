@testable import Closet
import DialedDesignCore
import DialedDomain
import Testing

/// Every answer given, for a piece of `category`.
private func full(_ category: GarmentCategory) -> GarmentDraft {
  var draft = GarmentDraft()
  draft.link = " janji.com/rover "
  draft.category = category
  draft.type = category.types.first
  draft.brand = " Janji "
  draft.name = " Women's Rover "
  draft.layer = .outer
  draft.weight = .mid
  draft.fabric = .merino
  draft.isWindResistant = true
  draft.visibility = .hiViz
  draft.color = .navy
  draft.size = " M "
  draft.colorway = " Midnight "
  return draft
}

struct GarmentDraftTests {
  @Test func `a full form is sent trimmed, its link on https, its gender from its name`() {
    #expect(full(.top).piece(unanswered: []) == NewPiece(
      category: .top, type: "singlet", name: "Women's Rover", brand: "Janji", size: "M",
      color: "Midnight", colorName: .navy, visibilityLevel: .hiViz,
      productUrl: "https://janji.com/rover", gender: .women, layer: .outer, weight: .mid,
      fabric: .merino, windResistant: .holds, waterResistant: .lacks
    ))
  }

  @Test func `an empty form sends only its category and an empty name`() {
    #expect(GarmentDraft().piece(unanswered: []) == NewPiece(
      category: .top, type: nil, name: "", brand: nil, size: nil, color: nil, colorName: nil,
      visibilityLevel: nil, productUrl: nil, gender: nil, layer: nil, weight: nil, fabric: nil,
      windResistant: .lacks, waterResistant: .lacks
    ))
  }

  @Test(arguments: GarmentCategory.allCases)
  func `only what the category has is sent`(category: GarmentCategory) {
    let piece = full(category).piece(unanswered: [])
    let sent: [(GarmentAttribute, Bool)] = [
      (.layer, piece.layer != nil), (.weight, piece.weight != nil),
      (.fabric, piece.fabric != nil), (.windResistant, piece.windResistant != nil),
      (.waterResistant, piece.waterResistant != nil)
    ]
    #expect(Set(sent.filter(\.1).map(\.0)) == category.attributes)
  }

  @Test func `a switch the page may still answer is left unsaid`() {
    let piece = GarmentDraft().piece(unanswered: [.windResistant])
    #expect(piece.windResistant == nil)
    #expect(piece.waterResistant == .lacks)
    #expect(GarmentDraft().piece(unanswered: [.waterResistant]).waterResistant == nil)
  }

  @Test func `a picked gender is over the name's`() {
    var draft = full(.top)
    draft.gender = .kids
    #expect(draft.chosenGender == .kids)
  }

  @Test(arguments: [
    ("janji.com/rover", "https://janji.com/rover"), ("http://janji.com", "http://janji.com"),
    ("ftp://janji.com", "ftp://janji.com"), ("  ", nil), ("", nil)
  ])
  func `a link with no scheme is an https one`(typed: String, sent: String?) {
    #expect(GarmentDraft.address(typed) == sent)
  }

  @Test func `the estimate is of what the form holds`() {
    #expect(full(.top).estimate == WorksAt.estimated(
      .top, layer: .outer, weight: .mid, isWindproof: true
    ))
    #expect(GarmentDraft().estimate == nil)
  }

  @Test(arguments: GarmentCategory.allCases)
  func `the estimate leaves out what the category does not have`(category: GarmentCategory) {
    let has = category.attributes
    var plain = full(category)
    plain.layer = has.contains(.layer) ? plain.layer : nil
    plain.weight = has.contains(.weight) ? plain.weight : nil
    plain.isWindResistant = has.contains(.windResistant)
    #expect(full(category).estimate == plain.estimate)
    #expect(full(category).estimate == WorksAt.estimated(
      category, layer: plain.layer, weight: plain.weight, isWindproof: plain.isWindResistant
    ))
  }

  @Test func `every field has a name of its own, and Return goes through the typed ones`() {
    #expect(Set(GarmentField.allCases.map(\.label)).count == GarmentField.allCases.count)
    #expect(GarmentField.allCases.map(\.label).allSatisfy { !$0.isEmpty })
    #expect(GarmentField.allCases.filter(\.takesText) == [.link, .brand, .name, .size, .colorway])
    #expect(GarmentField.link.next == .brand)
  }

  @Test(arguments: [
    (GarmentField.name, "too_small", "Give it a name."),
    (.name, "too_big", "Keep the name under 80 characters."),
    (.brand, "too_big", "Keep the brand under 60 characters."),
    (.size, "too_big", "Keep the size under 20 characters."),
    (.colorway, "too_big", "Keep the color under 30 characters."),
    (.link, "too_big", "That link is too long. Paste the shop page's address."),
    (.link, "custom", "That isn't a link. Paste the address of the shop's page."),
    (.link, "denied", "That link isn't allowed here. Remove it to save the rest."),
    (.category, "invalid_value", "")
  ])
  func `a refused field has the website's sentence`(
    field: GarmentField, code: String, words: String
  ) {
    #expect(field.fix(code) ?? "" == words)
  }
}
