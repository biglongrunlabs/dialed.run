import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import Log
import SwiftUI

/// The closet against the run: tops, outer layers and bottoms as tiles, and a
/// chip for each of the rest.
struct KitPicker: View {
  @Environment(\.announcer) private var announcer
  @Bindable var model: KitModel
  let photo: PiecePhoto
  let open: (PickerGroup.ID) -> Void

  var body: some View {
    let groups = model.groups
    VStack(alignment: .leading, spacing: Space.step3) {
      Heading(.log(model.suggestion == .none ? .fromTheCloset : .orFromTheCloset), .kicker)
      if let conditions = model.options.conditions {
        filter(conditions, groups)
      }
      ForEach(groups.filter(\.isRow)) { group in
        row(group)
      }
      WrappingRows(gap: Space.step2) {
        ForEach(groups.filter { !$0.isRow }) { group in
          ToggleChip(chip(group), isOn: group.picked > 0) { open(group.id) }
            .accessibilityRemoveTraits([.isToggle, .isSelected])
        }
      }
    }
  }

  private func filter(_ conditions: RunConditions, _ groups: [PickerGroup]) -> some View {
    let matched = conditions.matched(in: model.units.temperature)
    let does = CopyKey.log(.matchesConditions).text.lowercased()
    return VStack(alignment: .leading, spacing: Space.step1) {
      ToggleChip(
        Forms(shown: matched.shown, said: "\(matched.said), \(does)"), isOn: model.isFiltered
      ) {
        model.isFiltered.toggle()
        announcer.say(showing(model.groups))
      }
      MonoText(Forms(showing(groups)), .extraSmall, in: .muted)
    }
  }

  private func showing(_ groups: [PickerGroup]) -> String {
    CopyKey.log(.showing).text
      .replacing("{shown}", with: "\(groups.map(\.shown.count).reduce(0, +))")
      .replacing("{total}", with: "\(groups.map(\.pieces.count).reduce(0, +))")
  }

  private func row(_ group: PickerGroup) -> some View {
    VStack(alignment: .leading, spacing: Space.step2) {
      HStack(alignment: .firstTextBaseline) {
        MonoText(count(group), .extraSmall, in: .muted)
          .frame(maxWidth: .infinity, alignment: .leading)
        AllButton(.log(.all), of: name(group)) { open(group.id) }
      }
      ScrollView(.horizontal) {
        HStack(alignment: .top, spacing: Space.step4) {
          ForEach(group.shown) { piece in tile(piece) }
        }
      }
      .scrollIndicators(.hidden)
      .scrollClipDisabled()
    }
  }

  private func tile(_ piece: KitOption) -> some View {
    let outside = model.isPicked(piece.id) && !piece.isMatch && model.isFiltered
    return VStack(alignment: .leading, spacing: Space.step1) {
      PickTile(
        piece.label, kind: piece.kind,
        photo: piece.photo.map { sent in
          PhotoItem(id: "\(piece.id) \(sent.version ?? "")") { [photo] in
            try await photo(piece.id, sent.version)
          }
        },
        isPicked: model.isPicked(piece.id)
      ) { model.toggle(piece.id) }
      if outside, let feels = model.options.conditions?.feels(in: model.units.temperature) {
        MonoText(
          Forms(
            shown: CopyKey.log(.pickedOutside).text.replacing("{feels}", with: feels.shown),
            said: CopyKey.log(.pickedOutsideSaid).text.replacing("{feels}", with: feels.said)
          ),
          .extraSmall, in: .muted
        )
      }
    }
  }

  /// "Tops · 4 of 14 match", or "Tops · 14" with the filter off.
  private func count(_ group: PickerGroup) -> Forms {
    let count = model.isFiltered ? group.matching : "\(group.pieces.count)"
    return Forms(shown: "\(name(group)) · \(count)", said: "\(name(group)), \(count)")
  }

  /// "+ Shoes 3", or "+ Shoes · 1 picked".
  private func chip(_ group: PickerGroup) -> Forms {
    let name = name(group)
    if group.picked > 0 {
      let picked = CopyKey.log(.picked).text(group.picked)
      return Forms(shown: "+ \(name) · \(picked)", said: "\(name), \(picked)")
    }
    return Forms(shown: "+ \(name) \(group.shown.count)", said: "\(name), \(group.shown.count)")
  }

  private func name(_ group: PickerGroup) -> String {
    group.title
  }
}

extension PickerGroup {
  /// The API's own word where this build has none.
  var title: String {
    CopyKey.group(name)?.text ?? name
  }

  /// "4 of 14 match".
  var matching: String {
    CopyKey.log(.matching).text
      .replacing("{matches}", with: "\(matches)").replacing("{total}", with: "\(pieces.count)")
  }
}
