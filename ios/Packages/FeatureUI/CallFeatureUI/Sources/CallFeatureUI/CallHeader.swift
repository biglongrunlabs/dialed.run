import Call
import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import SwiftUI

/// What the Call is for: the hour, which opens its sheet, and the effort, which
/// asks as soon as it is picked.
struct CallHeader: View {
  @Bindable var model: CallModel
  let call: TheCall

  var body: some View {
    VStack(alignment: .leading, spacing: Space.step4) {
      HourButton(call.hour.forms, action: model.chooseHour)
      VStack(alignment: .leading, spacing: Space.step2) {
        Segmented(
          .call(.effort), Effort.allCases.map { Choice($0, Forms($0.label)) }, picked: effort
        )
        SmallPrint(Effort.line(in: call.unit))
      }
      Divider().overlay(.role(.hairline)).accessibilityHidden(true)
    }
    .brandSheet(isPresented: $model.isChoosingHour, SheetTitle(CopyKey.call(.sheetTitle).text)) {
      if let pick = Binding($model.hourPick) {
        HourSheet(pick: pick) { Task { await model.showHour() } }
      }
    }
  }

  private var effort: Binding<Effort> {
    Binding {
      model.effort ?? call.effort
    } set: { effort in
      Task { await model.pick(effort) }
    }
  }
}
