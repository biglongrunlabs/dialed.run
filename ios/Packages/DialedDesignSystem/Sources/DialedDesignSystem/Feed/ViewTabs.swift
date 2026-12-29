public import DialedDesignCore
public import DialedDomain
public import SwiftUI

/// Two views of one screen, side by side over it. The one that is shown is
/// underlined in its own colour. Nothing slides: the labels differ in width.
public struct ViewTabs<Value: Hashable>: View {
  public struct Tab {
    let value: Value
    let words: CopyKey
    let edge: Role

    public init(_ value: Value, _ words: CopyKey, edge: Role) {
      self.value = value
      self.words = words
      self.edge = edge
    }
  }

  private let tabs: [Tab]
  @Binding private var picked: Value

  public init(_ tabs: [Tab], picked: Binding<Value>) {
    self.tabs = tabs
    _picked = picked
  }

  public var body: some View {
    WrappingRows(gap: Space.step2) {
      ForEach(tabs, id: \.value) { tab in
        button(tab, isPicked: tab.value == picked)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay(alignment: .bottom) { Rectangle().fill(.role(.hairline)).frame(height: 1) }
    .accessibilityElement(children: .contain)
  }

  private func button(_ tab: Tab, isPicked: Bool) -> some View {
    Button { picked = tab.value } label: {
      Text(verbatim: tab.words.text)
        .lettered(TypeStep.body, isPicked ? .ink : Role.label, isPicked ? .semibold : .regular)
        .padding(.horizontal, Space.step3)
        .frame(minHeight: Height.target)
        .overlay(alignment: .bottom) {
          Rectangle().fill(.role(tab.edge)).frame(height: 2).opacity(isPicked ? 1 : 0)
        }
        .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .flips(with: isPicked)
    .accessibilityAddTraits(isPicked ? .isSelected : [])
  }
}
