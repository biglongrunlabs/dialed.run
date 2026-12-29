/// One quick answer under the verdict: a piece that was off, or a tag.
public enum Chip: Hashable, Sendable {
  case flag(pieceID: String, PieceFlag)
  case tag(EntryTag)
}

/// The five answers the verdict screen offers first, by what the runner has
/// said in this band before. `src/modules/feed/entries/chips.ts` is the rule,
/// and golden vectors hold this to it.
public enum Chips {
  private static let count = 5
  private static let mostFlags = 2
  /// A piece worn once has no weakness to find.
  private static let fewestRuns = 2

  /// What the runner has chosen comes first and stays, whatever the verdict
  /// does next.
  public static func suggested(
    for answer: KitAnswer, on pieces: [KitPiece], given record: BandRecord
  ) -> [Chip] {
    let chosen: [Chip] = pieces.compactMap { piece in
      answer.flags[piece.id].map { .flag(pieceID: piece.id, $0) }
    }
    let unflagged = pieces.filter { answer.flags[$0.id] == nil }
    let flags = chosen + suggestedFlags(for: answer.verdict, on: unflagged, given: record)
      .prefix(max(0, mostFlags - chosen.count))
    let tags = EntryTag.allCases.filter(answer.tags.contains)
    let unused = EntryTag.allCases.filter { !answer.tags.contains($0) }
      .stablySorted { record.tags[$0, default: 0] > record.tags[$1, default: 0] }
      .prefix(max(0, count - flags.count - tags.count))
    return flags + (tags + unused).map(Chip.tag)
  }

  private static func suggestedFlags(
    for verdict: Verdict?, on pieces: [KitPiece], given record: BandRecord
  ) -> [Chip] {
    guard let verdict else { return [] }
    let weakest = byWeakness(pieces.filter(\.setsWarmth), given: record)
    return switch verdict.side {
    case .cold: weakest.map { .flag(pieceID: $0.id, .notEnough) }
    case .warm: weakest.map { .flag(pieceID: $0.id, .tooMuch) }
    case .dialed:
      weakest.prefix(1).compactMap { piece in
        piece.record.usuallyOff.map { .flag(pieceID: piece.id, $0) }
      }
    }
  }

  private static func byWeakness(
    _ pieces: [KitPiece], given record: BandRecord
  ) -> [(id: String, record: BandRecord.Piece)] {
    pieces
      .compactMap { piece in record.pieces[piece.id].map { (id: piece.id, record: $0) } }
      .filter { $0.record.runs >= fewestRuns }
      .stablySorted { one, other in
        // The smaller share of dialed runs, then the longer record. Shares are
        // compared as products, so none is rounded.
        let mine = one.record.dialed * other.record.runs
        let theirs = other.record.dialed * one.record.runs
        return mine == theirs ? one.record.runs > other.record.runs : mine < theirs
      }
  }
}

private extension BandRecord.Piece {
  /// The way it has more often been off.
  var usuallyOff: PieceFlag? {
    if warmer == colder {
      return nil
    }
    return warmer > colder ? .tooMuch : .notEnough
  }
}

private extension Array {
  /// Equal elements keep their order, which `sorted` does not promise.
  func stablySorted(by isBefore: (Element, Element) -> Bool) -> [Element] {
    enumerated().sorted { one, other in
      if isBefore(one.element, other.element) {
        return true
      }
      return !isBefore(other.element, one.element) && one.offset < other.offset
    }.map(\.element)
  }
}
