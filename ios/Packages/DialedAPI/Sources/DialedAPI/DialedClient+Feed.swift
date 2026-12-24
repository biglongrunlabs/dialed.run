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
      verdict: post.verdict?.value1.map(Verdict.init(sent:)),
      // The server sends each photo's address, whose last part is its id.
      photos: post.photos.compactMap { $0.split(separator: "/").last.map(String.init) },
      isUnderReview: post.underReview
    )
  }
}

private extension Post.Conditions {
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

private extension Verdict {
  init(sent verdict: Components.Schemas.Feed.DataPayloadPayload.VerdictPayload.Value1Payload) {
    self = switch verdict {
    case .wayCold: .wayCold
    case .aBitCold: .bitCold
    case .dialed: .dialed
    case .aBitWarm: .bitWarm
    case .wayWarm: .wayWarm
    }
  }
}
