@testable import Closet
import DialedDomain
import Testing

struct LinkFillTests {
  private static let rover = LinkRead.Values(
    name: "Rover", brand: "Janji", category: .bottom, type: "tights", layer: .base, weight: .mid,
    fabric: .merino, wind: .holds, water: .lacks
  )

  @Test func `a page fills every field it speaks of, and marks it`() {
    var fill = LinkFill(GarmentDraft())
    #expect(!fill.hasFilled)
    fill.fill(Self.rover)
    var expected = GarmentDraft()
    expected.name = "Rover"
    expected.brand = "Janji"
    expected.category = .bottom
    expected.type = "tights"
    expected.layer = .base
    expected.weight = .mid
    expected.fabric = .merino
    expected.isWindResistant = true
    #expect(fill.draft == expected)
    #expect(fill.filled == [
      .name, .brand, .category, .type, .layer, .weight, .fabric, .windResistant, .waterResistant
    ])
    #expect(fill.hasFilled)
  }

  @Test func `a page that says nothing fills nothing`() {
    var fill = LinkFill(GarmentDraft())
    fill.fill(.init())
    #expect(fill == LinkFill(GarmentDraft()))
  }

  @Test func `what the runner changed is never filled, even once it is empty again`() {
    var fill = LinkFill(GarmentDraft())
    fill.edit(.name, \.name, "Mine")
    fill.edit(.brand, \.brand, "")
    fill.edit(.weight, \.weight, nil)
    fill.fill(Self.rover)
    #expect(fill.draft.name == "Mine")
    #expect(fill.draft.brand.isEmpty)
    #expect(fill.draft.weight == nil)
    #expect(fill.draft.fabric == .merino)
  }

  @Test func `a field is filled once, and the runner's change takes its mark`() {
    var fill = LinkFill(GarmentDraft())
    fill.fill(.init(name: "Rover"))
    fill.fill(.init(name: "Other"))
    #expect(fill.draft.name == "Rover")
    fill.edit(.name, \.name, "Mine")
    #expect(fill.filled.isEmpty)
    #expect(fill.hasFilled)
  }

  @Test func `a type goes in only where it is one of the category's`() {
    var fill = LinkFill(GarmentDraft())
    fill.fill(.init(type: "tights"))
    #expect(fill.draft.type == nil)
    #expect(!fill.hasFilled)
    fill.fill(.init(category: .bottom, type: "tights"))
    #expect(fill.draft.type == "tights")
  }

  @Test func `a category or a type the runner picked keeps the page's category out`() {
    var typed = LinkFill(GarmentDraft())
    typed.edit(.type, \.type, "tee")
    typed.fill(.init(category: .bottom))
    #expect(typed.draft.category == .top)
    var picked = LinkFill(GarmentDraft())
    picked.edit(.category, \.category, .shoes)
    picked.fill(.init(category: .bottom, type: "shoes"))
    #expect(picked.draft.category == .shoes)
    #expect(picked.draft.type == "shoes")
  }

  @Test func `a new category clears the type and its mark`() {
    var fill = LinkFill(GarmentDraft())
    fill.fill(.init(category: .bottom, type: "tights"))
    fill.edit(.category, \.category, .top)
    #expect(fill.draft.type == nil)
    #expect(fill.filled.isEmpty)
    #expect(fill.isOpen(.type))
  }

  @Test func `a changed link ends the page's part`() {
    var fill = LinkFill(GarmentDraft())
    #expect(!fill.isRelinked)
    fill.edit(.link, \.link, "https://other.example")
    fill.fill(Self.rover)
    #expect(fill.isRelinked)
    #expect(fill.draft.name.isEmpty)
    #expect(!fill.hasFilled)
  }

  @Test func `an empty field waits, and one the page cannot answer does not`() {
    var draft = GarmentDraft()
    let answered: Set<GarmentField> = [
      .category, .type, .brand, .name, .layer, .weight, .fabric, .windResistant, .waterResistant
    ]
    #expect(Set(GarmentField.allCases.filter(LinkFill(draft).isOpen)) == answered)
    draft.type = "tee"
    draft.brand = "Janji"
    draft.name = "Rover"
    draft.layer = .mid
    draft.weight = .mid
    draft.fabric = .down
    draft.isWindResistant = true
    draft.isWaterResistant = true
    #expect(GarmentField.allCases.filter(LinkFill(draft).isOpen) == [.category])
  }
}
