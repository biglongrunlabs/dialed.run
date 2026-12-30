import DialedDomain
import Foundation
import Testing

struct GarmentRulesTests {
  private let web: GarmentsFile

  init() throws {
    web = try Golden("garments").file
  }

  @Test func `a category has the web's types, attributes and groups`() throws {
    #expect(web.categories.map(\.category) == GarmentCategory.allCases.map(\.rawValue))
    for row in web.categories {
      let category = try #require(GarmentCategory(rawValue: row.category))
      #expect(category.types == row.types)
      #expect(Set(category.attributes.map(\.rawValue)) == Set(row.attributes))
      #expect(category.group(nil) == row.group)
      #expect(category.group(.outer) == row.outerGroup)
    }
  }

  @Test func `a piece is estimated to work where the web says`() throws {
    for row in web.estimates {
      let range = try WorksAt.estimated(
        #require(GarmentCategory(rawValue: row.category)),
        layer: row.layer.flatMap(GarmentLayer.init), weight: row.weight.flatMap(GarmentWeight.init),
        isWindproof: row.windResistant
      )
      #expect(range == WorksAt(lowC: row.lowC, highC: row.highC), "\(row)")
    }
  }

  @Test func `a name says its gender as the web reads it`() {
    for row in web.genders {
      #expect(ProductGender(named: row.name)?.rawValue == row.out, "\(row.name)")
    }
  }
}
