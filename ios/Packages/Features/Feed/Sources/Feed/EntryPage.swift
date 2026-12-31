public import DialedDomain
public import DialedMedia

/// One shared run, in the words it is drawn and said in.
public struct EntryPage: Equatable, Sendable {
  public struct Piece: Equatable, Identifiable, Sendable {
    public let id: String
    public let name: String
    /// What it is, and what was said of it, in the order they are drawn.
    public let marks: [Forms]
    public let kind: String?
    public let shop: ShopSite?
  }

  /// "@dana_k", said "@dana_k’s run", or "Your run".
  public let title: Forms
  public let action: RunAction
  public let device: String?
  public let isUnderReview: Bool
  public let photos: [PhotoAddress]
  /// "Tue Dec 22 · 6:04 AM".
  public let when: Forms
  public let distance: Forms
  public let pace: Forms?
  public let verdict: Verdict?
  /// The runner's own kit has no verdict yet, and is asked for one.
  public let isUnjudged: Bool
  public let conditions: Forms?
  public let indoor: CopyKey?
  public let isCredited: Bool
  public let pieces: [Piece]
  public let tags: [String]

  init(_ entry: Entry, in units: Units) {
    let post = entry.post
    let name = post.handle.map { "@\($0)" } ?? CopyKey.feed(.someRunner).text
    title = post.isOwn
      ? Forms(CopyKey.entry(.own).text)
      : Forms(shown: name, said: CopyKey.run(of: name))
    action = RunAction(isOwn: post.isOwn)
    device = post.device
    isUnderReview = post.isUnderReview
    photos = post.photos.map { .kit(id: post.id, photo: $0) }
    when = Forms(
      shown: "\(post.day.label) · \(post.day.clock)", said: "\(post.day.label), \(post.day.clock)"
    )
    distance = Forms(
      shown: post.distance.label(in: units.distance), said: post.distance.forms(in: units.distance).said
    )
    pace = Pace(entry.duration, over: post.distance)?.forms(in: units.distance)
    verdict = post.verdict
    isUnjudged = post.isOwn && !entry.isJudged
    conditions = post.conditions?.forms(in: units.temperature)
    indoor = post.conditions == nil && post.isIndoor ? .feed(.indoor) : nil
    isCredited = post.conditions?.isProviders == true
    pieces = entry.pieces.map(Piece.init)
    tags = entry.tags.map(\.label)
  }
}

private extension EntryPage.Piece {
  init(_ piece: WornPiece) {
    id = piece.id
    name = piece.name
    marks = [
      piece.isGeneric ? Forms(CopyKey.closet(.generic).text) : nil,
      piece.flag.map { Forms($0.words.text) }
    ].compactMap(\.self)
    kind = piece.kind
    shop = piece.shop
  }
}
