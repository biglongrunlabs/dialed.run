public import DialedDomain

public extension DialedClient {
  /// One run and its kit, as this runner may see it.
  func entry(_ id: String) async throws -> Entry {
    try await Entry(sent: answered { try await api.kit(path: .init(kitId: id)).ok.body.json }.data)
  }
}

private extension Entry {
  init(sent kit: Components.Schemas.Kit.DataPayload) {
    self.init(
      post: Post(
        id: kit.id, handle: kit.runner.handle, isOwn: kit.own,
        day: RunDay(startedAt: kit.startedAt, observedZone: kit.timeZone, runnerZone: nil),
        distance: Distance(metres: kit.distanceM), isIndoor: kit.indoor, device: kit.device,
        conditions: kit.conditions.map(Post.Conditions.init(sent:)),
        verdict: Verdict(sent: kit.verdict?.value1?.rawValue),
        photos: Post.photoIDs(sent: kit.photos), isUnderReview: kit.underReview
      ),
      duration: RunDuration(seconds: kit.durationS),
      isJudged: kit.verdict != nil,
      // A tag this build does not know is left out.
      tags: kit.tags.compactMap { $0.value1.flatMap { EntryTag(rawValue: $0.rawValue) } },
      pieces: kit.pieces.map { piece in
        WornPiece(
          id: piece.id, name: piece.name, brand: piece.brand, kind: piece.kind,
          flag: piece.flag?.value1.flatMap { WornPiece.Flag(rawValue: $0.rawValue) },
          shop: ShopSite(piece.url)
        )
      }
    )
  }
}
