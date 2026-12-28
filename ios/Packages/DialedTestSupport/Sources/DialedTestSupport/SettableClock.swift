public import DialedPlatform
public import Foundation
import Synchronization

/// A clock a test moves by hand.
public final class SettableClock: Clock {
  private let instant: Mutex<Date>

  public init(_ start: Date) {
    instant = Mutex(start)
  }

  public var time: Date {
    get { instant.withLock(\.self) }
    set { instant.withLock { $0 = newValue } }
  }

  public func now() -> Date {
    time
  }
}
