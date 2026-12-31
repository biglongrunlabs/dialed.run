import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import Log
import SwiftUI

/// A run that came with no distance asks for it before anything else (iOS-2
/// item 27).
struct DistanceView: View {
  @Bindable var model: DistanceModel

  var body: some View {
    Screen(.runDistance, .band) {
      InkBand { Heading(.log(.kitTitle), .screen) }
      UnderBand {
        FormStack(
          $model.form, ButtonWords(.log(.next), working: .log(.sending)), .action,
          ifItFails: .log(.notSent), submit: submit
        ) { scope in
          Heading(.log(.thisRun), .kicker)
          MonoText(
            Forms(
              shown: "\(model.run.day.label) · \(model.run.day.clock)",
              said: "\(model.run.day.label), \(model.run.day.clock)"
            )
          )
          MonoText(
            Forms(shown: model.run.duration.clock, said: model.run.duration.spoken), .large
          )
          FormField(model.field, in: scope, text: $model.typed)
            .keyboardType(.decimalPad)
            .keyboardDone {
              scope.stopTyping()
              model.leaveField()
            }
        }
      }
    }
  }

  private func submit() {
    Task { await model.submit() }
  }
}
