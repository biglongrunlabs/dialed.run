public import DialedDomain
public import Foundation
import OpenAPIRuntime

public extension DialedClient {
  /// A page of the runs of everyone the runner follows, and their own. `cursor`
  /// is the `next` of the page before it.
  func feed(after cursor: String?) async throws -> FeedPage {
    let page = try await answered { try await api.feed(query: .init(cursor: cursor)).ok.body.json }
    return FeedPage(posts: page.data.map(Post.init(sent:)), next: page.next, following: page.following)
  }

  /// The bytes of a kit's photo, a JPEG.
  func kitPhoto(_ photoID: String, of kitID: String) async throws -> Data {
    try await answered {
      let photo = try await api.kitPhoto(path: .init(kitId: kitID, photoId: photoID))
      return try await Data(collecting: photo.ok.body.jpeg, upTo: Self.largestPhoto)
    }
  }
}

private extension Post {
  init(sent post: Components.Schemas.Feed.DataPayloadPayload) {
    self.init(
      id: post.id, handle: post.runner.handle, isOwn: post.own,
      day: RunDay(startedAt: post.startedAt, observedZone: post.timeZone, runnerZone: nil),
      distance: Distance(metres: post.distanceM), isIndoor: post.indoor, device: post.device,
      conditions: post.conditions.map(Conditions.init(sent:)),
      verdict: Verdict(sent: post.verdict?.value1?.rawValue),
      photos: Post.photoIDs(sent: post.photos),
      isUnderReview: post.underReview
    )
  }
}

extension Post {
  /// The server sends each photo's address, whose last part is its id.
  static func photoIDs(sent addresses: [String]) -> [String] {
    addresses.compactMap { $0.split(separator: "/").last.map(String.init) }
  }
}

extension Post.Conditions {
  init(sent conditions: Components.Schemas.RunConditions) {
    self.init(
      range: TemperatureRange(
        low: Temperature(celsius: conditions.span.minTempC),
        high: Temperature(celsius: conditions.span.maxTempC)
      ),
      sky: conditions.condition, isProviders: conditions.source.value1 == .visualcrossing
    )
  }
}

extension Verdict {
  private static let sent: [String: Verdict] = [
    "way_cold": .wayCold, "a_bit_cold": .bitCold, "dialed": .dialed, "a_bit_warm": .bitWarm,
    "way_warm": .wayWarm
  ]

  /// Nothing for one this build does not know.
  init?(sent word: String?) {
    guard let verdict = word.flatMap({ Self.sent[$0] }) else { return nil }
    self = verdict
  }
}
