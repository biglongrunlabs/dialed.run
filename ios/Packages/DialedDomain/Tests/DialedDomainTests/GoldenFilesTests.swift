import Foundation
import Testing

/// A group the web adds is replayed here, or this fails.
struct GoldenFilesTests {
  @Test func `every group of every file is read`() throws {
    try expectAllRead(Golden<MeasuresFile>("measures"))
    try expectAllRead(Golden<TemperatureFile>("temperature"))
    try expectAllRead(Golden<CallFile>("call"))
    try expectAllRead(Golden<ClosetFile>("closet"))
    try expectAllRead(Golden<DaysFile>("days"))
    try expectAllRead(Golden<FeedFile>("feed"))
    try expectAllRead(Golden<GarmentsFile>("garments"))
    try expectAllRead(Golden<AudienceFile>("audience"))
    try expectAllRead(Golden<KitFile>("kit"))
    try expectAllRead(Golden<VerdictsFile>("verdicts"))
    try expectAllRead(Golden<PhotoFile>("photo"))
  }

  @Test func `there is no file these tests do not name`() throws {
    let files = try #require(
      Bundle.module.urls(forResourcesWithExtension: "json", subdirectory: "Golden")
    )
    #expect(
      Set(files.map(\.lastPathComponent))
        == [
          "audience.json", "call.json", "closet.json", "conditions.json", "days.json", "feed.json",
          "garments.json", "kit.json", "measures.json", "photo.json", "temperature.json", "verdicts.json"
        ]
    )
  }

  private func expectAllRead(_ golden: Golden<some Decodable>) {
    #expect(golden.groups == golden.read)
  }
}
