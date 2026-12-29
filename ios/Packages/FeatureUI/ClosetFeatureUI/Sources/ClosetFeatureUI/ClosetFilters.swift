import Closet
import DialedDesignCore
import DialedDesignSystem
import DialedDomain
import SwiftUI

/// What is over the grid: what is in view, its order, and the way in to the
/// filters.
struct ShelfControls: View {
  @Environment(\.dynamicTypeSize) private var size
  @Bindable var model: ClosetModel
  let shelf: ClosetShelf
  let filter: () -> Void

  var body: some View {
    VStack(alignment: .leading, spacing: Space.step3) {
      if let filtered = shelf.filtered {
        MonoText(filtered, .extraSmall, in: Role.label)
      }
      if let stillGeneric = shelf.stillGeneric {
        Words(Forms(stillGeneric), .small, in: .quiet)
      }
      // At a large text size each is a line of its own. It is one layout or the
      // other, not two copies, so VoiceOver keeps its place as the text grows.
      layout {
        sort.frame(maxWidth: .infinity, alignment: .leading)
        TextButton(.closet(.addPiece), action: model.add)
      }
      PillButton(model.filter.name, isOn: model.filter.count > 0, action: filter)
      if shelf.isNoMatch {
        Words(.closet(.noMatch), in: .quiet)
        TextButton(.closet(.clearFilters)) { model.filter.clear() }
      }
    }
  }

  private var layout: AnyLayout {
    size.isAccessibilitySize
      ? AnyLayout(VStackLayout(alignment: .leading))
      : AnyLayout(HStackLayout(spacing: Space.step3))
  }

  private var sort: some View {
    PickMenu(
      .closet(.sort),
      ClosetSort.allCases.map { Choice($0, Forms(CopyKey.closet($0.label).text)) },
      picked: $model.sort
    )
  }
}

/// The filters, over the closet they change (round 73, item 16).
struct ClosetFilters: View {
  @Bindable var model: ClosetModel
  let shelf: ClosetShelf

  var body: some View {
    FilterChips(.closet(.group), shelf.groups.map(Choice.init), picked: $model.filter.group)
    if let span = shelf.span, let degrees = shelf.degrees {
      RangeBar(
        .closet(.worksAt), value: shelf.worksAt ?? Forms(CopyKey.closet(.any).text), in: span,
        picked: Binding { degrees } set: { model.ask(for: $0) },
        ends: (
          low: .init(.closet(.lowest), said: WorksAt.said(degrees.lowerBound)),
          high: .init(.closet(.highest), said: WorksAt.said(degrees.upperBound))
        )
      )
    } else {
      // No piece says where it works, so there is nothing to set.
      VStack(alignment: .leading, spacing: Space.step2) {
        MonoText(Forms(CopyKey.closet(.worksAt).text), .small, in: Role.label)
          .accessibilityAddTraits(.isHeader)
        Bracketed(Forms(CopyKey.closet(.untested).text), in: .muted)
      }
    }
    FilterChips(.closet(.coverage), shelf.coverages.map(Choice.init), picked: $model.filter.coverage)
    if let retired = shelf.retired {
      BrandToggle(retired, isOn: $model.filter.isRetiredShown)
    }
    if model.filter.count > 0 {
      TextButton(.closet(.clearFilters)) { model.filter.clear() }
    }
  }
}

private extension Choice {
  init<Answer>(_ choice: ClosetShelf.Choice<Answer>) where Value == Answer? {
    self.init(choice.value, Forms(choice.words.text), count: choice.count)
  }
}
