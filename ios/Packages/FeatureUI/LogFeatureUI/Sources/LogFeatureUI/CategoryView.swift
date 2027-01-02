import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import Log
import SwiftUI

/// Everything the closet has in one group (A2b), with the system's Back and
/// title (iOS-2 item 17).
struct CategoryView: View {
  @State private var search = ""
  @State private var isFiltered = false
  let model: KitModel
  let name: PickerGroup.ID

  var body: some View {
    let group = model.groups.first { $0.id == name }
    Screen(.kitCategory, .pushed(CopyKey.group(name)?.text ?? name)) {
      if let group {
        list(of: group)
      }
    }
    .holdsDraft(model.closeQuestion, giveUp: model.discard)
    .searchable(text: $search, prompt: CopyKey.log(.search).text)
    .onAppear {
      isFiltered = model.options.conditions != nil && (group?.matches ?? 0) > 0
    }
  }

  @ViewBuilder private func list(of group: PickerGroup) -> some View {
    let hidden = group.pieces.count - group.matches
    if model.options.conditions != nil {
      MonoText(Forms(group.matching), .extraSmall, in: .muted)
      ToggleChip(Forms(CopyKey.log(.matchesConditions).text), isOn: isFiltered) {
        isFiltered.toggle()
      }
    }
    VStack(alignment: .leading, spacing: Space.step1) {
      ForEach(group.pieces.filter(isFound)) { piece in
        PickRow(piece.label, isPicked: model.isPicked(piece.id)) { model.toggle(piece.id) }
      }
    }
    if isFiltered, hidden > 0 {
      MonoText(
        Forms(
          shown: CopyKey.log(.hiddenByFilter).text(hidden),
          said: CopyKey.log(.hiddenByFilterSaid).text(hidden)
        ),
        .extraSmall, in: .muted
      )
    }
  }

  private func isFound(_ piece: KitOption) -> Bool {
    let isNamed = search.isEmpty || piece.label.localizedCaseInsensitiveContains(search)
    return isNamed && (!isFiltered || model.staysFiltered(piece))
  }
}
