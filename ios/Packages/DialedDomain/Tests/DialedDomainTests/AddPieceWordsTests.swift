@testable import DialedDomain
import Foundation
import Testing

struct AddPieceWordsTests {
  @Test func `every answer the form offers has its own words`() {
    #expect(GarmentLayer.allCases.map(\.label.rawValue) == ["Base", "Mid", "Outer"])
    #expect(GarmentWeight.allCases.map(\.label.rawValue) == ["Light", "Mid", "Heavy"])
    #expect(GarmentFabric.allCases.map(\.label.rawValue) == [
      "Synthetic", "Merino", "Cotton", "Blend", "Down"
    ])
    #expect(GarmentVisibility.allCases.map(\.label.rawValue) == [
      "Plain", "Reflective trim", "Hi-viz"
    ])
    #expect(ProductGender.allCases.map(\.label.rawValue) == [
      "Men's", "Women's", "Unisex", "Kids'"
    ])
  }

  /// A colour is its own word.
  @Test(arguments: GarmentColor.allCases)
  func `a colour is named for itself`(color: GarmentColor) {
    #expect(color.label.rawValue == color.rawValue.capitalized)
  }

  @Test(arguments: [
    (GarmentCategory.top, "tops"), (.bottom, "bottoms"), (.headwear, "headwear"),
    (.neckwear, "neckwear"), (.gloves, "gloves"), (.socks, "socks"), (.shoes, "shoes"),
    (.accessory, "accessories")
  ])
  func `with no type, more than one is its category's word`(category: GarmentCategory, word: String) {
    #expect(CopyKey.garments(of: nil, in: category).text == word)
    #expect(CopyKey.garments(of: "poncho", in: category).text == word)
  }

  @Test func `every type a category offers has a word for more than one`() {
    let types = GarmentCategory.allCases.flatMap(\.types)
    #expect(types.filter { PluralCopy.types[$0] == nil }.isEmpty)
    #expect(CopyKey.garments(of: "halfZip", in: .top).text == "half-zips")
  }

  @Test func `a closet with none of them says so, and a crew is said in full`() {
    #expect(CopyKey.noneYet(of: "halfZip", in: .top) == Forms("No half-zips yet."))
    let crews = CopyKey.noneYet(of: "longSleeve", in: .top)
    #expect(crews.shown == "No L/S crews yet.")
    #expect(!crews.said.contains("L/S"))
  }

  @Test func `a group is named, unless this build does not know it`() {
    #expect(CopyKey.closetGroup("tops")?.text == "Tops")
    #expect(CopyKey.closetGroup("capes") == nil)
  }

  @Test func `one run is not runs`() {
    #expect(CopyKey.runs(1) == "1 run")
    #expect(CopyKey.runs(9) == "9 runs")
  }

  @Test func `a read starts with nothing said`() {
    #expect(LinkRead(id: "R1", state: .pending).values == LinkRead.Values(name: nil))
  }

  @Test func `a piece is written with its answers, and without its blanks`() throws {
    let piece = NewPiece(
      category: .shoes, type: nil, name: "Rover", brand: nil, size: nil, color: nil,
      colorName: .navy, visibilityLevel: .hiViz, productUrl: nil, gender: .men, layer: nil,
      weight: nil, fabric: nil, windResistant: .holds, waterResistant: .lacks
    )
    let written = try JSONSerialization.jsonObject(with: JSONEncoder().encode(piece))
    #expect(written as? [String: AnyHashable] == [
      "category": "shoes", "name": "Rover", "colorName": "navy", "visibilityLevel": "hi_viz",
      "gender": "men", "windResistant": true, "waterResistant": false
    ])
  }
}
