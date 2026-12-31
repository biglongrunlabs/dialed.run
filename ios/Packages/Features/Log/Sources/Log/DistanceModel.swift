public import DialedDesignCore
public import Observation
import DialedDomain

/// One field, named for the runner's own unit. Only that one is drawn.
public enum DistanceField: String, FormFieldName {
  case miles = "mi"
  case kilometres = "km"

  init(_ unit: DistanceUnit) {
    self = unit == .miles ? .miles : .kilometres
  }

  /// "Distance (mi)".
  public var label: String {
    CopyKey.log(.distance).text.replacing("{unit}", with: rawValue)
  }
}

/// How far a run went, asked of a run that came with no distance. The run is
/// sent with the answer.
@MainActor
@Observable
public final class DistanceModel {
  public var form = FormModel<DistanceField>()
  /// As it is typed, in the runner's own unit.
  public var typed = "" {
    didSet { form.edited(field) }
  }

  public let run: RunToLog
  public let field: DistanceField

  private let source: any RunBeingLogged
  private let context: LogContext
  private let onSent: @MainActor (String?) async -> Void
  private let onStopped: @MainActor (LogFailure, any Error) async -> Void

  init(
    run: RunToLog, source: any RunBeingLogged, context: LogContext,
    onSent: @escaping @MainActor (String?) async -> Void,
    onStopped: @escaping @MainActor (LogFailure, any Error) async -> Void
  ) {
    self.run = run
    self.source = source
    self.context = context
    self.onSent = onSent
    self.onStopped = onStopped
    field = DistanceField(context.units.distance)
  }

  /// The keyboard's Done was pressed. An empty field is left alone until Next.
  public func leaveField() {
    if !typed.isEmpty, distance == nil {
      form.mark(field, saying: ask)
    }
  }

  public func submit() async {
    guard form.begin() else { return }
    guard let distance else {
      form.refuse([FormIssue(path: [field.rawValue], code: "")], otherwise: ask) { [ask] _, _ in ask }
      return
    }
    do {
      let id = try await context.drafts.sending { try await source.send(distance) }
      await onSent(id)
      form.setAside()
    } catch is CancellationError {
      form.setAside()
    } catch {
      let failure = LogFailure(sendingRun: error)
      if failure.canRetry {
        form.fail(saying: failure.cause)
        await context.notice(error)
      } else {
        // No distance gets this run sent, so the form goes.
        form.setAside()
        await onStopped(failure, error)
      }
    }
  }

  private var ask: String {
    CopyKey.log(.howFar).text
  }

  private var distance: Distance? {
    Distance(typed: typed, in: context.units.distance)
  }
}
