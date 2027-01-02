public import Foundation
public import Log
public import SwiftUI
import DialedDesignCore
import DialedDesignSystem
import DialedDomain

/// Logging one run, from the step it had got to. It is pushed on the stack of
/// whatever opened it, so Back is the system's, and Close leaves the whole
/// flow (iOS-1 item 10h).
public struct LogFlowView<Photos: View>: View {
  @Environment(\.announcer) private var announcer
  @State private var model: LogFlowModel
  @State private var isAsking = false
  private let photo: PiecePhoto
  private let photos: (Bool) -> Photos
  private let close: () -> Void

  /// It keeps the first model it is given for as long as it is on screen.
  /// `close` goes back to the tab the runner came from. `photos` draws those of
  /// the kit, and is told whether anything is being sent.
  public init(
    model: LogFlowModel, photo: @escaping PiecePhoto, close: @escaping () -> Void,
    @ViewBuilder photos: @escaping (Bool) -> Photos
  ) {
    _model = State(initialValue: model)
    self.photo = photo
    self.photos = photos
    self.close = close
  }

  public var body: some View {
    step
      // Each page pushed over this one holds it too: this one has gone then.
      .holdsDraft(model.closeQuestion, giveUp: model.discard)
      .closeOnBar(leave)
      .asksToDiscard(model.closeQuestion, isPresented: $isAsking) {
        model.discard()
        close()
      }
      .task { await model.start() }
      .onChange(of: model.step.screen) { AccessibilityNotification.ScreenChanged().post() }
  }

  @ViewBuilder private var step: some View {
    switch model.step {
    case .opening:
      KitScreen {
        Heading(.log(.kitTitle), .screen)
      } page: {
        Skeleton(TypeStep.title)
        Skeleton(TypeStep.body)
        Skeleton(TypeStep.body)
      }
    case let .stopped(failure):
      KitScreen {
        Heading(.log(.kitTitle), .screen)
      } page: {
        Words(Forms(failure.cause))
        if failure.canRetry {
          RetryButton(failure.cause) { Task { await model.open() } }
        } else {
          ActionButton(.action(.done), .ink, action: close)
        }
      }
      .onChange(of: model.failures, initial: true) { announcer.say(failure.cause) }
    case let .distance(model): DistanceView(model: model)
    case let .kit(model): KitView(model: model, photo: photo, photos: photos, leave: leave)
    case let .verdict(model): VerdictView(model: model, done: close)
    case .finished: Color.clear.onAppear(perform: close)
    }
  }

  private func leave() {
    if model.closeQuestion == nil {
      close()
    } else {
      isAsking = true
    }
  }
}

/// Loads a piece's photo: its id, and the photo's version.
public typealias PiecePhoto = @Sendable (String, String?) async throws -> Data

/// The band and page of "What did you wear?", which is also what stands there
/// while a run opens and when it will not.
struct KitScreen<Band: View, Page: View>: View {
  private let band: Band
  private let page: Page

  init(@ViewBuilder band: () -> Band, @ViewBuilder page: () -> Page) {
    self.band = band()
    self.page = page()
  }

  var body: some View {
    Screen(.attachKit, .band) {
      InkBand { band }
      UnderBand { page }
    }
  }
}
