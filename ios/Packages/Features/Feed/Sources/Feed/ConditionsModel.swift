public import DialedDomain
public import DialedPlatform
public import Foundation
public import Observation
import DialedAPI

/// Your conditions (iOS-2 item 19): what other runners wore in the weather
/// where the runner's profile says they run. None is kept on the phone.
@MainActor
@Observable
public final class ConditionsModel {
  public enum Content: Equatable, Sendable {
    /// The place, or its weather, is being asked for.
    case finding
    /// Nothing could be read.
    case nothing
    case noCity
    /// "No weather for Portland, OR, United States yet."
    case noWeather(why: Forms)
    case worn(ConditionsPage)
  }

  /// "Weather for Portland, OR, United States", once the place is known.
  public private(set) var place: Forms?
  /// Why the server's latest is not shown.
  public private(set) var notice: CopyKey?
  /// Counts the reads that failed, so that each is said.
  public private(set) var failures = 0

  private var shown: Content?
  private var readAt = Date.distantPast
  private var isLoading = false
  private let source: any ConditionsSource
  private let clock: any Clock
  private let stale: TimeInterval
  private let askGate: @MainActor () async -> Void

  /// Weather older than `stale` is read again when the runner comes back to it.
  /// `askGate` asks the app's root what is unfinished.
  public init(
    source: any ConditionsSource, clock: any Clock, stale: TimeInterval,
    askGate: @escaping @MainActor () async -> Void
  ) {
    self.source = source
    self.clock = clock
    self.stale = stale
    self.askGate = askGate
  }

  public var content: Content {
    shown ?? (notice == nil ? .finding : .nothing)
  }

  /// The tab came to the front.
  public func appear() async {
    if shown == nil || clock.elapsed(since: readAt) > stale {
      await refresh()
    }
  }

  public func refresh() async {
    if isLoading {
      return
    }
    isLoading = true
    defer { isLoading = false }
    do {
      let now = clock.now()
      shown = try await latest()
      readAt = now
      notice = nil
    } catch {
      guard let failure = ReadFailure(error) else { return }
      notice = failure.cause
      failures += 1
      if failure.isUnfinished {
        await askGate()
      }
    }
  }

  private func latest() async throws -> Content {
    let found = try await source.feedPlace()
    let name = found.city.map(PlaceName.short)
    guard let spot = found.spot else {
      place = nil
      return name == nil ? .noCity : noWeather(for: name)
    }
    place = name.map { ConditionsCopy.weatherFor.filled(["place": Forms($0)]) }
    guard let worn = try await source.wornNow(at: spot) else { return noWeather(for: name) }
    return try await .worn(ConditionsPage(worn, in: source.units().temperature))
  }

  private func noWeather(for name: String?) -> Content {
    let place = Forms(name ?? CopyKey.conditions(.whereYouAre).text)
    return .noWeather(why: ConditionsCopy.noWeatherWhy.filled(["place": place]))
  }
}
