import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import Log
import SwiftUI

/// Anything specific? (A3b): how each piece did, and every tag.
struct SpecificsView: View {
  let model: VerdictModel

  var body: some View {
    Screen(.specifics, .pushed(CopyKey.log(.specifics).text)) {
      MonoText(line, .extraSmall, in: .muted)
      ForEach(model.kit.pieces) { piece in
        VStack(alignment: .leading, spacing: Space.step2) {
          Words(Forms(piece.name), isStrong: true)
            .accessibilityHidden(true)
          PickChips(
            piece.name, flags, picked: model.answer.flags[piece.id].map(Felt.off) ?? .fine
          ) { model.setFlag($0.flag, on: piece.id) }
        }
      }
      VStack(alignment: .leading, spacing: Space.step2) {
        Heading(.log(.tags), .kicker)
        WrappingRows(gap: Space.step2) {
          ForEach(EntryTag.allCases, id: \.self) { tag in
            ToggleChip(Forms(tag.label), isOn: model.answer.tags.contains(tag)) {
              model.toggle(tag)
            }
          }
        }
      }
    }
    .holdsDraft(model.closeQuestion)
  }

  /// "Way cold · optional".
  private var line: Forms {
    let optional = CopyKey.log(.optionalLine).text
    guard let verdict = model.answer.verdict else { return Forms(optional) }
    return Forms(
      shown: "\(verdict.label) · \(optional.lowercased())",
      said: "\(verdict.label), \(optional.lowercased())"
    )
  }

  private var flags: [Choice<Felt>] {
    ([.fine] + PieceFlag.allCases.map(Felt.off)).map { Choice($0, Forms(CopyKey.flag($0.flag).text)) }
  }
}

/// How one piece did. Fine is an answer of its own here, and no flag.
private enum Felt: Hashable {
  case fine
  case off(PieceFlag)

  var flag: PieceFlag? {
    switch self {
    case .fine: nil
    case let .off(flag): flag
    }
  }
}
