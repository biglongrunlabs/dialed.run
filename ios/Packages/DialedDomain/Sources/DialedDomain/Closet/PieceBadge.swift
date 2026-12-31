/// What a tile says of a piece without being asked.
public enum PieceBadge: CaseIterable, Sendable {
  case mostDialed
  case retire

  /// The badges of the pieces in view, by piece. A retired piece has none, nor
  /// one judged on fewer than five runs. "Most dialed" is one piece's, so a tie
  /// for it gives none.
  public static func badges(of pieces: [ClosetPiece]) -> [String: PieceBadge] {
    var badges: [String: PieceBadge] = [:]
    var contenders: [(id: String, share: Double)] = []
    for piece in pieces where !piece.isRetired {
      guard let record = piece.record, record.isEnough else { continue }
      if record.asksToRetire {
        badges[piece.id] = .retire
      } else if record.dialed > 0 {
        contenders.append((piece.id, record.share))
      }
    }
    let top = contenders.map(\.share).max()
    let leaders = contenders.filter { $0.share == top }
    if let leader = leaders.first, leaders.count == 1 {
      badges[leader.id] = .mostDialed
    }
    return badges
  }

  public var label: ClosetCopy {
    switch self {
    case .mostDialed: .mostDialed
    case .retire: .retireIt
    }
  }
}

extension ClosetPiece.Record {
  /// The judged runs a piece needs before its share says anything.
  var isEnough: Bool {
    judged >= 5
  }

  /// The share of its judged runs that were dialed.
  var share: Double {
    Double(dialed) / Double(max(judged, 1))
  }

  /// Seldom dialed, and off the same way often enough.
  var asksToRetire: Bool {
    share <= 0.25 && max(warm, cold) >= 3
  }
}
