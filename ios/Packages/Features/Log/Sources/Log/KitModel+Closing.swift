public import DialedDesignCore
import DialedDomain

/// What goes with the kit's screen, and what is asked first.
public extension KitModel {
  /// Whether the run has its kit. What fails after that never loses it.
  var isAttached: Bool {
    attached != nil
  }

  /// Whether closing would lose a pick: of a piece, or of who sees a kit that
  /// is on with another audience.
  var isChanged: Bool {
    guard !isDone else { return false }
    guard let attached else { return !picked.isEmpty }
    return Set(picked) != Set(attached.kit.pieceIDs)
      || canShare && chosen.map { $0 != attached.kit.audience } == true
  }

  /// What is asked before this screen goes. Nothing where there is nothing to
  /// lose.
  var closeQuestion: CloseQuestion? {
    if isUnsure {
      return CloseQuestion(owed: owed)
    }
    if isChanged {
      return CloseQuestion(.log(.discardPicks))
    }
    return switch photos.held() {
    case 0: nil
    case 1: CloseQuestion(.blur(.discardQuestion))
    default: CloseQuestion(.photo(.discardAll))
    }
  }

  /// Whether what was sent may be saved, as far as this screen knows.
  internal var isUnsure: Bool {
    !isDone && (mayBeSaved || attaching.isSending && (isKitOnItsWay || photos.held() > 0))
  }
}
