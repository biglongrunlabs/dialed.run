import DialedDesignCore
import DialedDomain

extension CloseQuestion {
  /// A try may have landed. `owed` is who may see the run if it did.
  init(owed: WritableAudience?) {
    self.init(mayBeSaved: owed.map(CopyKey.log(.narrowsLater).naming))
  }
}
