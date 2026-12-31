public import DialedDomain
public import Observation
import DialedAPI
import DialedDesignCore

/// Logging one run, from wherever it had got to: how far it went, what was
/// worn, then how it felt. Closing it at any step loses nothing sent.
@MainActor
@Observable
public final class LogFlowModel {
  public enum Step {
    case opening
    case stopped(LogFailure)
    case distance(DistanceModel)
    case kit(KitModel)
    case verdict(VerdictModel)
    /// Nothing is left to log, so the flow closes and says nothing.
    case finished

    /// The screen it is drawn as.
    public var screen: ScreenID {
      switch self {
      case .distance: .runDistance
      case .finished, .kit, .opening, .stopped: .attachKit
      case .verdict: .verdict
      }
    }
  }

  public private(set) var step = Step.opening
  /// Counts the times it could not open, so that each is said.
  public private(set) var failures = 0

  private let source: any RunBeingLogged
  private var context: LogContext
  private let makeKey: @Sendable () -> String
  private var isOpening = false
  private var runID: String?

  /// `makeKey` makes the key of an attach, which is new for every run.
  public init(
    source: any RunBeingLogged, context: LogContext, makeKey: @escaping @Sendable () -> String
  ) {
    self.source = source
    self.context = context
    self.makeKey = makeKey
  }

  /// The flow appeared, which it does again after every screen pushed over it.
  /// A step that is there already is left as it is, with its answers.
  public func start() async {
    if case .opening = step {
      await open()
    }
  }

  /// Try again was pressed.
  public func open() async {
    if isOpening {
      return
    }
    isOpening = true
    defer { isOpening = false }
    step = .opening
    do {
      guard let run = try await source.open() else {
        step = .finished
        return
      }
      runID = run.id
      // Before the step is read, so that it shows who sees the run now.
      await context.owed.send()
      context.units = try await context.service.units()
      if let kitID = run.kitID {
        step = try await verdict(on: kitID)
      } else if let id = run.id {
        step = try await kit(on: id)
      } else {
        step = .distance(distance(of: run))
      }
    } catch is CancellationError {
      // The flow was closed.
    } catch {
      await stop(LogFailure(sendingRun: error), error)
    }
  }

  /// What Close asks first. Nothing where there is nothing to lose.
  public var closeQuestion: CloseQuestion? {
    switch step {
    case let .distance(model) where !model.typed.isEmpty: CloseQuestion(.action(.discardQuestion))
    case let .kit(model) where model.isUnsure: CloseQuestion(owed: model.owed)
    case let .verdict(model) where model.isUnsure: CloseQuestion(owed: model.owed)
    case let .kit(model) where model.isChanged: CloseQuestion(.log(.discardPicks))
    case let .verdict(model) where model.isChanged: CloseQuestion(.log(.discardAnswers))
    default: nil
    }
  }

  private func distance(of run: RunToLog) -> DistanceModel {
    DistanceModel(run: run, source: source, context: context) { [weak self] id in
      await self?.go { model in
        guard let id else { return .finished }
        return try await model.kit(on: id)
      }
    } onStopped: { [weak self] failure, error in
      await self?.stop(failure, error)
    }
  }

  /// A run attached elsewhere already has its kit, and goes on to the verdict.
  private func kit(on runID: String) async throws -> Step {
    let service = context.service
    self.runID = runID
    async let sharing = Sharing().latest(from: service)
    let options = try await service.kitOptions(for: runID)
    if let kitID = options.kitID {
      await source.attached(kitID: kitID)
      return try await verdict(on: kitID)
    }
    let model = await KitModel(
      options: options, sharing: sharing, runID: runID, makeKey: makeKey, context: context
    ) { [weak self, source] id in
      await source.attached(kitID: id)
      await self?.go { try await $0.verdict(on: id) }
    }
    return .kit(model)
  }

  private func verdict(on kitID: String) async throws -> Step {
    let kit = try await context.service.kit(kitID)
    if let runID {
      context.owed.move(runID, to: kitID)
    }
    return .verdict(VerdictModel(kit: kit, context: context) { [source] in
      await source.savedVerdict()
    })
  }

  /// Moves on after something was saved. What it says cannot be taken back, so
  /// a next step that will not open stops the flow and not the save.
  private func go(to next: @MainActor (LogFlowModel) async throws -> Step) async {
    do {
      step = try await context.drafts.sending { try await next(self) }
    } catch is CancellationError {
      // The flow was closed.
    } catch {
      await stop(LogFailure(error), error)
    }
  }

  private func stop(_ failure: LogFailure, _ error: any Error) async {
    step = .stopped(failure)
    failures += 1
    await context.notice(error)
  }
}

/// What Close asks, in the system's own sheet.
public struct CloseQuestion: Equatable, Sendable {
  public let text: String
  /// What the app does after it, where that is something.
  public let note: String?
  /// The button that closes.
  public let button: CopyKey

  /// What was chosen here is lost.
  init(_ question: CopyKey) {
    text = question.text
    note = nil
    button = .action(.discard)
  }

  /// A try may have landed. `owed` is who may see the run if it did.
  init(owed: WritableAudience?) {
    text = CopyKey.log(.mayBeSavedQuestion).text
    note = owed.map(CopyKey.log(.narrowsLater).naming)
    button = .action(.close)
  }
}
