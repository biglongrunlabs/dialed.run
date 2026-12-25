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

  /// Why the server's latest is not shown.
  public private(set) var notice: CopyKey?
  /// Counts the reads that failed, so that each is said.
  public private(set) var failures = 0

  /// An answer, and the place it is for: neither is ever shown with another's.
  private struct Shown {
    var place: Forms?
    let content: Content
  }

  private var shown: Shown?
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
    shown?.content ?? (notice == nil ? .finding : .nothing)
  }

  /// "Weather for Portland, OR, United States", over that place's answer.
  public var place: Forms? {
    shown?.place
  }

  /// The tab came to the front. A runner with no city may have set one since,
  /// from another tab.
  public func appear() async {
    if shown == nil || content == .noCity || clock.elapsed(since: readAt) > stale {
      await refresh()
    }
  }

  public func refresh() async {
    if isLoading {
      return
    }
    isLoading = true
    defer { isLoading = false }
    if content == .noCity {
      // Most likely it is read again because there is a city now.
      shown = nil
    }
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

  private func latest() async throws -> Shown {
    let found = try await source.feedPlace()
    let name = found.city.map(PlaceName.short)
    guard let spot = found.spot else {
      return Shown(content: name == nil ? .noCity : noWeather(for: name))
    }
    let place = name.map { ConditionsCopy.weatherFor.filled(["place": Forms($0)]) }
    guard let worn = try await source.wornNow(at: spot) else {
      return Shown(place: place, content: noWeather(for: name))
    }
    let page = try await ConditionsPage(worn, in: source.units().temperature)
    return Shown(place: place, content: .worn(page))
  }

  private func noWeather(for name: String?) -> Content {
    let place = Forms(name ?? CopyKey.conditions(.whereYouAre).text)
    return .noWeather(why: ConditionsCopy.noWeatherWhy.filled(["place": place]))
  }
}
